# finnish-learn

[简体中文](README.md) · English

**One word, one picture. Learn by doing.**

A no-login Finnish learning web app. Learn Finnish through Chinese or English glosses, with CEFR A1–C2 levels and groups of five words or sentences. Each flashcard shows IPA, part of speech, singular and plural forms, strong and weak stems, basic grammatical cases and verb types 1–6, with one illustration per sense. Progress stays on your device and moves between devices through JSON export / import — there is no automatic cloud sync.

The first visit plays a full-screen splash animation, then walks through the features one step at a time and finishes by asking which CEFR level to start from (A1–C2); after that you land on **Today**. On later visits the splash plays once per day and the tour never repeats — replay it any time from **Me**.

## Quick start

No dependencies and no build step: open `index.html` in a browser. It also works by double-clicking the file (`file://`), because the content pack is embedded in `app/data.js`.

To serve it locally instead:

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```

`preview.html` is the word-card prototype; `tests/browser-flow.html` is the browser regression page; `tests/game-layout.html` checks game layouts on phones / WebKit.

## Features

| Area | What it does |
| --- | --- |
| Splash & tour | The first visit plays a full-screen splash (a painted Finnish lakeside under the aurora, slowly pushing in); tap anywhere to enter a five-step feature tour. Every step illustrates itself with **real content from the pack** (a memorise card, the seven-stage chain, the codex grid, memory cards, the Today task), and the last step asks for a starting level. Finishing writes `onboarded` and lands on Today. Afterwards the splash plays once per local day (`splashDay`) and the tour never repeats; **Me → Replay the tour** replays both. Three switches in Me — daily splash, interface sounds, auto-play pronunciation — all default to on. Harness pages skip it with `FI_SKIP_INTRO` / `FI_FAST_TEST` / `FI_TEST_FIXED_ITEMS` |
| Top bar & navigation | A **sticky** top bar (`position:sticky`, always visible while the page scrolls): logo and project name on the left, the five tabs **Today / Codex / Articles / Games / Me** in the middle, and a search box, background-music icon, theme icon and GitHub icon on the right. On phones (≤860px) the five tabs move to a fixed bottom bar and the tools sit in the middle of the top bar. The bar uses the same background as the page and aligns to the **1040px** content column, so it blends into the content while scrolling. Practice and games switch to a **single-page focus mode**: the whole top bar and the bottom tab bar disappear, leaving one sticky strip — `✕` (progress saved; returns to Today, where Continue is waiting; Esc does the same) / overall progress bar / `current step / total steps` / music icon — so a stray tap cannot leave a round |
| Global search | Typing in the top-bar search box opens a candidate list (up to 8 rows plus "See all N results in the Codex"). It matches **a word or a meaning** and folds the Finnish vowel letters, so `syoda` still finds `syödä`; results rank exact → prefix → substring → meaning. Picking a candidate opens the word entry, and Previous / Next walk exactly that hit list; Back returns to the tab the search was started from. The input is a persistent element that `sync()` never rewrites, so a re-render cannot steal the caret or break a phone IME mid-composition |
| Theme switching | The top-bar theme icon cycles **Light / Dark / Cool / Warm** and applies immediately; **Me → Appearance** additionally offers "System". Each palette ships its own `theme-color`, so a phone status bar follows along |
| About & word bank | The GitHub icon (or **Me → About**) opens the project info: MIT licence, the repository URL, and three downloadable word banks — `data/words.csv` (980 words), `data/sentences.csv` (151 sentences) and `app/data.js` (the JSON content pack) |
| Articles | The tab exists and the content is still to come: today it shows a "Coming soon" card describing the three planned pieces — original texts graded by CEFR, sentence-by-sentence alignment with vocabulary cards, and full-text audio with shadowing. Neither the article data nor the reader is implemented yet |
| Levels & groups | A1–C2, exactly 5 items per group, word and sentence tracks kept separate; continue to the next group or pause at any time |
| Memorize cards | Lemma, IPA, part of speech, singular/plural, stems and basic cases, CEFR tags on cases and senses, verb-type badge, one image per sense, Chinese and English glosses; a new example sentence under each word highlights the word's actual inflected form, and its gloss follows the same Chinese-only / English-only / both setting; on entry **only the lemma is read aloud** — the example sentence is never chained after it, so tap the "🔊 Play" button beside it whenever you want to hear it |
| Example coverage | All 980 words have an example: 19 from the source workbook, 126 reused from the sentence bank where the word actually occurs, and 835 human-checked rows (`manual`, including 82 real sentences from `suomen_mastari_1.md` plus later practical examples). No template examples remain, so the "Template sentence · needs review" badge no longer appears. Rows with `example_source=manual` in `words.csv` survive every rebuild; all 744 latest rewrites have pre-recorded audio regenerated from their new text |
| Practice flow | **The stage order is fixed and rises in difficulty**: Memorise → Choose → Listen → Find pic → Match → Blanks → Dictation → Done. Modes are never shuffled (recognise a meaning → recognise the sound → recall the word → pair → spell part → write from dictation). Unchecking a mode under **Me → Practice flow** only skips it; the rest keep this order. Only the **five items inside a round are shuffled**, and their order stays fixed inside a group (including after a pause, resume or retry), guaranteed by `session.seed`. Sentence groups skip the word-only modes. Paused sessions saved by the old shuffled build are re-ordered into the fixed sequence on load without losing the current round |
| Learning view | Starting a group opens a single-page full-screen view (an in-app `100dvh` layout — **the browser's native fullscreen API is not used**). The only chrome is the top strip `✕ / overall progress / 1/7 / music`; entering always scrolls back to the top, and both the desktop top bar and the phone tab bar are hidden. The bar advances continuously as `completed stages + progress inside the current stage`, while `1/7` is the stage number (sentence groups show their real count). Games reuse the same strip, with a round / total-round counter. The old pause button and title card are gone; group context (level · kind · title / mistake-only badge) shrinks to one muted line above the stage, and the item counter stays in the stage heading. Content scrolls independently; the top strip and the practice content share a `--focus-width: 1040px` inner column, but the outer surface is now one continuous full-width canvas: the strip has no border or rounded bottom and the stage no longer draws its own card edges, while the ✕ still lines up with the stage's inner text. Phones keep 12px gutters and safe-area padding. Browse pages now use the same 1040px content width (up from 960px), and the top menu drops its bottom divider so its inner elements align with the page content |
| Mistake book | The mistake count on **Today** is tappable. It lists every item missed in practice and games, filterable by words/sentences and CEFR level and sorted by error count. Select up to five items to launch a **virtual review session** through the very same fixed pipeline, without writing group progress. Items answered correctly throughout leave the book; still-missed items stay and gain another error. Single removals and a two-step clear are supported, and every change travels with the progress JSON |
| Games | A separate **Games** tab — it never joins or reorders the fixed seven-stage flow. Four graded games, five rounds each, four answers per question: **Memory match** (word ↔ picture or word ↔ meaning, ten cards / five pairs, move counter), **Sound & picture** (auto-read once, pick one of four WebP pictures, replay button), **Sentence puzzle** (only the 151 curated sentences, tap chunks into order, undo supported), and **Paradigm wheel** (noun cases or verb forms, four choices). **Flashcards** (word or sentence cards, five per deck) work differently: recall from the front, tap Flip to crossfade to the gloss and example, then rate "Knew it" or "Review again"; on a computer Space flips and 1 / 2 rate. Mistake-book items are seeded first. Flashcards are self-rated, not scored — only "Review again" feeds the mistake book, and "Knew it" never auto-removes a historical mistake (graduate from the mistake book instead). Best scores and reviewed-card counts live in `state.games` and travel with the progress file. Group progress is never touched |
| Codex | The **Codex** tab turns all 980 words into picture cards: illustration, lemma, Chinese/English gloss, CEFR level and topic. The in-page search box matches **a word or a meaning** and folds the Finnish vowel letters, so `syoda` still finds `syödä`; filter by A1–C2 level or by topic (47 topics, ordered by size). "Group by" switches between **no grouping / by level / by topic** — when grouped, every group gets its own heading and its own "load more", so paging never pushes later groups off the page; ungrouped is one flat paged list. Tapping a card opens the word entry (the same card as Memorise: IPA, part of speech, number, case table, example) and **reads the lemma aloud on entry** (the example sentence is not chained after it — tap the "🔊 Play" button beside it to hear it). Previous / Next buttons or ← → walk the current filtered list, Esc returns to the grid, and switching words replays the word audio. The codex is a read-only browse layer: it writes no group progress and adds nothing to the mistake book. Illustrations use `loading="lazy"` so 980 images are not fetched up front |
| Choice / listen | 4 options; a correct pick turns green, a wrong one turns red and highlights the right option — no text status label; a retry covers only the missed items |
| Find picture | The prompt shows ONE meaning and no picture; four plain word options. A correct pick flips that card over to reveal the word's illustration and plays its pronunciation once; a wrong pick only turns red and highlights the right option — no flip, no sound. All four cards share **one 1:1 square on desktop and phones alike**, matching the square Word Atlas artwork; the reveal fills the whole card and the box never changes on the flip |
| Dictation | The prompt is read aloud automatically once on entry (normal speed; the slow button stays opt-in); normal 1.0x and slow 0.5x playback; falls back to syllable-separated speech when no clip exists; a retry also includes items solved with a hint. No š / ž in the slots: every question offers 12 clickable Finnish letters in two rows of six, with larger key caps, including all letters still needed. The cloze / dictation **Hint** is a peek: one tap shows the whole word above the slots for 3 seconds and then hides it again; the button locks while the word is showing and unlocks afterwards. A hint never fills a slot, so the learner still spells the word, and hinted words still go into the retry set |
| Pronunciation | Pre-recorded clips are played first when declared (slow = `playbackRate=0.5` with pitch preserved); items without a clip fall back to browser TTS. A card is read aloud once on entering memorize, and once more after a correct pick in Find picture — always the **word only**; example sentences are never chained automatically and stay behind their own button. **Me → Auto-play pronunciation** turns all automatic reading off; it defaults to on |
| Today (home) | A task card on top recommends the next unfinished word group at your **starting level**, lists that group's five words and offers one primary button — "Start learning / Next group / Continue". It also carries a starting-level chip, a streak chip, how many groups you finished today and a 7-day dot strip. Below sit four stat cards (groups done / words learned / study days / mistake book) and then "All groups": six level tabs plus the word and sentence grids. **Browsing another level in the list never changes the starting level** — only Me or the tour does. A paused session no longer gets a separate banner: the task card shows Continue when it is the recommended group, and otherwise that group's grid card becomes Continue and resumes the saved round |
| Me | The old settings dialog, now a page of its own, top to bottom: learning status (current / longest / total days, groups done, words learned, mistake book, 14-day dots) → starting level (A1–C2) → interface language → gloss language → appearance (Light / Dark / Cool / Warm / System) → preference switches (auto-play pronunciation, daily splash, interface sounds — all on by default) → background music switch, a 0–100 volume slider (100% default; live while dragging, saved on release) and the five track previews → the six practice-mode chips with Full / Compact presets → replay the tour → export / import / clear progress → about |
| Study days | Both the Study days stat card and the streak chip on Today open a 14-day panel with longest / current counts. **One finished practice round counts as a study day** (formal groups and mistake-book reviews both count), and extra rounds on the same local day never add a day. Days travel in the progress JSON and merge as a union across devices |
| Encouragement | Every finished round floats a card in the **middle of the screen** over a brief dimming scrim that takes pointer input (~2s, auto-dismiss; tap the scrim or press Esc to close early; the card and scrim fade out together). Four performance tiers based on accuracy / hints / misses supply the copy and stars, a sub-line reads "Choose mode · step 2 of 7 done", and a streak chip plus a mode-specific tip sit below. Finishing the group shows a larger centred card (~3s): trophy, three stars, group title, every stage dot lit and the streak chip. Perfect rounds and group completion add CSS confetti. Only `transform / opacity` are animated, with a static fallback under `prefers-reduced-motion` |
| Share card | A formal seven-stage group adds **Create share card** to its completion page: preview first, then download a 1080×1440 PNG. Five 180px learning illustrations sit in two centred rows of 3 + 2 (sentence groups use a uniform speech-bubble glyph), with the word and Chinese/English gloss underneath. Below them is a **single overall accuracy** (average over the scored modes actually attempted) plus current and total study days, and the footer carries the Finnish Learn mark, the slogan "One word, one picture. Learn by doing." and Word Atlas CC BY 4.0 attribution. Thumbnails are baked as 180px WebP data URLs into `app/card-thumbs.js` (~9MB) at build time, so even `file://` can export artwork reliably. Mistake-review sessions hide the button |
| Cloze / dictation input | Letter slots are read-only (`inputmode="none"`), so tapping a candidate on a phone never opens the IME over the letter board. On a computer you can type straight into the logical cursor (uppercase accepted, ← → to move, Backspace to delete, whole-word paste supported), or still tap the 12 candidates in two rows of six — larger keys (26px on desktop, 23px on phones), every letter needed plus Finnish distractors, no š / ž. The one compound with more than 12 distinct missing letters swaps the outstanding letter into a freed key as each correct one is placed, leaving the other keys in place. The final blank submits automatically |
| Interface language | Chinese / English, switched in Me; buttons, headings, tips, dialogs, mode names, group titles, parts of speech and case names all follow. Word glosses are unaffected |
| Gloss language | Chinese only / English only / both — independent of the interface language |
| Appearance & music | Four palettes — Light / Dark / Cool / Warm — cycled from the top-bar icon, plus "System" in Me. Background music is off by default and offers **five gentle instrumental pieces**: Morning Mist (felt-piano arpeggios) / Snowfall (music-box bells) / Northern Lights (warm pad with a flute melody) / Still Lake (kalimba plucks) / Woodland (piano with a wooden flute). **The music icon in either the top bar or the focus strip cycles Morning Mist → Snowfall → Northern Lights → Still Lake → Woodland → Muted**, and the tooltip plus a toast name the current track; Me can still preview each for 12 seconds, and the choice travels with the exported progress JSON. Track and volume are separate preferences: `bgmVolume` is 0–100 and defaults to 100 (the tracks' tuned level; the slider only attenuates), changes apply live while dragging and are saved on release, and previews follow the slider. 0% is simply inaudible and does not switch the music off. Every piece is a four-bar chord progression (maj7 / m7 / 6 chords) played as an arpeggio with a sparse melody over a warm pad, synthesised live with Web Audio (decaying partials, procedural reverb, compressor and an independent volume node), with no audio files, no network and no licensing |
| Interface sounds | Short cues for taps, tab switches, correct and wrong answers and completion, synthesised live with Web Audio (`app/sfx.js`), with duplicate triggers within 60ms suppressed. **Me → Interface sounds** turns them off; it defaults to on. Browsers without Web Audio degrade silently and never throw |
| Progress | `localStorage` holds group progress, a mistake book, an event log (capped at 2000) and game scores. JSON export includes a checksum and a diff preview; import supports merge or overwrite and deduplicates by `anonId + clientSeq`. When the content-pack version changes, loading migrates `contentVersion` to the current version, keeps the old one as `previousContentVersion`, shows a one-time toast, and preserves every group, mistake, streak day and event — no permanent uncloseable banner |

`preferences.uiLang` (default `zh`) and `meaningLang` are independent settings; both stay on the device and travel with the exported progress file. The `zh` and `en` dictionaries in `app/i18n.js` must have identical keys (checked by the domain tests), so any new interface string needs both languages. Finnish lemmas, glosses, IPA and example sentences are content and are never translated here.

## Content & data

- Runtime pack: `data/packs/a1-core.json`; browser-embedded copy: `app/data.js` (for `file://`)
- Group index: `data/groups.json` (currently 228 groups of 5 items)
- Editable seed: `data/content-source.mjs` (50 words / 35 sentences — the reviewed baseline)
- Human editing layer: `data/words.csv` (980 words), `data/sentences.csv` (151 sentences), UTF-8 BOM, opens in Excel / Numbers; the six `example_fi / example_zh / example_en / example_token / example_source / example_reviewStatus` columns hold one example per word, and `example_source=manual` protects a hand-edited sentence from regeneration
- Topic map: `data/topics.json`; import statistics and review backlog: `data/import/import-report.json`
- Source and license inventory: `data/sources.json`; content types: `src/types/content.ts`

### Where the A1–B1 vocabulary comes from

`data/import/finnish_A1-B1_vocabulary_database.xlsx` is a user-provided workbook with six sheets (960 headwords / 44 fixed expressions / 30 sentences / 6 dialogues / grammar index / usage notes). **Neither CEFR nor YKI publishes an official per-word vocabulary list**, and the workbook itself labels its level column "建议等级，非官方逐词CEFR定级" (suggested level, not an official per-word CEFR grading). Levels are therefore an in-house convention only.

The workbook contains only Finnish lemmas, Chinese glosses, part of speech, suggested level and topic. IPA, English glosses, stems, case tables, verb paradigms, illustrations and audio are all missing. The import pipeline fills those gaps:

```bash
node scripts/export-sheets.mjs        # XLSX -> six reviewable CSV snapshots (dependency-free OOXML reader)
node scripts/build-en-glosses.mjs     # zh -> en cache (committed; normal builds need no network)
node scripts/import-a1-b1.mjs         # merge into data/words.csv / data/sentences.csv
node scripts/import-atlas-images.mjs  # replace all illustrations with Word Atlas WebP (see below; required after a re-import)
node scripts/build-examples.mjs       # add one example per word (workbook -> sentence bank -> template)
node scripts/build-content.mjs && node scripts/build-groups.mjs
```

- English glosses come from `data/import/en-glosses.csv` (1,049 cached entries); `en-overrides.tsv` and `en-verbs.tsv` (166 hand-checked infinitives) fix machine-translation errors.
- Morphology comes from `data/import/kotus-sanalista-2024.tsv` (Kotus declension/conjugation class + consonant-gradation letter, CC BY 4.0; attribution in `KOTUS-NOTICE.txt`), expanded by `scripts/fi-morphology.mjs` into stems, six basic cases and verb-type 1–6 principal parts.
- The 50 reviewed words / 35 sentences keep their IDs and levels; duplicate lemmas are skipped. Imported IDs start with `x`, so re-running the importer is idempotent.
- `scripts/build-examples.mjs` fills one example per word in a fixed "workbook -> sentence bank -> template" order and stores `example_token` so the UI can highlight the inflected form. Template sentences are labelled as needing review in both the CSV and the app; rows with `example_source=manual` are never overwritten.
- Truly indeclinable words (Kotus 99, adverbs, conjunctions) show `—`; words whose paradigm could not be derived are labelled `paradigm pending` and also show `—` — they are **never** mislabelled as indeclinable.
- The whole pipeline is **deterministic**: `SOURCE.txt`, `import-report.json` and `csv-pack.mjs import` record SHA-256 hashes of their inputs rather than build timestamps. With unchanged inputs, two consecutive full rebuilds produce byte-identical output for all 15 generated files, so an empty `git diff` proves nothing drifted.

The CSV bridge is the recommended way to edit vocabulary. Rebuild the group index and embedded data afterwards:

```bash
node scripts/csv-pack.mjs export   # JSON pack -> CSV
# edit data/words.csv and data/sentences.csv
node scripts/csv-pack.mjs check    # validate only, writes nothing
node scripts/csv-pack.mjs import   # CSV -> JSON pack
node scripts/build-content.mjs && node scripts/build-groups.mjs && node scripts/validate-content.mjs --self-test
```

`csv-pack.mjs import` preserves human review status and checks for dangling senses, missing glosses and similar problems. Re-running `import-a1-b1.mjs` only regenerates the `x`-prefixed imported rows; hand-reviewed rows are untouched.

### One CSV row = one complete production unit

When adding vocabulary, fill in the word, glosses, morphology, illustration and audio in a single pass so the same batch never has to be reworked three times. New columns:

| Columns | Purpose |
| --- | --- |
| `image_path` / `image_status` / `image_source` / `image_license` / `image_reviewStatus` / `motif` | One image per sense; `ready` must point to a real file; review state is `pending` or `human-verified` |
| `audio_file` / `audio_source` / `audio_license` / `audio_duration` / `audio_reviewStatus` | One clip per word or sentence; an empty `audio_file` means "no clip yet" and the UI falls back to browser TTS |

Audio convention: put files at `assets/audio/<id>.mp3` (`ogg` / `m4a` / `wav` / `webm` also accepted), set `audio_source` to `tts` / `human` / `other`, record the licence, fill `audio_duration` in seconds (optional) and set `audio_reviewStatus` to `pending` / `human-verified`. **A declared file that does not exist, or a half-filled row, makes `csv-pack.mjs check`, `build-content.mjs` and `validate-content.mjs` fail instead of writing the pack.** Assets that still await human review only produce warnings.

Keep image and audio metadata in the CSV, not in `app/*.js` or `data/content-source.mjs`: the CSV is the authoritative editing layer and overrides the seed on every rebuild. Once clips are present the UI plays them automatically — no code changes needed.

### Full illustration coverage (980 Word Atlas WebP paintings)

Every one of the 980 headwords has one `<id>.webp` (980 files, all distinct) sourced from the sibling **Word Atlas** project's `word-atlas-main/public/atlas/img/` (**CC BY 4.0**), mapped and copied by `scripts/import-atlas-images.mjs`. **No image-generation service is called and no credits are spent.** These 512 x 512 full-colour paintings are richer and higher-quality than the previous vector icons:

```bash
node scripts/import-atlas-images.mjs          # replace all art by meaning + rewrite CSV + report + review page
node scripts/import-atlas-images.mjs --check  # verify only (uniqueness / files / byte drift)
```

| Requirement | How it is met |
| --- | --- |
| No repeated pictures | 980/980 WebP files have distinct SHA-256 hashes. When a synonym already owns the best image, the importer tries curated `ALTERNATES`, then Word Atlas synonym / family words, then same-topic same-level words — so one word gets one distinct picture |
| Uniform size | All source art is 512 x 512, copied as `<id>.webp`; the UI uses `object-fit: cover` for every image box, with square frames in memorize / choice / cloze / dictation and 1:1 option cards in listen / find-picture |
| Concisely reflects meaning | Resolution chain: curated override (101 numbers / pronouns / function words with no literal image) → exact English gloss → de-"to" / singular / de-parenthesis variants → Chinese gloss mapped to a Word Atlas sense. Function words and numerals use the closest concrete image (e.g. `kaksi` → a pair, `kolme` → a triangle, `minä` → oneself) |

**Themes:** WebP art carries its own background, so it is shown **as-is** in both light and dark themes; there is no `.dark.svg` swap. `picture()` in `app/main.js` uses the CSV path directly and theme changes no longer touch the image URL.

**Layout:** the WebP replacement also drove a responsive relayout of every image-bearing screen. Memorize / choice / cloze / dictation now use larger square art frames; the four listen options pair a full-bleed square painting with the Chinese/English meaning; find-picture still shows four text-only words until a correct pick, then fills the 1:1 card with the illustration and a legible word strip. Desktop keeps four cards in one row, phones (≤640px) use a 2×2 grid, and cards only scale down — no portrait strips, tiny letterboxed thumbnails or one-glyph-per-line labels.

**Provenance and attribution:** art comes from [Word Atlas](../../word-atlas-main) (content CC BY 4.0), credited as **Word Atlas contributors — CC BY 4.0** (licence: https://creativecommons.org/licenses/by/4.0/); images were only copied and renamed to Finnish word IDs, with no visual edits. This is recorded in `data/sources.json` and `data/import/atlas-image-report.json`. The report lists each image's source name, match method and SHA-256; **open `tools/illustration-review.html`** to filter by Finnish / Chinese / English / source name and by match method, and review each card (all are still `image_reviewStatus: pending`). All 980 WebP thumbnails (256px; shipped art is 512x512) are base64-inlined, so the page is fully self-contained: it works over `file://` or when only the single HTML file is published.

Output is deterministic: no timestamps, no randomness. With unchanged input, two consecutive runs produce byte-identical WebP files (980), CSV, report and review page. Re-running `import-a1-b1.mjs` resets imported image columns to `pending`, so this importer must always follow it in the rebuild chain. The legacy SVG generator `generate-illustrations.mjs` is kept only as a fallback and is no longer part of the default chain.

## Validation

```bash
node scripts/fi-morphology.mjs --self-test     # Finnish morphology rules (59 cases)
node scripts/validate-content.mjs --self-test  # content structure and level checks
node scripts/csv-pack.mjs --self-test          # CSV round-trip and negative cases
node scripts/import-a1-b1.mjs --dry-run        # report only, writes nothing
node scripts/test-flow.mjs                     # domain and practice-behavior tests
node scripts/import-atlas-images.mjs --check # 980 WebP: uniqueness / files / byte drift
node scripts/build-examples.mjs --check       # 980 examples: source / target token / determinism
node scripts/test-mobile.mjs                   # find-image on phones (needs Node 22+ / local Chrome)
node scripts/test-webkit.mjs                   # all 6 modes + 6 game variants + the mistake book in real WebKit (needs macOS + swiftc)
```

Reproducibility check: rerun `export-sheets.mjs -> build-en-glosses.mjs -> import-a1-b1.mjs -> import-atlas-images.mjs -> build-examples.mjs -> build-content.mjs -> build-groups.mjs`; `git diff` should be empty because no generated file contains a timestamp. Any diff means an input snapshot or derivation rule changed and needs review.

For the browser end-to-end regression, open `tests/browser-flow.html` in headless Chrome; the page prints each assertion result.

`test-mobile.mjs` uses the DevTools Protocol to emulate genuine 1280 (desktop reference) / 641 (4-column breakpoint) / 390 / 360 / 320px viewports and dispatch **real touch events** (plain `--window-size` has a 500px floor in headless Chrome, so it cannot reproduce a phone). It asserts the 2-column grid, that long Finnish lemmas never stack one glyph per line, that the illustration is visible after a tap, and that every card's 1:1 square ratio — before AND after the flip — matches the desktop reference at each phone width. It prints `SKIP` and exits 0 when Node 22's `WebSocket` or a local Chrome is unavailable, so other environments stay green.

`test-webkit.mjs` covers the engine difference Chrome cannot see: it compiles `tests/webkit-find-image.swift` and runs three assertion pages inside a **WKWebView** (the layout engine behind iOS Safari and WeChat in-app browsers). WebKit keeps an anonymous flex box inside every `<button>` and inherits `align-items`, so children of a block button shrink-wrap to their content: the find-image faces once got four different widths (and four different heights), and the choice / match buttons were ~4px narrower than their grid column. Blink ignores `align-items` on a block button, which is why a Chrome-only suite stayed green.

- **Deep suite**: `tests/mobile-find-image.html` measures the four faces and the flipped box at 1280 / 641 / 390 / 360 / 320px, checks the listen grid column, and compares every phone ratio with the desktop 1:1 reference.
- **All-modes suite**: `tests/mobile-all-modes.html` seeds a paused session directly in one mode and covers choice / listen / findImage / match / cloze / dictation at 390 / 360 / 320px — horizontal overflow, one-glyph-per-line wrapping, alignment to the grid column, usable tap targets — and performs a **real interaction** (answer feedback / tile selection / hint reveal) so a painted-but-dead card cannot pass. Three dark-theme cases also assert that `<img>` keeps the same `.webp` path as the light theme rather than a variant or a placeholder fallback.

It prints `SKIP` and exits 0 off macOS or without `swiftc`.

## Project structure

```
index.html / preview.html     app entry and word-card prototype
app/data.js                   embedded content pack (window.FI_DATA)
app/grouping.js               grouping, question generation, scoring; recipes for the five music tracks
app/i18n.js                   zh/en UI strings and mode/group/POS/case name maps
app/icons.js                  inline SVG icon set (Lucide-style, 24×24, currentColor)
app/games.js                  deterministic question builders for the four review games (DOM-free)
app/store.js                  local progress, import/export, preferences, game best scores
app/shell.js                  app shell: sticky top bar, tab navigation, global search, theme cycle, about dialog, splash and tour
app/sfx.js                    interface sounds (short Web Audio cues)
app/main.js                   UI and flow controller
app/styles.css                Light / Dark / Cool / Warm palettes plus the shell, tour, Today and Me styles
app/bgm.js                    live synthesis (partials, pad, reverb, compressor, volume node), preview and switching of the five gentle tracks
app/share-card.js             1080x1440 Canvas share card, preview and PNG export
app/card-thumbs.js            build-time bundle of 980 embedded 180px WebP data URLs
data/                         content pack, groups, CSV files, topic map, source inventory
data/import/                  source XLSX, six CSV snapshots, en cache, Kotus list, import report
assets/illustrations/         finished illustrations (980 Word Atlas WebP, one per word)
assets/ui/                    interface artwork (splash lakeside aurora, article placeholder — AI-generated)
assets/audio/                 pre-recorded clips (empty for now; declared in CSV)
tools/illustration-review.html  searchable self-contained review page for all 980 WebP images
scripts/xlsx-read.mjs         dependency-free XLSX reader (inlineStr / sharedStrings)
scripts/export-sheets.mjs     workbook -> six CSV snapshots
scripts/build-en-glosses.mjs  zh -> en translation cache
scripts/fi-morphology.mjs     Finnish morphology / IPA rule derivation
scripts/import-a1-b1.mjs      idempotent A1-B1 merge importer
scripts/import-atlas-images.mjs     Word Atlas WebP illustration importer (semantic matching)
scripts/build-examples.mjs          idempotent per-word example generator (workbook -> bank -> template)
scripts/generate-illustrations.mjs  legacy SVG generator (fallback only, not in default chain)
scripts/test-mobile.mjs       mobile find-image regression (CDP viewport + touch)
scripts/test-webkit.mjs       all-6-mode real-WKWebView regression (macOS)
scripts/                      other build, validation, CSV bridge and domain tests
tests/browser-flow.html       full browser regression
tests/mobile-find-image.html  find-image deep assertions (viewport / long words / real touch)
tests/mobile-all-modes.html   layout / interaction / theme assertions for all 6 modes
tests/game-layout.html        layout assertions for all 6 game variants and the mistake book
tests/webkit-find-image.swift WKWebView geometry probe (compiled by test-webkit.mjs)
```

## Known limitations

- All 980 illustrations are finished Word Atlas WebP paintings (512 x 512 full-colour, one distinct image per word); geometric placeholders are gone. **All are still `image_reviewStatus: pending`** and need a human pass in `tools/illustration-review.html` before being marked `human-verified`. Numbers, pronouns and function words use the closest approximation (filter the review page by `override` / `topic` to focus on those), so their semantics may be imprecise.
- The pack declares 0 audio clips, so every item currently uses browser speech synthesis. Most devices lack a `fi-FI` voice, which distorts long/short vowels and `ä/ö/å`. Filling the `audio_*` columns and adding the files automatically switches playback to the recordings.
- **On imported rows the IPA, English glosses, stems, six basic cases and verb principal parts are all `auto-derived` rule output and have NOT been checked by a Finnish linguist — do not publish them as teaching material.** 800/930 imported lemmas had a Kotus class; the rest were inferred from word shape or marked `paradigm pending`. The workbook's levels are suggestions only.
- Imported sentences carry token chips without `senseId` / case annotation (the workbook has no interlinear glosses), so no CEFR gate is inferred from glosses.
- Colloquial (Puhekieli) variants, collocations and the grammar index are preserved in `data/import/*.csv` but not yet surfaced in the app.
- A1 now renders 83 group cards (69 word + 14 sentence) on one page. Pagination or a "show unstudied only" filter is a sensible next UX step; for now all groups are listed.
- The five music tracks are generative light music (fixed chord progressions and arpeggio patterns, random melody notes and velocities), not recorded compositions: offline and licence-free, but the details differ every time and the timbre depends on the device. `FI.Bgm.renderOffline()` renders a track offline and returns its peak / RMS, which the tests use to prove nothing clips or falls silent; it always renders at 100%, measuring the recipe rather than the slider position. Volume uses its own `GainNode`, and `setVolume()` ramps with `setTargetAtTime` so dragging never interrupts the master fade-in. To use real recordings later, drop files into `assets/bgm/` and swap the synthesis graph in `app/bgm.js` for `<audio loop>` playback — the `FI.BGM_TRACKS` list and the Me UI stay as they are.
- `app/card-thumbs.js` is generated by `python3 scripts/build-card-thumbs.py` (requires Pillow): it shrinks the 980 illustrations to 180px WebP and embeds them as data URLs, so a `file://` canvas is never tainted and share cards always export with artwork. Re-run the script after the word pack or illustrations change.
- Share-card artwork keeps its Word Atlas CC BY 4.0 credit in the footer; sentence groups have no dedicated art and use a uniform speech-bubble glyph.
- No accounts, no backend, no automatic sync; moving to another device requires a JSON export / import.
- The two interface images in `assets/ui/` (the splash scene and the article placeholder) are AI-generated and stylistically different from the Word Atlas word illustrations. They are decorative only and carry no learning content, so replacing them with hand-made art or photographs changes nothing functionally.
- Do not rename the internal keys `finnish-learn:v1` (storage key) or `finnish-learn-progress` (export format), or existing progress and exported files become unreadable.

## License

Project source is MIT License — see [LICENSE](LICENSE). Third-party assets carry their own licences: **illustrations come from Word Atlas, content CC BY 4.0, credited to Word Atlas contributors** (licence: https://creativecommons.org/licenses/by/4.0/; images were only copied and renamed to word IDs). **The two interface images in `assets/ui/` (the splash scene and the article placeholder) are AI-generated originals**, cropped and converted to WebP for this project only. Legacy Lucide Icons v1.74.0 is ISC (`data/import/LUCIDE-NOTICE.txt`, only the fallback generator's glyph source), Kotus / Yle word lists are CC BY 4.0 (`data/import/KOTUS-NOTICE.txt`), and the user-provided A1–B1 workbook is used with the project owner's permission. Full inventory: `data/sources.json`.
