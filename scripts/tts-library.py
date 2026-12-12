#!/usr/bin/env python3
"""Generate one audio clip per line of the 文库 library.

    python3 scripts/tts-library.py [--dry-run] [--force] [--workers N]
                                   [--retries N] [--limit N] [--id LINE_ID]
                                   [--manifest-only]

Reads   data/library/mastari1.json      (built by scripts/build-library.py)
        data/library/mastari1-voices.json
Writes  assets/audio/library/<lineId>.mp3
        assets/audio/library/manifest.json
        data/library/mastari1.json      (adds audio.path / voice / durationSec)

Every speaker gets their own voice, so a dialogue actually sounds like two
people talking; narration falls back to the narrator voice. The whole-text
"play" button in the app simply walks these clips in order, so nothing is
generated twice. Run scripts/build-library.py afterwards to refresh
app/library.js — it preserves the audio metadata written here.
"""
import argparse
import importlib.util
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB_JSON = ROOT / 'data' / 'library' / 'mastari1.json'
VOICES = ROOT / 'data' / 'library' / 'mastari1-voices.json'
OUT_DIR = ROOT / 'assets' / 'audio' / 'library'
MANIFEST = OUT_DIR / 'manifest.json'

# Reuse the word-pack generator's SSML, duration and defect helpers so both
# libraries sound and validate identically.
_spec = importlib.util.spec_from_file_location('tts_generate', ROOT / 'scripts' / 'tts-generate.py')
tg = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tg)


def load_jobs(limit=None, ids=None):
    data = json.loads(LIB_JSON.read_text(encoding='utf-8'))
    voices = json.loads(VOICES.read_text(encoding='utf-8'))
    jobs = []
    for ch in data['chapters']:
        for text in ch['texts']:
            for line in text['lines']:
                if ids and line['id'] not in ids:
                    continue
                voice = voices['speakers'].get(line.get('speaker') or '', voices['narrator'])
                rel = f'assets/audio/library/{line["id"]}.mp3'
                jobs.append({
                    'id': line['id'],
                    'kind': 'sentence',  # long enough to want punctuation pauses
                    'text': line['text'],
                    'speaker': line.get('speaker'),
                    'voice': voice,
                    'path': rel,
                    'abs': ROOT / rel,
                })
    if limit:
        jobs = jobs[:limit]
    return data, jobs


def write_manifest(jobs):
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    clips = []
    for j in jobs:
        if not (j['abs'].exists() and j['abs'].stat().st_size > 0):
            continue
        clips.append({
            'kind': 'library',
            'id': j['id'],
            'text': j['text'],
            'speaker': j['speaker'],
            'voice': j['voice'],
            'path': j['path'],
            'durationSec': tg.mp3_duration(j['abs']),
            'status': 'pending',
        })
    MANIFEST.write_text(json.dumps({
        'languageCode': tg.LANGUAGE_CODE,
        'speakingRate': tg.DEFAULT_RATE,
        'ssmlKinds': ['library'],
        'generatedAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
        'clips': clips,
    }, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return len(clips)


def apply_to_json(data, jobs):
    by_id = {j['id']: j for j in jobs}
    for ch in data['chapters']:
        for text in ch['texts']:
            for line in text['lines']:
                job = by_id.get(line['id'])
                if not job or not job['abs'].exists():
                    continue
                line['audio'] = {
                    'path': job['path'],
                    'voice': job['voice'],
                    'durationSec': tg.mp3_duration(job['abs']),
                }
    LIB_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--manifest-only', action='store_true')
    ap.add_argument('--limit', type=int)
    ap.add_argument('--id', action='append')
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--retries', type=int, default=2)
    ap.add_argument('--ssml', action='store_true',
                    help='wrap each line in punctuation pauses (measured ~2x slower on '
                         'Chirp3-HD, so plain text is the default for dialogue lines)')
    args = ap.parse_args()

    data, jobs = load_jobs(args.limit, set(args.id) if args.id else None)

    if args.manifest_only:
        print(f'manifest-only · {write_manifest(jobs)} clips on disk of {len(jobs)} possible')
        apply_to_json(data, jobs)
        return 0

    from google.cloud import texttospeech
    encoding = texttospeech.AudioEncoding.MP3
    todo = [j for j in jobs
            if args.force
            or not (j['abs'].exists() and j['abs'].stat().st_size > 0)
            or tg.clip_defect(j['abs']) is not None]
    chars = sum(len(tg.build_ssml(j['text'])) if args.ssml else len(j['text']) for j in jobs)
    print(f'voices {len({j["voice"] for j in jobs})} · rate {tg.DEFAULT_RATE} · ssml {"on" if args.ssml else "off"}')
    print(f'jobs {len(jobs)} ({chars} billed characters) · already on disk {len(jobs) - len(todo)} '
          f'· to synthesize {len(todo)}')
    if args.dry_run:
        return 0

    client = texttospeech.TextToSpeechClient()

    created = failed = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(tg.run_job, client, j, j['voice'], tg.DEFAULT_RATE,
                               encoding, args.force, args.retries, args.ssml): j for j in todo}
        for i, fut in enumerate(as_completed(futures), 1):
            res = fut.result()
            if res['status'] == 'failed':
                failed += 1
                print(f'  FAILED {res["path"]}: {res.get("error")}')
            else:
                created += 1
            if i % 50 == 0:
                print(f'  {i}/{len(todo)} ({int(time.time() - START)}s)')
    print(f'created {created} · failed {failed}')
    print(f'manifest {MANIFEST} ({write_manifest(jobs)} clips)')
    apply_to_json(data, jobs)
    return 1 if failed else 0


START = time.time()

if __name__ == '__main__':
    sys.exit(main())
