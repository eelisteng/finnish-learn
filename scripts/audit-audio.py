#!/usr/bin/env python3
"""Audit the generated MP3 library for unusable clips.

A size check is not enough. Two real failure modes produce files that look
perfectly valid on disk and even decode without error:

  * a response cut short mid-download, leaving a frame that runs past EOF
  * a near-silent response for very short text (peak ~100-500 on the 16-bit
    scale, versus 8,000-30,000 for healthy Google TTS output)

Both stop the player after a fraction of a second. This decodes every clip and
reports anything that fails either check, so the broken ones can be regenerated
with `tts-generate.py --force`.

Usage:
    python3 scripts/audit-audio.py            # human summary
    python3 scripts/audit-audio.py --json     # machine-readable
    python3 scripts/audit-audio.py --ids      # kind:id pairs to regenerate
"""
from __future__ import annotations

import argparse
import csv
import json
import shutil
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS_CSV = ROOT / "data" / "words.csv"
SENTENCES_CSV = ROOT / "data" / "sentences.csv"
AUDIO_DIR = ROOT / "assets" / "audio"

KINDS = {
    "word": ("words", WORDS_CSV, "lemma"),
    "example": ("examples", WORDS_CSV, "example_fi"),
    "sentence": ("sentences", SENTENCES_CSV, "fiText"),
}

MIN_PEAK_AMPLITUDE = 2000

MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]


def read_rows(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


def frame_scan(blob: bytes) -> tuple[int, bool]:
    """Return (frame count, truncated) for a Layer III stream."""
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
            return frames, True
        frames += 1
        offset += length
    return frames, False


def decoded_peak(path: Path) -> int | None:
    """Peak 16-bit sample amplitude via afconvert, or None if unavailable.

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


def inspect(entry: tuple[str, str, str, Path]) -> dict | None:
    kind, item_id, text, path = entry
    if not path.exists() or path.stat().st_size == 0:
        return {"kind": kind, "id": item_id, "text": text, "reason": "missing"}
    blob = path.read_bytes()
    frames, truncated = frame_scan(blob)
    peak = decoded_peak(path)
    reason = None
    if frames == 0:
        reason = "no-frames"
    elif truncated:
        reason = "truncated"
    elif peak is not None and peak < MIN_PEAK_AMPLITUDE:
        reason = "near-silent"
    if reason is None:
        return None
    return {"kind": kind, "id": item_id, "text": text, "reason": reason,
            "bytes": len(blob), "frames": frames, "peak": peak}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--json", action="store_true", help="emit JSON instead of a table")
    parser.add_argument("--ids", action="store_true", help="print only kind:id pairs needing regeneration")
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    if not shutil.which("afconvert"):
        print("warning: afconvert not found, silence detection is disabled", file=sys.stderr)

    entries: list[tuple[str, str, str, Path]] = []
    for kind, (subdir, csv_path, text_col) in KINDS.items():
        for row in read_rows(csv_path):
            text = (row.get(text_col) or "").strip()
            if text:
                entries.append((kind, row["id"], text, AUDIO_DIR / subdir / f"{row['id']}.mp3"))

    with ThreadPoolExecutor(args.workers) as pool:
        problems = [p for p in pool.map(inspect, entries) if p]

    if args.ids:
        for p in problems:
            print(f"{p['kind']}:{p['id']}")
        return 1 if problems else 0

    if args.json:
        print(json.dumps({"checked": len(entries), "problems": problems}, ensure_ascii=False, indent=2))
        return 1 if problems else 0

    print(f"checked {len(entries)} clips · {len(problems)} need attention")
    for p in sorted(problems, key=lambda x: (x["kind"], x.get("peak") or 0)):
        print(f"  {p['kind']:8} {p['id']:20} {p['reason']:12} "
              f"{str(p.get('bytes')):>6}B  peak={str(p.get('peak')):>6}  {p['text'][:44]}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
