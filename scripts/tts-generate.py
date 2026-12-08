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

Voice: Finnish has no Neural2/Studio voice, so the best available quality is
WaveNet. fi-FI-Wavenet-A is the default; --voice lists the alternatives.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS_CSV = ROOT / "data" / "words.csv"
SENTENCES_CSV = ROOT / "data" / "sentences.csv"
AUDIO_DIR = ROOT / "assets" / "audio"
MANIFEST = AUDIO_DIR / "manifest.json"

LANGUAGE_CODE = "fi-FI"
DEFAULT_VOICE = "fi-FI-Wavenet-A"
AUDIO_LICENSE = "Google Cloud TTS output (see https://cloud.google.com/text-to-speech/docs/overview)"
AUDIO_SOURCE = "tts"
REVIEW_STATUS = "pending"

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


def build_jobs(kinds: list[str], levels: set[str] | None, limit: int | None) -> list[dict]:
    jobs: list[dict] = []
    for kind in kinds:
        subdir, csv_path, text_col = KINDS[kind]
        for row in read_rows(csv_path):
            if levels and row.get("cefr") not in levels:
                continue
            text = (row.get(text_col) or "").strip()
            if not text:
                continue
            rel = f"assets/audio/{subdir}/{row['id']}.mp3"
            jobs.append({
                "kind": kind,
                "id": row["id"],
                "cefr": row.get("cefr", ""),
                "text": text,
                "path": rel,
                "abs": ROOT / rel,
            })
    if limit is not None:
        jobs = jobs[:limit]
    return jobs


def synthesize(client, job: dict, voice_name: str, speaking_rate: float, encoding) -> None:
    from google.cloud import texttospeech  # imported lazily so --dry-run needs no credentials

    job["abs"].parent.mkdir(parents=True, exist_ok=True)
    response = client.synthesize_speech(
        input=texttospeech.SynthesisInput(text=job["text"]),
        voice=texttospeech.VoiceSelectionParams(language_code=LANGUAGE_CODE, name=voice_name),
        audio_config=texttospeech.AudioConfig(audio_encoding=encoding, speaking_rate=speaking_rate),
    )
    job["abs"].write_bytes(response.audio_content)


def run_job(client, job: dict, voice_name: str, speaking_rate: float, encoding, force: bool, retries: int) -> dict:
    if job["abs"].exists() and job["abs"].stat().st_size > 0 and not force:
        return {**job, "status": "skipped"}
    last_error = None
    for attempt in range(retries + 1):
        try:
            synthesize(client, job, voice_name, speaking_rate, encoding)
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


def write_manifest(results: list[dict], jobs: list[dict], todo: list[dict], args) -> None:
    """Manifest covers every clip that exists on disk, so a re-run refreshes
    durations (and re-lists clips) without re-synthesizing anything."""
    manifest = {
        "voice": args.voice,
        "languageCode": LANGUAGE_CODE,
        "speakingRate": args.rate,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "clips": [
            {
                "kind": r["kind"],
                "id": r["id"],
                "cefr": r["cefr"],
                "text": r["text"],
                "path": r["path"],
                "durationSec": mp3_duration(r["abs"]),
                "status": REVIEW_STATUS,
            }
            for r in results + [j for j in jobs if j not in todo]
            if r.get("status") != "failed"
        ],
    }
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"manifest {MANIFEST.relative_to(ROOT)} ({len(manifest['clips'])} clips)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--kind", action="append", choices=list(KINDS), help="repeatable; default all three")
    parser.add_argument("--level", action="append", help="repeatable CEFR filter, e.g. --level A1")
    parser.add_argument("--voice", default=DEFAULT_VOICE)
    parser.add_argument("--rate", type=float, default=1.0, help="speaking rate, 1.0 = normal")
    parser.add_argument("--limit", type=int, help="only process the first N jobs")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--retries", type=int, default=2)
    parser.add_argument("--force", action="store_true", help="re-synthesize clips that already exist")
    parser.add_argument("--dry-run", action="store_true", help="list the work and character count, call no API")
    parser.add_argument("--write-csv", action="store_true", help="write audio_* columns back into the CSVs")
    parser.add_argument("--list-voices", action="store_true", help="print the Finnish voices and exit")
    args = parser.parse_args()

    if args.list_voices:
        from google.cloud import texttospeech
        client = texttospeech.TextToSpeechClient()
        for v in client.list_voices(language_code=LANGUAGE_CODE).voices:
            print(f"{v.name:24} {','.join(v.ssml_gender.name for _ in [0]):8} {v.natural_sample_rate_hertz} Hz")
        return 0

    kinds = args.kind or list(KINDS)
    levels = set(args.level) if args.level else None
    jobs = build_jobs(kinds, levels, args.limit)
    chars = sum(len(j["text"]) for j in jobs)
    todo = [j for j in jobs if args.force or not (j["abs"].exists() and j["abs"].stat().st_size > 0)]

    print(f"voice {args.voice} · rate {args.rate}")
    print(f"jobs {len(jobs)} ({chars} characters) · already on disk {len(jobs) - len(todo)} · to synthesize {len(todo)}")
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
        write_manifest([], jobs, todo, args)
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
            pool.submit(run_job, client, j, args.voice, args.rate, encoding, args.force, args.retries): j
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

    write_manifest(results, jobs, todo, args)

    if args.write_csv:
        apply_to_csv(jobs)

    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
