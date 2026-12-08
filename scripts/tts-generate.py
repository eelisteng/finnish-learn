#!/usr/bin/env python3
"""Generate Finnish audio clips with Google Cloud Text-to-Speech.

Reads the authoritative CSV editing layer (data/words.csv + data/sentences.csv)
and writes one MP3 per item into assets/audio/:

    assets/audio/words/<id>.mp3       the lemma itself
    assets/audio/examples/<id>.mp3    the word's example sentence
    assets/audio/sentences/<id>.mp3   the standalone sentence

The script is resumable: an existing non-empty clip is skipped unless --force.
Nothing is written into the CSV unless you pass --write-csv, so a dry run is
always safe.

    python3 scripts/tts-generate.py --dry-run
    python3 scripts/tts-generate.py --limit 20
    python3 scripts/tts-generate.py --write-csv

Auth: the client library picks up Application Default Credentials. Either
    export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
or run `gcloud auth application-default login`.

Voice: Finnish has no Neural2/Studio voice. The WaveNet tier offers only
fi-FI-Wavenet-B (female); fi-FI-Wavenet-A does not exist and the API silently
maps it onto Wavenet-B, so it is never a distinct voice. The Chirp3-HD tier is
where the male and female alternatives live. --list-voices shows what is real.

Pauses: long text (example sentences and standalone sentences) is wrapped in
SSML with a leading/trailing buffer and punctuation breaks so the cadence
sounds natural at a learner-friendly rate. Bare lemmas are sent as plain text
because a <break> tag costs ~57 characters against a ~7-character word, which
inflates the billed character count roughly fivefold for no audible gain.
Pass --no-ssml to send everything as plain text.
"""
from __future__ import annotations

import argparse
import csv
import html
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS_CSV = ROOT / "data" / "words.csv"
SENTENCES_CSV = ROOT / "data" / "sentences.csv"
AUDIO_DIR = ROOT / "assets" / "audio"
MANIFEST = AUDIO_DIR / "manifest.json"

LANGUAGE_CODE = "fi-FI"
DEFAULT_VOICE = "fi-FI-Chirp3-HD-Leda"
DEFAULT_RATE = 0.9
AUDIO_LICENSE = "Google Cloud TTS output (see https://cloud.google.com/text-to-speech/docs/overview)"
AUDIO_SOURCE = "tts"
REVIEW_STATUS = "pending"

# Kinds whose text is long enough to benefit from punctuation pauses. A bare
# lemma is excluded on purpose: the SSML wrapper costs far more characters than
# the word itself, and a single word has no internal punctuation to pause on.
SSML_KINDS = {"example", "sentence"}

SSML_LEAD_BREAK = "200ms"
SSML_TAIL_BREAK = "300ms"
SSML_SENTENCE_BREAK = "500ms"
SSML_CLAUSE_BREAK = "250ms"

# A clip is rejected when its decoded peak amplitude falls below this. Healthy
# Google TTS output peaks around 8,000-30,000 on the 16-bit scale; the broken
# responses observed in the wild (near-silent ~100-500 peak, ~0.26 s long) sit
# far below, so the threshold separates them with a wide margin.
MIN_PEAK_AMPLITUDE = 2000

MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]

# Kind -> (sub-directory, CSV source, CSV text column)
KINDS = {
    "word": ("words", WORDS_CSV, "lemma"),
    "example": ("examples", WORDS_CSV, "example_fi"),
    "sentence": ("sentences", SENTENCES_CSV, "fiText"),
}

# Kind -> column prefix in the CSV. A word row carries two clips, so its
# example clip lives under example_audio_* while the lemma uses audio_*.
COLUMN_PREFIX = {"word": "audio_", "example": "example_audio_", "sentence": "audio_"}


def read_rows(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


def build_ssml(text: str) -> str:
    """Wrap long text in SSML with a buffer on both ends and pauses after
    sentence/clause punctuation.

    The text is escaped first so a literal & or < cannot break the XML, and the
    breaks are injected after the punctuation rather than before it so the
    punctuation still belongs to the preceding word.
    """
    body = html.escape(text)
    body = re.sub(r"([.?!])\s+", rf'\1 <break time="{SSML_SENTENCE_BREAK}"/> ', body)
    body = re.sub(r"(,)\s+", rf'\1 <break time="{SSML_CLAUSE_BREAK}"/> ', body)
    return (f'<speak><break time="{SSML_LEAD_BREAK}"/>{body}'
            f'<break time="{SSML_TAIL_BREAK}"/></speak>')


def billed_chars(job: dict, use_ssml: bool) -> int:
    """Characters this job sends to the API, which is what Google bills on.
    SSML markup counts, so the wrapper is part of the cost."""
    text = job["text"]
    return len(build_ssml(text)) if use_ssml and job["kind"] in SSML_KINDS else len(text)


def write_rows(path: Path, rows: list[dict], fieldnames: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def mp3_duration(path: Path) -> float | None:
    """Best-effort duration for a CBR MP3 by reading the first frame header.

    Google TTS emits constant-bitrate MP3, so total_bytes * 8 / bitrate is
    accurate enough for the CSV's audio_duration column. Returns None when the
    header cannot be parsed; the validator accepts null.

    The bitrate table depends on the MPEG version: Google emits MPEG-2 Layer
    III (24 kHz), whose table is half the MPEG-1 one. Reading the wrong table
    roughly halves the reported duration, so the version is checked first.
    """
    try:
        blob = path.read_bytes()
    except OSError:
        return None
    offset = 0
    if blob[:3] == b"ID3":
        size = blob[6:10]
        offset = 10 + ((size[0] & 0x7F) << 21 | (size[1] & 0x7F) << 14 | (size[2] & 0x7F) << 7 | (size[3] & 0x7F))
    mpeg1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
    mpeg2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    for i in range(offset, min(offset + 4096, len(blob) - 4)):
        if blob[i] != 0xFF or (blob[i + 1] & 0xE0) != 0xE0:
            continue
        version_bits = (blob[i + 1] >> 3) & 0x03
        layer_bits = (blob[i + 1] >> 1) & 0x03
        bitrate_index = (blob[i + 2] >> 4) & 0x0F
        # version 1 is reserved; layer 0 is reserved.
        if version_bits == 0x01 or layer_bits == 0x00 or bitrate_index in (0, 15):
            continue
        bitrate = (mpeg1 if version_bits == 0x03 else mpeg2)[bitrate_index]
        if bitrate == 0:
            continue
        return round((len(blob) - offset) * 8 / (bitrate * 1000), 2)
    return None


def clip_defect(path: Path) -> str | None:
    """Return a reason string when a clip on disk is unusable, else None.

    Two failure modes are covered:

    * A response cut short mid-download leaves a frame whose declared length
      runs past the end of the file. The clip still decodes, so it looks fine
      to a size check, but it stops after a fraction of a second.
    * Google occasionally answers a short text with near-silent audio. The MP3
      container is perfectly valid, so nothing but decoding the samples catches
      it. `afconvert` (macOS) does that; without it only truncation is checked.
    """
    try:
        blob = path.read_bytes()
    except OSError as exc:
        return f"unreadable: {exc}"
    if not blob:
        return "empty"

    offset = 0
    if blob[:3] == b"ID3":
        size = blob[6:10]
        offset = 10 + ((size[0] & 0x7F) << 21 | (size[1] & 0x7F) << 14
                       | (size[2] & 0x7F) << 7 | (size[3] & 0x7F))

    frames = 0
    while offset + 4 <= len(blob):
        if blob[offset] != 0xFF or (blob[offset + 1] & 0xE0) != 0xE0:
            offset += 1
            continue
        version_bits = (blob[offset + 1] >> 3) & 0x03
        layer_bits = (blob[offset + 1] >> 1) & 0x03
        bitrate_index = (blob[offset + 2] >> 4) & 0x0F
        rate_index = (blob[offset + 2] >> 2) & 0x03
        padding = (blob[offset + 2] >> 1) & 0x01
        if version_bits == 0x01 or layer_bits != 0x01 or bitrate_index in (0, 15) or rate_index == 0x03:
            offset += 1
            continue
        bitrate = (MPEG1_BITRATES if version_bits == 0x03 else MPEG2_BITRATES)[bitrate_index]
        if bitrate == 0:
            offset += 1
            continue
        rates = {0x00: 44100, 0x01: 48000, 0x02: 32000} if version_bits == 0x03 else \
            {0x00: 22050, 0x01: 24000, 0x02: 16000}
        length = (144 if version_bits == 0x03 else 72) * bitrate * 1000 // rates[rate_index] + padding
        if length <= 4:
            offset += 1
            continue
        if offset + length > len(blob):
            return f"truncated after {frames} frames"
        frames += 1
        offset += length
    if frames == 0:
        return "no decodable MPEG frames"

    peak = decoded_peak(path)
    if peak is not None and peak < MIN_PEAK_AMPLITUDE:
        return f"near-silent (peak {peak})"
    return None


def decoded_peak(path: Path) -> int | None:
    """Peak 16-bit sample amplitude, or None when no decoder is available.

    The RIFF chunks are walked rather than assuming a 44-byte header: afconvert
    pads the output with an `FLLR` chunk, so a fixed offset reads padding bytes
    as samples and reports a healthy-looking peak for a silent clip.
    """
    if not shutil.which("afconvert"):
        return None
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "clip.wav"
        proc = subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16", "-o", str(wav), str(path)],
                              capture_output=True)
        if proc.returncode != 0 or not wav.exists():
            return None
        blob = wav.read_bytes()
    if blob[:4] != b"RIFF" or blob[8:12] != b"WAVE":
        return None
    offset = 12
    while offset + 8 <= len(blob):
        chunk_id = blob[offset:offset + 4]
        size = struct.unpack("<I", blob[offset + 4:offset + 8])[0]
        if chunk_id == b"data":
            body = blob[offset + 8:offset + 8 + size]
            samples = struct.unpack(f"<{len(body) // 2}h", body[:len(body) // 2 * 2])
            return max((abs(s) for s in samples), default=0)
        offset += 8 + size + (size & 1)
    return None


def build_jobs(kinds: list[str], levels: set[str] | None, limit: int | None,
               out_dir: Path, ids: set[str] | None = None) -> list[dict]:
    jobs: list[dict] = []
    for kind in kinds:
        subdir, csv_path, text_col = KINDS[kind]
        for row in read_rows(csv_path):
            if levels and row.get("cefr") not in levels:
                continue
            if ids and row["id"] not in ids:
                continue
            text = (row.get(text_col) or "").strip()
            if not text:
                continue
            abs_path = out_dir / subdir / f"{row['id']}.mp3"
            try:
                rel = abs_path.relative_to(ROOT).as_posix()
            except ValueError:  # --out-dir outside the repo (voice comparison runs)
                rel = str(abs_path)
            jobs.append({
                "kind": kind,
                "id": row["id"],
                "cefr": row.get("cefr", ""),
                "text": text,
                "path": rel,
                "abs": abs_path,
            })
    if limit is not None:
        jobs = jobs[:limit]
    return jobs


def synthesize(client, job: dict, voice_name: str, speaking_rate: float, encoding, use_ssml: bool) -> None:
    from google.cloud import texttospeech  # imported lazily so --dry-run needs no credentials

    job["abs"].parent.mkdir(parents=True, exist_ok=True)
    if use_ssml and job["kind"] in SSML_KINDS:
        synthesis_input = texttospeech.SynthesisInput(ssml=build_ssml(job["text"]))
    else:
        synthesis_input = texttospeech.SynthesisInput(text=job["text"])
    response = client.synthesize_speech(
        input=synthesis_input,
        voice=texttospeech.VoiceSelectionParams(language_code=LANGUAGE_CODE, name=voice_name),
        audio_config=texttospeech.AudioConfig(audio_encoding=encoding, speaking_rate=speaking_rate),
    )
    job["abs"].write_bytes(response.audio_content)
    defect = clip_defect(job["abs"])
    if defect:
        # Leave nothing behind: a bad clip that stays on disk would be skipped
        # as "already generated" by the next run.
        job["abs"].unlink(missing_ok=True)
        raise RuntimeError(f"unusable audio for {job['id']!r}: {defect}")


def run_job(client, job: dict, voice_name: str, speaking_rate: float, encoding, force: bool, retries: int,
            use_ssml: bool) -> dict:
    if job["abs"].exists() and job["abs"].stat().st_size > 0 and not force:
        defect = clip_defect(job["abs"])
        if defect is None:
            return {**job, "status": "skipped"}
        print(f"  re-generating {job['path']} ({defect})")
    last_error = None
    for attempt in range(retries + 1):
        try:
            synthesize(client, job, voice_name, speaking_rate, encoding, use_ssml)
            return {**job, "status": "created"}
        except Exception as exc:  # noqa: BLE001 - surfaced in the summary below
            last_error = exc
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
    return {**job, "status": "failed", "error": f"{type(last_error).__name__}: {last_error}"}


def apply_to_csv(results: list[dict]) -> None:
    """Fill audio_file / audio_source / audio_license / audio_duration /
    audio_reviewStatus for every row that now has a clip on disk. Words and
    their examples share data/words.csv, so that file is rewritten once."""
    by_csv: dict[Path, dict[str, dict[str, dict]]] = {}
    for r in results:
        if r.get("status") == "failed":
            continue
        csv_path = KINDS[r["kind"]][1]
        by_csv.setdefault(csv_path, {}).setdefault(r["kind"], {})[r["id"]] = r

    for csv_path, per_kind in by_csv.items():
        rows = read_rows(csv_path)
        fieldnames = list(rows[0].keys())
        touched = 0
        for row in rows:
            for kind, mapping in per_kind.items():
                hit = mapping.get(row["id"])
                if not hit:
                    continue
                prefix = COLUMN_PREFIX[kind]
                row[f"{prefix}file"] = hit["path"]
                row[f"{prefix}source"] = AUDIO_SOURCE
                row[f"{prefix}license"] = AUDIO_LICENSE
                row[f"{prefix}duration"] = mp3_duration(hit["abs"]) or ""
                row[f"{prefix}reviewStatus"] = REVIEW_STATUS
                touched += 1
        write_rows(csv_path, rows, fieldnames)
        print(f"  updated {csv_path.relative_to(ROOT)} ({touched} cells)")


def review_status_lookup(jobs: list[dict]) -> dict[tuple[str, str], str]:
    """The CSV is authoritative for review state. Mirroring it here means a
    manifest rebuild can never downgrade a clip a human already verified."""
    lookup: dict[tuple[str, str], str] = {}
    for kind in {j["kind"] for j in jobs}:
        csv_path = KINDS[kind][1]
        prefix = COLUMN_PREFIX[kind]
        for row in read_rows(csv_path):
            lookup[(kind, row["id"])] = row.get(f"{prefix}reviewStatus") or REVIEW_STATUS
    return lookup


def write_manifest(results: list[dict], jobs: list[dict], todo: list[dict], args, manifest_path: Path) -> None:
    """Manifest lists the clips this run touched or found on disk.

    It is scoped to the jobs that were built, so a filtered run (--kind /
    --level / --id) rewrites the manifest with only that slice. Use
    --manifest-only to rebuild it from every clip present on disk."""
    lookup = review_status_lookup(jobs)
    manifest = {
        "voice": args.voice,
        "languageCode": LANGUAGE_CODE,
        "speakingRate": args.rate,
        "ssmlKinds": sorted(SSML_KINDS) if args.ssml else [],
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "clips": [
            {
                "kind": r["kind"],
                "id": r["id"],
                "cefr": r["cefr"],
                "text": r["text"],
                "ssml": bool(args.ssml and r["kind"] in SSML_KINDS),
                "path": r["path"],
                "durationSec": mp3_duration(r["abs"]),
                "status": lookup.get((r["kind"], r["id"]), REVIEW_STATUS),
            }
            for r in results + [j for j in jobs if j not in todo]
            if r.get("status") != "failed"
        ],
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"manifest {manifest_path} ({len(manifest['clips'])} clips)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--kind", action="append", choices=list(KINDS), help="repeatable; default all three")
    parser.add_argument("--level", action="append", help="repeatable CEFR filter, e.g. --level A1")
    parser.add_argument("--voice", default=DEFAULT_VOICE)
    parser.add_argument("--rate", type=float, default=DEFAULT_RATE, help="speaking rate, 1.0 = normal")
    parser.add_argument("--limit", type=int, help="only process the first N jobs")
    parser.add_argument("--id", action="append", help="repeatable item id filter, e.g. --id talo")
    parser.add_argument("--out-dir", default="assets/audio",
                        help="output directory; use a path outside the repo to compare voices "
                             "without overwriting the canonical clips")
    parser.add_argument("--no-ssml", dest="ssml", action="store_false",
                        help="send every kind as plain text (no punctuation pauses)")
    parser.set_defaults(ssml=True)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--retries", type=int, default=2)
    parser.add_argument("--force", action="store_true", help="re-synthesize clips that already exist")
    parser.add_argument("--dry-run", action="store_true", help="list the work and character count, call no API")
    parser.add_argument("--write-csv", action="store_true", help="write audio_* columns back into the CSVs")
    parser.add_argument("--list-voices", action="store_true", help="print the Finnish voices and exit")
    parser.add_argument("--manifest-only", action="store_true",
                        help="rebuild manifest.json from every clip already on disk; calls no API "
                             "and ignores --kind/--level/--id so a filtered run cannot leave the "
                             "manifest describing only part of the library")
    args = parser.parse_args()

    if args.list_voices:
        from google.cloud import texttospeech
        client = texttospeech.TextToSpeechClient()
        for v in client.list_voices(language_code=LANGUAGE_CODE).voices:
            print(f"{v.name:24} {','.join(v.ssml_gender.name for _ in [0]):8} {v.natural_sample_rate_hertz} Hz")
        return 0

    kinds = args.kind or list(KINDS)
    levels = set(args.level) if args.level else None
    out_dir = Path(args.out_dir).expanduser()
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir
    manifest_path = out_dir / 'manifest.json'

    if args.manifest_only:
        # Deliberately unfiltered: the point is to describe the whole library.
        every = build_jobs(list(KINDS), None, None, out_dir, None)
        present = [j for j in every
                   if j["abs"].exists() and j["abs"].stat().st_size > 0 and clip_defect(j["abs"]) is None]
        missing = len(every) - len(present)
        print(f"manifest-only · {len(present)} clips on disk of {len(every)} possible ({missing} not generated yet)")
        for kind in KINDS:
            print(f"  {kind:9} {sum(1 for j in present if j['kind'] == kind)}")
        write_manifest([], present, [], args, manifest_path)
        return 0

    jobs = build_jobs(kinds, levels, args.limit, out_dir, set(args.id) if args.id else None)
    chars = sum(billed_chars(j, args.ssml) for j in jobs)
    todo = [j for j in jobs
            if args.force or not (j["abs"].exists() and j["abs"].stat().st_size > 0)
            or clip_defect(j["abs"]) is not None]

    print(f"voice {args.voice} · rate {args.rate} · ssml {'on for ' + ','.join(sorted(SSML_KINDS)) if args.ssml else 'off'}")
    print(f"jobs {len(jobs)} ({chars} billed characters) · already on disk {len(jobs) - len(todo)} · to synthesize {len(todo)}")
    for kind in kinds:
        print(f"  {kind:9} {sum(1 for j in jobs if j['kind'] == kind)}")

    if args.dry_run:
        for j in todo[:10]:
            print(f"  would write {j['path']}  <- {j['text'][:60]}")
        if len(todo) > 10:
            print(f"  ... and {len(todo) - 10} more")
        return 0
    if not todo:
        print("nothing to do")
        write_manifest([], jobs, todo, args, manifest_path)
        if args.write_csv:
            apply_to_csv(jobs)
        return 0

    if not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS") and not (Path.home() / ".config/gcloud/application_default_credentials.json").exists():
        print("\nNo Google credentials found. Set GOOGLE_APPLICATION_CREDENTIALS to a service-account JSON\n"
              "or run `gcloud auth application-default login` first.", file=sys.stderr)
        return 2

    from google.cloud import texttospeech
    client = texttospeech.TextToSpeechClient()
    encoding = texttospeech.AudioEncoding.MP3

    results: list[dict] = []
    started = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {
            pool.submit(run_job, client, j, args.voice, args.rate, encoding, args.force, args.retries,
                        args.ssml): j
            for j in todo
        }
        for done in as_completed(futures):
            r = done.result()
            results.append(r)
            if r["status"] == "failed":
                print(f"  FAILED {r['path']}: {r['error']}", file=sys.stderr)
            elif len(results) % 50 == 0:
                print(f"  {len(results)}/{len(todo)} ({time.time() - started:.0f}s)")

    created = sum(1 for r in results if r["status"] == "created")
    failed = [r for r in results if r["status"] == "failed"]
    print(f"\ncreated {created} · skipped {len(results) - created - len(failed)} · failed {len(failed)}")

    write_manifest(results, jobs, todo, args, manifest_path)

    if args.write_csv:
        apply_to_csv(jobs)

    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
