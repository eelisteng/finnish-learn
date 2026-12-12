/* Learning flow controller.
   The stage order is FIXED and pedagogical: memorise first, then the enabled
   practice modes in easy-to-hard registry order (choice, listen, findImage,
   match, cloze, dictation), then complete. Mode order must never be shuffled.
   Only the five items inside a round may be shuffled. Each session carries a
   seed so a paused group resumes with exactly the same item order. Every
   practice round ends with a result screen offering "continue" or "retry
   only the wrong items".

   All interface strings come from app/i18n.js and follow preferences.uiLang
   (zh / en). Word and sentence meanings follow the separate meaningLang
   preference. Display preferences are local-only and travel with the
   portable progress file.

   Feedback is intentionally colour-only: a correct option turns green, a
   wrong one turns red (and the right option is highlighted). No status label
   is printed under the options, and the stage itself no longer flashes.
   Find-image adds one extra, non-textual reward: the correctly picked word
   card flips over to its illustration and the word is read aloud once. */
(function () {
  const FI = window.FI
  const { pack, groups: groupIndex, topics: topicTable } = window.FI_DATA
  const maps = FI.itemMaps(pack)
  const groupById = new Map(groupIndex.groups.map((g) => [g.id, g]))
  const app = document.getElementById('app')
  const modalRoot = document.getElementById('modal-root')
  const celebrateRoot = document.getElementById('celebrate-root')
  const toastEl = document.getElementById('toast')

  // Codex cards are rendered in pages. 980 words with 980 WebP illustrations
  // would otherwise build one enormous DOM in a single innerHTML write.
  const CODEX_PAGE = 60

  // Browser regression sets FI_FAST_TEST to collapse every transition timer.
  const FAST = Boolean(window.FI_FAST_TEST)
  // The headless suites suppress auto-reading unless they opt in; a real
  // learner follows the "自动播放发音" switch in the Me tab.
  const AUTOPLAY_TEST = !FAST || Boolean(window.FI_TEST_AUTOPLAY)
  const autoplayOn = () => pref().autoplay !== false && AUTOPLAY_TEST
  const SHELL = window.FI.Shell ?? null
  // Interface sounds are optional and must never break a flow.
  const sfx = (name) => { try { FI.Sfx?.play(name) } catch { /* silence is fine */ } }
  // Mode order is always fixed. Only the item order is seeded. The browser
  // regression freezes the items during its deterministic walkthrough and
  // clears this hook afterwards to exercise real shuffled sessions.
  const fixedItems = () => window.FI_TEST_FIXED_ITEMS === true
  const newSeed = () => (Math.random() * 0xffffffff) >>> 0
  const DELAY = {
    feedback: FAST ? 6 : 880,
    // The find-image reward has to stay on screen long enough for the flip,
    // the illustration and the pronunciation to register on a phone.
    flipReward: FAST ? 6 : 1500,
    transition: FAST ? 6 : 1000,
    matchWrong: FAST ? 6 : 640,
    matchClear: FAST ? 6 : 1050,
    // The hint is a peek, not a fill: the whole word shows for three seconds
    // and then disappears, so the learner still spells it from memory.
    peek: FAST ? 6 : 3000,
  }

  let state = FI.Store.load()
  let session = null
  // Review games live in their own layer: they never replace the paused
  // practice session and never reorder the fixed seven-stage pipeline.
  let gameSession = null
  // ui.level is only the level being browsed in the "all groups" list. The
  // learning start level is preferences.targetLevel and never follows a browse.
  let ui = {
    view: 'today', level: state.preferences.targetLevel ?? 'A1', timer: null, token: 0,
    transition: false, modal: false,
    mistakeKind: 'word', mistakeLevel: 'all', mistakeSelected: [], confirmMistakeClear: false,
    // Codex (图鉴): a read-only browse layer over every word in the pack. It
    // never touches practice progress, the mistake book or the fixed pipeline.
    // `shown` caps the flat (ungrouped) list; `shownBy` caps each group
    // separately so one group's "more" never expands the others. `pool` is
    // the ordered hit list when a word was opened from the top-bar search.
    codex: { q: '', level: 'all', topic: 'all', group: 'level', detailId: null, shown: CODEX_PAGE, shownBy: {}, pool: null, returnView: 'codex' },
  }
  let pendingImport = null
  let lastSlot = null
  let celebrateTimer = null

  /** A mistake-review session carries a virtual group so it can reuse the
      exact same fixed pipeline. It is rebuilt from the session on resume. */
  function currentGroup(s = session) {
    if (!s) return null
    const found = groupById.get(s.groupId)
    if (found) return found
    if (!s.review) return null
    const itemIds = (s.itemIds ?? []).slice()
    const level = itemIds.length
      ? (source(s.kind).get(itemIds[0])?.cefr ?? 'mixed')
      : 'mixed'
    return {
      id: s.groupId, title: t('mistake.review.group'), titleEn: 'Mistake review',
      kind: s.kind, level, itemIds, size: itemIds.length,
    }
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const today = () => FI.Streak.localDay()
  const source = (kind) => (kind === 'word' ? maps.words : maps.sentences)
  const SELECT_MODES = ['choice', 'listen', 'findImage']
  // Cloze and dictation share the underline-slot renderer; they differ in
  // what is revealed, what the prompt shows and how strictly we score.
  const LETTER_MODES = ['cloze', 'dictation']
  const pref = () => state.preferences

  /* ── localised text helpers ────────────────────────────────── */
  const uiLang = () => pref().uiLang
  const t = (key, vars) => FI.tr(uiLang(), key, vars)            // plain text
  const th = (key, vars) => FI.trHtml(uiLang(), key, vars)        // HTML-safe
  const modeLabel = (m) => FI.modeLabel(m, uiLang())
  const modeShort = (m) => FI.modeShort(m, uiLang())
  const modeDesc = (m) => FI.modeDesc(m, uiLang())
  const groupTitle = (g) => FI.groupTitle(g, uiLang())
  const themeName = (v) => t(`theme.${v}`)
  const bgmName = (id) => FI.bgmName(id, uiLang())
  const bgmDesc = (id) => FI.bgmDesc(id, uiLang())

  /* ── study streak ──────────────────────────────────────────── */
  const starSvg = () => '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.85 5.9 6.5.9-4.7 4.55 1.13 6.45L12 17.4l-5.78 3 1.13-6.45-4.7-4.55 6.5-.9z"/></svg>'
  function showStreak() {
    const s = FI.Streak.streakStats(state)
    const set = new Set(s.days)
    const dots = []
    let day = today()
    for (let i = 0; i < 14; i++) { dots.unshift(day); day = FI.Streak.dayBefore(day) }
    showModal(`<h3>${th('streak.panel.title')}</h3>
      <div class="streak-hero">${starSvg()}<b>${s.current}</b><span>${th('streak.panel.current')}</span></div>
      <p>${th('streak.panel.summary', { longest: s.longest, total: s.total })}</p>
      <div class="streak-week">${dots.map((d) => `<span class="streak-dot ${set.has(d) ? 'on' : ''}" title="${esc(d)}"></span>`).join('')}</div>
      <p class="tip">${th('streak.panel.days')}</p>
      <div class="actions"><button class="btn primary" data-modal="cancel">${th('common.close')}</button></div>`)
  }
  function celebrationTier(result) {
    if (!result) return 'retry'
    if (result.percent === 100 && result.perfect) return 'perfect'
    if (result.percent >= 80 && (result.hintIds?.length || result.extraCount)) return 'hinted'
    if (result.percent >= 60) return 'near'
    return 'retry'
  }
  /** Encouragement after each stage: a centred card over a dimming scrim.
      The scrim briefly takes over pointer input so attention stays on the
      card; auto-dismiss, a tap or Esc all fade both out together. */
  let celebrateShownAt = 0
  function dismissCelebration() {
    if (!celebrateRoot.firstChild) return
    clearTimeout(celebrateTimer)
    celebrateTimer = null
    if (FAST) { celebrateRoot.innerHTML = ''; return }
    const wrap = celebrateRoot.firstElementChild
    if (wrap?.classList?.contains('leaving')) return
    wrap?.classList.add('leaving')
    celebrateTimer = setTimeout(() => { celebrateRoot.innerHTML = '' }, 170)
  }
  function showCelebration(kind, data = {}) {
    const s = FI.Streak.streakStats(state)
    const tier = kind === 'group' ? 'group' : celebrationTier(data.result)
    const title = kind === 'group' ? t('celebrate.group.title') : t(`celebrate.round.${tier}`)
    const stars = tier === 'perfect' || tier === 'group' ? 3 : (tier === 'retry' ? 0 : 1)
    const modeTip = kind === 'group' || tier === 'perfect' || !data.result?.mode
      ? '' : t(`celebrate.mode.${data.result.mode}`)
    const desc = kind === 'group' && data.group
      ? t('celebrate.group.desc', { id: data.group.id, title: groupTitle(data.group) }) : ''
    const sub = kind === 'group'
      ? desc
      : (data.result?.mode ? t('celebrate.step', { mode: modeLabel(data.result.mode), i: data.step ?? 1, n: data.steps ?? 7 }) : '')
    const festive = tier === 'perfect' || tier === 'group'
    const confetti = festive ? `<div class="celebrate-confetti" aria-hidden="true">${'<i></i>'.repeat(12)}</div>` : ''
    const trophy = kind === 'group' ? `<div class="celebrate-trophy">${FI.icon('trophy')}</div>` : ''
    const stepDots = kind === 'group' ? `<div class="celebrate-steps" aria-hidden="true">${'<i></i>'.repeat(data.steps ?? 7)}</div>` : ''
    celebrateRoot.innerHTML = `<div class="celebrate-wrap"><div class="celebrate ${kind} tier-${esc(tier)}" role="status" title="${esc(t('celebrate.dismiss'))}">
      ${confetti}${trophy}
      <div class="celebrate-stars">${starSvg().repeat(stars)}</div>
      <h4>${esc(title)}</h4>
      ${sub ? `<p class="celebrate-sub">${esc(sub)}</p>` : ''}
      <div class="celebrate-streak">${starSvg()}<b>${th('celebrate.streakChip', { n: s.current })}</b></div>
      ${modeTip ? `<p class="celebrate-tip">${esc(modeTip)}</p>` : ''}
      ${stepDots}
    </div></div>`
    celebrateShownAt = Date.now()
    clearTimeout(celebrateTimer)
    celebrateTimer = setTimeout(dismissCelebration, FAST ? 60 : (kind === 'group' ? 3000 : 2000))
  }
  const uiName = () => (FI.UI_LANG_NAME ?? {})[uiLang()] ?? uiLang()
  const kindName = (kind) => t(`head.kind.${kind}`)
  const groupKindName = (kind) => t(`head.group.${kind}`)

  /* ── display preferences ───────────────────────────────────── */
  function applyTheme() {
    const choice = pref().theme
    const resolved = choice === 'system'
      ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : choice
    document.documentElement.dataset.theme = resolved
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', THEME_COLOR[resolved] ?? THEME_COLOR.light)
  }
  // Browser chrome colour per palette, so a phone status bar matches the page.
  const THEME_COLOR = { light: '#F4F7FA', dark: '#0F1720', cool: '#EAF2FA', warm: '#FBF4E9' }
  function applyBgm() {
    if (!FI.Bgm) return
    FI.Bgm.setVolume(pref().bgmVolume)
    FI.Bgm.setTrack(pref().bgmTrack)
    if (pref().bgm) FI.Bgm.start(pref().bgmTrack)
    else FI.Bgm.stop()
  }
  function applyUiLang() {
    document.documentElement.lang = uiLang() === 'en' ? 'en' : 'zh-CN'
    document.title = t('app.title')
  }
  function applyPrefs() {
    applyTheme(); applyBgm(); applyUiLang()
    FI.Sfx?.setEnabled(pref().sfx !== false)
  }
  /** One door for every preference change: validate, apply, save, repaint the
      shell. Callers re-render their own view. */
  function setPref(key, value) {
    state.preferences = FI.sanitizePrefs({ ...state.preferences, [key]: value })
    applyPrefs()
    persist()
    SHELL?.sync()
  }
  window.matchMedia?.('(prefers-color-scheme: dark)')
    ?.addEventListener?.('change', () => { if (pref().theme === 'system') applyTheme() })

  /** zh / en lines, filtered by the "Chinese only / English only / both" setting. */
  function meaningLines(zh, en) {
    const lang = pref().meaningLang
    const out = []
    if (lang !== 'en') out.push(`<div class="zh">${esc(zh)}</div>`)
    if (lang !== 'zh') out.push(`<div class="en${lang === 'en' ? ' solo' : ''}">${esc(en)}</div>`)
    return out.join('')
  }
  function meaningInline(zh, en) {
    return esc(FI.formatMeaning(zh, en, pref().meaningLang))
  }
  function exampleSentence(ex) {
    const text = String(ex?.fi ?? '')
    const token = String(ex?.token ?? '')
    const i = token ? text.toLocaleLowerCase('fi').indexOf(token.toLocaleLowerCase('fi')) : -1
    if (i < 0) return esc(text)
    return `${esc(text.slice(0, i))}<b class="ex-word">${esc(text.slice(i, i + token.length))}</b>${esc(text.slice(i + token.length))}`
  }
  function exampleBlock(ex) {
    if (!ex?.fi) return ''
    // The example is never chained after the word: it stays opt-in behind the
    // speaker button. Provenance notes live in the ⓘ panel, not on the card.
    return `<div class="example">
      <div class="example-head"><b>${th('mem.example')}</b></div>
      <div class="example-fi fi">${exampleSentence(ex)} <button class="btn sm ex-speak" data-act="speak" data-text="${esc(ex.fi)}" data-audio="${esc(ex.audio?.path ?? '')}" title="${th('audio.pronounceTitle')}">${th('audio.pronounce')}</button></div>
      <div class="example-meaning">${meaningLines(ex.zh, ex.en)}</div>
    </div>`
  }
  /** Compact meaning block used on the listen-mode option cards. */
  function meaningOption(zh, en) {
    const lang = pref().meaningLang
    const out = []
    if (lang !== 'en') out.push(`<span class="om zh">${esc(zh)}</span>`)
    if (lang !== 'zh') out.push(`<span class="om en${lang === 'en' ? ' solo' : ''}">${esc(en)}</span>`)
    return `<span class="optcard-meaning">${out.join('')}</span>`
  }

  function persist() {
    // The start level is a preference and is only ever changed from the Me tab
    // or the intro; browsing another level in the list must not touch it.
    // While learning, keep the paused session untouched so Today's Continue
    // button survives level switches, imports and exports.
    if (ui.view === 'learn') state.session = session && session.phase !== 'complete' ? session : null
    FI.Store.save(state)
  }
  function toast(msg) {
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastEl._t)
    toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2200)
  }
  function later(fn, ms) {
    clearTimeout(ui.timer)
    const token = ++ui.token
    ui.timer = setTimeout(() => { if (token === ui.token) fn() }, ms)
  }
  /* The hint peek owns its own timer: the shared ui.timer is cancelled by any
     other delayed action, which would otherwise leave the answer on screen. */
  let peek = null
  let peekTimer = null
  function clearPeek() {
    if (peekTimer) { clearTimeout(peekTimer); peekTimer = null }
    peek = null
  }
  function stopTimers() { clearTimeout(ui.timer); ui.token++; clearPeek(); libStop(); stopSpeech() }

  /* ── image rendering ──────────────────────────────────────── */
  function imageAlt(image) {
    return uiLang() === 'en' ? (image?.altEn ?? image?.altZh) : (image?.altZh ?? image?.altEn)
  }
  /* Illustrations are full-colour WebP paintings from Word Atlas. They are
     shown as-is in both light and dark themes (the art carries its own
     background), so no theme-dependent src rewrite is needed. Any other
     format kept for reference is also displayed unchanged. */
  function picture(image, seed, cls, alt, lazy) {
    const label = esc(alt ?? imageAlt(image) ?? t('mem.imageFallback'))
    if (image?.path) {
      // `lazy` is for long grids (the codex): without it every illustration in
      // the list is fetched up front, including the ones far below the fold.
      const defer = lazy ? ' loading="lazy" decoding="async"' : ''
      return `<img class="${cls}" src="${esc(image.path)}" alt="${label}" data-motif="${esc(image.motif ?? 'idea')}" data-seed="${esc(seed)}"${defer}>`
    }
    return `<div class="${cls}" role="img" aria-label="${label}">${FI.motifSVG(image?.motif ?? 'idea', seed)}</div>`
  }

  /* ── audio ──────────────────────────────────────────────────
     Pre-recorded clips win. An item may declare audio.path in the content
     pack (produced from the CSV columns). Clips go through HTMLAudioElement:
     slow = playbackRate 0.5 with preservesPitch on, which is both genuinely
     slower and pitch-correct — unlike SpeechSynthesisUtterance.rate, which
     many engines clamp. Only items without a clip fall back to browser TTS;
     most devices have no fi-FI voice, so that fallback is called out in the
     Settings dialog and in the listen/dictation prompts.                    */
  let clipEl = null
  let playToken = 0
  // A queued clip that has not started yet (word → example chains). Kept apart
  // from ui.timer so an audio chain can never cancel a flow transition, and a
  // flow transition always cancels a stale chain.
  let speechTimer = null
  function stopSpeech() { clearTimeout(speechTimer); speechTimer = null }
  function stopClip() {
    if (!clipEl) return
    try { clipEl.pause(); clipEl.currentTime = 0 } catch { /* not loaded yet */ }
  }
  function finnishVoice() {
    return (window.speechSynthesis?.getVoices?.() ?? []).some((v) => /^fi/i.test(v.lang))
  }
  /** Explicit warning instead of silently reading Finnish with a wrong voice. */
  function voiceHint(hasClip) {
    if (hasClip || finnishVoice() || !window.speechSynthesis) return ''
    return `<p class="hintline">${th('audio.voiceWarning')}</p>`
  }
  function ttsSpeak(text, slow) {
    if (!window.speechSynthesis) { toast(t('toast.audioUnsupported')); return }
    try {
      window.speechSynthesis.cancel()
      const raw = String(text)
      // Syllable commas force a real pause on engines that clamp `rate`.
      const spoken = slow && !/\s/.test(raw.trim()) ? FI.syllabify(raw).join(', ') : raw
      const u = new SpeechSynthesisUtterance(spoken)
      u.lang = 'fi-FI'
      u.rate = slow ? FI.SPEECH_RATE.slow : FI.SPEECH_RATE.normal
      u.pitch = slow ? 0.95 : 1
      const voice = (window.speechSynthesis.getVoices?.() ?? []).find((v) => /^fi/i.test(v.lang))
      if (voice) u.voice = voice
      window.speechSynthesis.speak(u)
    } catch { /* speech synthesis is best-effort */ }
  }
  function speak(text, speed, audioPath) {
    stopSpeech()
    play(text, speed, audioPath)
  }
  /** One clip, no queue handling. `speak` and `speakSequence` both go through
      here so the clip-first / TTS-fallback logic exists exactly once. */
  function play(text, speed, audioPath) {
    const slow = speed === 'slow'
    const token = ++playToken
    stopClip()
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel() } catch { /* noop */ } }
    const fallback = () => { if (token === playToken) ttsSpeak(text, slow) }
    // Browser regression stubs window.Audio, so this path is exercised there
    // without touching the network or a real sound device.
    if (!audioPath) return fallback()
    try {
      if (!clipEl) { clipEl = new Audio(); clipEl.preload = 'auto' }
      clipEl.src = audioPath
      clipEl.playbackRate = slow ? FI.SPEECH_RATE.slow : FI.SPEECH_RATE.normal
      clipEl.preservesPitch = true
      clipEl.onerror = fallback
      const playing = clipEl.play()
      if (playing && typeof playing.catch === 'function') playing.catch(fallback)
    } catch { fallback() }
  }
  /** Play clips back to back. Each step is `{ text, speed, path, sec }`, where
      `sec` is the declared clip length used to schedule the next one.
      Scheduling by declared duration instead of an `ended` listener keeps this
      deterministic: the regression suites stub Audio with a play() that never
      fires `ended`, and a real clip that stalls must not wedge the screen. */
  function speakSequence(steps) {
    stopSpeech()
    let at = 0
    steps.forEach((s, i) => {
      const fire = () => play(s.text, s.speed ?? 'normal', s.path ?? null)
      if (i === 0 || FAST) fire()
      else speechTimer = setTimeout(fire, at)
      const rate = (s.speed ?? 'normal') === 'slow' ? FI.SPEECH_RATE.slow : FI.SPEECH_RATE.normal
      // Unknown length (no clip, browser TTS) still gets a usable slot.
      at += Math.round(((s.sec || 1.2) / rate) * 1000) + 260
    })
  }
  /** How long a screen must stay up for an auto-played clip to finish. */
  function holdFor(sec, speed = 'normal') {
    if (FAST) return 0
    const rate = speed === 'slow' ? FI.SPEECH_RATE.slow : FI.SPEECH_RATE.normal
    return Math.round(((sec || 0) / rate) * 1000) + 320
  }
  /** Auto-read once per newly shown card/question.
      Memorise: only the lemma plays — many example sentences are still
      template-generated, so they stay opt-in behind their own speaker button
      instead of being chained after the word. Listen: each question plays once.
      Dictation has its own entry hook below so it can never be skipped by a
      phase-list change. Re-renders of the same card do not repeat the sound. */
  function autoSpeak() {
    if (!autoplayOn() || !session || ui.transition) return
    const p = session.phase
    if (!['memorize', 'listen'].includes(p)) return
    const r = session.round
    if (!r || r.feedback) return
    let steps, key
    if (p === 'memorize') {
      const item = source(session.kind).get(r.scopeIds[r.index])
      if (!item) return
      steps = [{
        text: session.kind === 'word' ? item.lemma : item.fiText,
        path: FI.itemAudio(item),
        sec: FI.itemAudioSec(item),
      }]
      key = `memorize:${session.groupId}:${session.attempt}:${r.index}`
    } else {
      const q = r.questions?.[r.index]
      if (!q?.audioText) return
      steps = [{ text: q.audioText, path: q.audioFile, sec: q.audioSec }]
      key = `listen:${r.mode}:${r.attempt}:${r.index}`
    }
    if (session._spoken === key) return
    session._spoken = key
    speakSequence(steps)
  }
  /** The dictation prompt is read as soon as the round appears, exactly like
      listen. This is a dedicated hook called from renderLearn so a shared
      phase list can never silently drop it. Entry playback is always normal
      speed; the slow button stays opt-in. */
  function autoPlayDictation() {
    if (!autoplayOn() || !session || ui.transition || session.phase !== 'dictation') return
    const r = session.round
    if (!r || r.feedback) return
    const q = r.questions?.[r.index]
    if (!q?.audioText) return
    const key = `dictation:${r.mode}:${r.attempt}:${r.index}`
    if (session._spoken === key) return
    session._spoken = key
    speak(q.audioText, 'normal', q.audioFile)
  }

  /* ── session lifecycle ────────────────────────────────────── */
  function initSlots(q) {
    return q.letters.map((ch, i) => (q.reveal[i] ? ch : ''))
  }
  // Paused sessions saved before the clickable keyboard was added have no
  // `keyboard` array (or still carry the old 14-key board); rebuild it
  // deterministically instead of showing š/ž.
  function letterPool(q, mode, r) {
    const placed = q.letters.map((ch, i) => q.reveal[i] ||
      r?.hintRevealed?.includes(i) ||
      String(r?.slots?.[i] ?? '').toLowerCase() === ch)
    return FI.refillLetterPool(q.keyboard, q.letters, placed,
      FI.hash(`${session?.groupId ?? ''}:${q.itemId}:${mode}`))
  }
  /** Everything a learner perceives as "the same round": item order, option
      order, and the two match rows. Used to prove a retry really is new. */
  function roundSignature(r) {
    if (!r) return ''
    const options = (r.questions ?? []).map((q) => (q.options ?? []).map((o) => o.id).join('>'))
    const pairs = r.pairs
      ? [r.pairs.left.map((x) => x.id).join('>'), r.pairs.right.map((x) => x.id).join('>')]
      : []
    return JSON.stringify([r.scopeIds, options, pairs])
  }

  function buildRound(mode, scope, seed, previousOrder) {
    const g = currentGroup()
    // Every round gets its own item order. `previousOrder` stops two rounds
    // in a row from presenting the same five words in the same sequence; for
    // the first round it is the canonical order from the content pack.
    const order = fixedItems()
      ? scope.slice()
      : FI.shuffleItems(scope, seed + 991, previousOrder)
    const r = {
      mode,
      scopeIds: order.slice(),
      attempt: session.attempt,
      index: 0,
      questions: [],
      answers: [],
      feedback: null,
      hintsUsed: 0,
      hintRevealed: [],
      slots: [],
      lastInput: '',
      speed: 'normal',
      selected: null,
      flash: null,
      matched: [],
      mismatches: [],
      pairs: null,
    }
    // All select-style rounds use exactly four options.
    if (mode === 'choice') {
      r.questions = FI.buildChoiceQuestions(g, pack, { scopeIds: order, seed, optionCount: 4 })
    } else if (mode === 'listen' || mode === 'findImage') {
      r.questions = FI.buildSelectQuestions(g, pack, {
        scopeIds: order,
        seed,
        optionCount: 4,
        textOnly: mode === 'findImage',
        hideLabel: mode === 'listen',
        meaningLang: pref().meaningLang,
      })
    } else if (mode === 'match') {
      r.pairs = FI.buildMatchPairs(g, pack, order, seed, pref().meaningLang)
    } else if (LETTER_MODES.includes(mode)) {
      r.questions = FI.buildLetterQuestions(g, pack, order, mode, pref().meaningLang)
      r.slots = initSlots(r.questions[0])
    }
    return r
  }

  function makeRound(mode, scope, isRetry) {
    const base = session.seed ?? FI.hash(session.groupId)
    const seedFor = (k) => base + session.attempt * 101 + session.pipelineIndex * 31 +
      FI.hash(mode) * 13 + (isRetry ? 7 : 0) + k * 7919
    const previousOrder = session.round?.scopeIds ?? session.itemIds
    // A retry must not hand back the round the learner just failed. The seed
    // already moves with the attempt, but a short scope (two items, four
    // options, two match rows) can land on the identical arrangement by
    // chance, so re-roll until the signature differs.
    const previous = isRetry ? roundSignature(session.round) : ''
    let r = buildRound(mode, scope, seedFor(0), previousOrder)
    for (let k = 1; k <= 8 && previous && roundSignature(r) === previous; k++) {
      r = buildRound(mode, scope, seedFor(k), previousOrder)
    }
    // A new round starts with the cursor on the first blank, not wherever the
    // previous round's focus happened to be.
    lastSlot = null
    return r
  }

  function beginSession(g, opts = {}, review = false) {
    stopTimers()
    ui.transition = false
    // A fresh seed per group shuffles only the five items; the stage order
    // stays fixed. The seed is persisted so pause/resume keeps the same item
    // sequence, and is never used to reorder the practice modes.
    const seed = fixedItems() ? 0 : newSeed()
    session = {
      groupId: g.id,
      level: g.level,
      kind: g.kind,
      itemIds: g.itemIds.slice(),
      seed,
      pipeline: FI.buildPipeline(g.kind, state.preferences.enabledModes),
      pipelineIndex: 0,
      phase: 'memorize',
      scopeIds: (opts.scopeIds ?? g.itemIds).slice(),
      attempt: opts.attempt ?? 1,
      retryCount: opts.retryCount ?? 0,
      review,
      reviewCorrect: review ? [] : undefined,
      round: null, // replaced below, once `session` is fully assigned
      results: {},
      lastResult: null,
      lastWrongIds: [],
      startedAt: new Date().toISOString(),
      _spoken: null,
      _flipSpoken: null,
    }
    session.round = makeRound('memorize', session.scopeIds, false)
    ui.view = 'learn'
    persist()
    render()
  }

  function startGroup(groupId, opts = {}) {
    const g = groupById.get(groupId)
    if (!g) { toast(t('toast.groupMissing')); return }
    beginSession(g, opts, false)
  }

  function startReview(ids) {
    const itemIds = ids.slice(0, FI.GROUP_SIZE)
    if (!itemIds.length) return
    const kind = source('word').has(itemIds[0]) ? 'word' : 'sentence'
    const levels = [...new Set(itemIds.map((id) => source(kind).get(id)?.cefr).filter(Boolean))]
    const g = {
      id: 'MISTAKE-REVIEW',
      title: t('mistake.review.group'),
      titleEn: 'Mistake review',
      kind,
      level: levels.length === 1 ? levels[0] : 'mixed',
      itemIds,
      size: itemIds.length,
    }
    beginSession(g, { scopeIds: itemIds }, true)
  }

  function enterMode(mode, scope, isRetry = false) {
    const idx = session.pipeline.indexOf(mode)
    session.pipelineIndex = idx >= 0 ? idx : Math.min(session.pipelineIndex + 1, session.pipeline.length - 1)
    session.phase = mode
    session.lastResult = null
    session.round = makeRound(mode, scope, isRetry)
    ui.transition = false
    stopTimers()
    persist()
    render()
  }

  function nextModeLabel() {
    return modeLabel(session.pipeline[session.pipelineIndex + 1] ?? 'complete')
  }

  function advance() {
    const nextIdx = session.pipelineIndex + 1
    if (nextIdx >= session.pipeline.length) { finishGroup(); return }
    session.pipelineIndex = nextIdx
    const next = session.pipeline[nextIdx]
    if (next === 'complete') finishGroup()
    else enterMode(next, session.itemIds)
  }

  function finishGroup() {
    stopTimers()
    session.choicePercent = session.results.choice?.percent ?? 0
    session.clozePercent = session.results.cloze?.percent ?? 0
    FI.Store.recordComplete(state, session)
    const groupDay = FI.Streak.markStudyDay(state)
    sfx('complete')
    const flowSteps = session.pipeline.filter((m) => m !== 'complete').length
    showCelebration('group', { group: session, isNewDay: groupDay.isNewDay, steps: flowSteps })
    if (session.review) {
      const cleared = FI.Store.resolveMistakes(state, session.reviewCorrect ?? [], 'review')
      session.resolvedCount = cleared.length
    }
    session.phase = 'complete'
    session.round = null
    session.lastResult = null
    persist()
    render()
  }

  function finishRound() {
    stopTimers()
    const r = session.round
    if (!r) return
    let total, correct, wrongIds, hintIds, percent
    let extraKey = '', extraCount = 0
    if (r.mode === 'match') {
      total = r.scopeIds.length
      correct = r.answers.length
      wrongIds = [...new Set(r.mismatches)]
      hintIds = []
      const attempts = correct + r.mismatches.length
      percent = attempts ? Math.round((correct / attempts) * 100) : 100
      extraKey = 'result.mismatch'
      extraCount = r.mismatches.length
    } else {
      total = r.answers.length
      correct = r.answers.filter((a) => a.correct).length
      wrongIds = [...new Set(r.answers.filter((a) => !a.correct).map((a) => a.itemId))]
      hintIds = [...new Set(r.answers.filter((a) => a.hintUsed).map((a) => a.itemId))]
      percent = total ? Math.round((correct / total) * 100) : 0
      if (r.mode === 'dictation') { extraKey = 'result.hinted'; extraCount = hintIds.length }
    }
    const retryIds = r.mode === 'dictation'
      ? [...new Set([...wrongIds, ...hintIds])]
      : wrongIds
    const result = {
      mode: r.mode,
      label: modeLabel(r.mode),
      total, correct, wrongIds, hintIds, retryIds, percent,
      extraKey, extraCount,
      perfect: retryIds.length === 0,
      fullRound: r.scopeIds.length === session.itemIds.length,
    }
    // A review entry is mastered only when every stage answered it correctly.
    // One wrong answer in any mode keeps it in the mistake book.
    if (session.review) {
      const mastered = new Set(session.reviewCorrect ?? [])
      for (const a of r.answers) {
        if (a.correct) mastered.add(a.itemId)
        else mastered.delete(a.itemId)
      }
      if (r.mode === 'match') for (const id of r.mismatches ?? []) mastered.delete(id)
      session.reviewCorrect = [...mastered]
    }
    FI.Store.recordRound(state, session, result)
    const studyDay = FI.Streak.markStudyDay(state)
    const roundSteps = session.pipeline.filter((m) => m !== 'complete').length
    showCelebration('round', {
      result,
      isNewDay: studyDay.isNewDay,
      step: Math.min(session.pipelineIndex + 1, Math.max(roundSteps, 1)),
      steps: Math.max(roundSteps, 1),
    })
    session.results[r.mode] = result
    session.lastResult = result
    session.lastWrongIds = retryIds
    session.phase = 'result'
    r.feedback = null
    persist()
    render()
  }

  /** A one-item retry corrects a single word and calls it a round. Pull one
      more item from the same group so the learner always has two to work on.
      Deterministic per attempt, so pause/resume is stable, but a different
      companion each time so the same filler does not keep reappearing. */
  function padRetryScope(ids) {
    if (ids.length >= 2) return ids.slice()
    const pool = session.itemIds.filter((id) => !ids.includes(id))
    if (!pool.length) return ids.slice()
    const at = FI.hash(`${session.groupId}:${session.attempt}:${session.pipelineIndex}`) % pool.length
    return [...ids, pool[at]]
  }

  function retryRound() {
    const wrong = session.lastResult?.retryIds ?? []
    if (!wrong.length) return
    const ids = padRetryScope(wrong)
    const mode = session.pipeline[session.pipelineIndex]
    session.attempt++
    session.retryCount++
    enterMode(mode, ids, true)
    toast(t('toast.retry', { n: ids.length, mode: modeLabel(mode) }))
  }

  /** Park the running practice session in the store. Nothing is lost: Today's
      task card (or the group's Continue button) picks it up again. */
  function pauseSession() {
    stopTimers()
    ui.transition = false
    if (session && session.phase !== 'complete') {
      state.session = session
      state.paused = true
    }
    // Persist while `session` is still live. persist() re-derives state.session
    // from it for as long as the view is "learn", so clearing it first would
    // wipe the very session the Continue button needs.
    persist()
    session = null
  }
  function goHome(msg) {
    pauseSession()
    gameSession = null
    ui.view = 'today'
    persist()
    render()
    if (msg) toast(msg)
  }

  /* ── answer handling ──────────────────────────────────────── */
  function nextQuestion() {
    const r = session.round
    if (!r) return
    clearPeek()
    // Only a question that is showing feedback may advance. Auto-playback now
    // holds the screen longer than the old fixed delay, so the "next" button
    // and the pending timer can both fire; without this guard the second call
    // would silently skip a question.
    if (!r.feedback) return
    if (r.index < r.questions.length - 1) {
      r.index++
      r.feedback = null
      r.hintsUsed = 0
      r.hintRevealed = []
      r.lastInput = ''
      if (LETTER_MODES.includes(r.mode)) r.slots = initSlots(r.questions[r.index])
      lastSlot = null
      persist()
      render()
    } else finishRound()
  }

  function pick(idx) {
    if (!session || !SELECT_MODES.includes(session.phase)) return
    const r = session.round
    if (r.feedback) return
    const q = r.questions[r.index]
    const opt = q.options[idx]
    if (!opt) return
    const correct = opt.id === q.itemId
    r.answers.push({ itemId: q.itemId, chosenId: opt.id, correct, hintUsed: false })
    r.feedback = { idx, correct, correctIdx: q.options.findIndex((o) => o.id === q.itemId) }
    sfx(correct ? 'correct' : 'wrong')
    let hold = DELAY.feedback
    if (session.phase === 'choice') {
      // Choice is answered from meaning + picture, so the word is silent until
      // the learner commits. Read it now, right or wrong — that is the moment
      // the sound belongs to what they just chose. User-triggered, so no
      // autoplay gate; a per-question key stops a re-render repeating it.
      const pickKey = `choice:${session.groupId}:${r.attempt}:${r.index}`
      if (session._flipSpoken !== pickKey) {
        session._flipSpoken = pickKey
        speak(q.label, 'normal', q.audioFile)
        hold = Math.max(hold, holdFor(q.audioSec))
      }
    } else if (correct && session.phase === 'findImage') {
      // Find-image reward: flip the correct card to its picture and read the
      // word once. This is user-triggered (a click), so no autoplay gate; a
      // per-question key prevents a second sound on re-render / resume.
      const flipKey = `findImage:${session.groupId}:${r.attempt}:${r.index}`
      if (session._flipSpoken !== flipKey) {
        session._flipSpoken = flipKey
        speak(q.audioText, 'normal', q.audioFile)
      }
      hold = DELAY.flipReward
    }
    persist()
    render()
    later(nextQuestion, hold)
  }

  function assemble(q, r) {
    return q.letters.map((ch, i) => (q.reveal[i] || r.hintRevealed.includes(i) ? ch : (r.slots[i] ?? ''))).join('')
  }

  function submitAnswer() {
    if (!session || !LETTER_MODES.includes(session.phase)) return
    const r = session.round
    if (r.feedback) return
    clearPeek()
    const q = r.questions[r.index]
    const outstanding = q.letters.some((_, i) => !q.reveal[i] && !r.hintRevealed.includes(i) && !r.slots[i])
    if (outstanding) { toast(t('toast.slotsIncomplete')); return }
    const val = assemble(q, r)
    const correct = r.mode === 'dictation'
      ? FI.strictAnswer(val) === FI.strictAnswer(q.answer)
      : FI.normalizeAnswer(val) === FI.normalizeAnswer(q.answer)
    r.lastInput = val
    r.answers.push({ itemId: q.itemId, correct, hintUsed: r.hintsUsed > 0 })
    r.feedback = { correct, answer: q.answer, val }
    sfx(correct ? 'correct' : 'wrong')
    persist()
    render()
    let hold = DELAY.feedback
    if (r.mode === 'cloze') {
      // A cloze is filled in from meaning and picture, so the sound is the half
      // the learner never got. Read it before the screen moves on, whether the
      // answer was right or wrong.
      speak(q.audioText, 'normal', q.audioFile)
      hold = Math.max(hold, holdFor(q.audioSec))
    }
    later(nextQuestion, hold)
  }

  /** One tap shows the whole word for three seconds. The slots are never
      filled by a hint, so the learner still spells the answer themselves and
      the round can never end up with no blank and no way to submit. */
  function useHint() {
    const r = session?.round
    if (!r || r.feedback || peek) return
    const q = r.questions[r.index]
    if (!q) return
    r.hintsUsed++
    peek = { itemId: q.itemId, answer: q.answer }
    clearTimeout(peekTimer)
    peekTimer = setTimeout(() => { peek = null; peekTimer = null; render() }, DELAY.peek)
    persist()
    render()
  }

  function matchPick(side, id) {
    if (!session || session.phase !== 'match') return
    const r = session.round
    if (r.feedback || r.matched.includes(id) || r.flash) return
    if (side === 'left') {
      // Tapping the Finnish tile reads it, so a pair can be made by ear as
      // well as by spelling. Fires on every tap, including the one that
      // completes the pair.
      const tile = r.pairs.left.find((x) => x.id === id)
      if (tile) speak(tile.label, 'normal', tile.audioFile)
    }
    if (!r.selected) { r.selected = { side, id }; persist(); render(); return }
    if (r.selected.side === side) { r.selected = { side, id }; persist(); render(); return }
    const first = r.selected
    const leftId = first.side === 'left' ? first.id : id
    const rightId = first.side === 'right' ? first.id : id
    r.selected = null
    sfx(leftId === rightId ? 'correct' : 'wrong')
    if (leftId === rightId) {
      r.matched.push(leftId)
      r.answers.push({ itemId: leftId, correct: true, hintUsed: false })
      persist()
      render()
      if (r.matched.length === r.scopeIds.length) later(finishRound, DELAY.matchClear)
    } else {
      r.flash = { side, id, firstSide: first.side, firstId: first.id }
      r.mismatches.push(leftId, rightId)
      persist()
      render()
      later(() => { r.flash = null; persist(); render() }, DELAY.matchWrong)
    }
  }

  function slotOpen(q, r, i) {
    // Number.isInteger matters: null >= 0 is true in JS, so a null cursor
    // would otherwise be treated as slot 0 and write to slots["null"].
    return Number.isInteger(i) && i >= 0 && i < q.letters.length && !q.reveal[i] &&
      !r.hintRevealed.includes(i) && !r.slots[i]
  }
  function nextOpenSlot(q, r, after) {
    const from = Number.isInteger(after) && after >= 0 ? after : -1
    for (let i = from + 1; i < q.letters.length; i++) if (slotOpen(q, r, i)) return i
    for (let i = 0; i <= from && i < q.letters.length; i++) if (slotOpen(q, r, i)) return i
    return -1
  }
  /** The cursor is purely visual: no slot is ever focused programmatically,
      so a phone never brings up the IME over the letter board. */
  function focusNextEmpty(from) {
    const q = session?.round?.questions?.[session.round.index]
    const r = session?.round
    if (!q || !r) return
    const i = nextOpenSlot(q, r, from)
    if (i >= 0) lastSlot = i
  }
  function blanksRemaining(q, r) {
    return q.letters.some((_, i) => slotOpen(q, r, i))
  }
  /** Once the final blank is filled, grade the answer without waiting for a
      button press. The explicit submit button stays as a fallback for users
      who fill the blanks via hints or want to review before grading. */
  function maybeAutoSubmit(q, r) {
    if (!q || !r || r.feedback || blanksRemaining(q, r)) return false
    submitAnswer()
    return true
  }
  function insertLetter(ch) {
    const r = session?.round
    if (!r || r.feedback || !LETTER_MODES.includes(r.mode)) return
    const q = r.questions[r.index]
    let i = lastSlot
    if (!slotOpen(q, r, i)) i = nextOpenSlot(q, r, -1)
    if (i < 0) return
    r.slots[i] = ch
    lastSlot = i
    persist()
    if (maybeAutoSubmit(q, r)) return
    render()
  }
  /** Desktop-only conveniences: Backspace clears, arrows move the visual
      cursor. Mobile users keep the 12-letter board as the only input path. */
  function deleteLetter() {
    const r = session?.round
    if (!r || r.feedback || !LETTER_MODES.includes(r.mode)) return
    const q = r.questions[r.index]
    let i = Number.isInteger(lastSlot) ? lastSlot : -1
    if (!slotOpen(q, r, i) && !(i >= 0 && i < q.letters.length && r.slots[i])) {
      i = -1
      for (let j = q.letters.length - 1; j >= 0; j--) {
        if (!q.reveal[j] && !r.hintRevealed.includes(j) && r.slots[j]) { i = j; break }
      }
    }
    if (i < 0) return
    delete r.slots[i]
    lastSlot = i
    persist(); render()
  }
  function moveCursor(delta) {
    const r = session?.round
    if (!r || r.feedback || !LETTER_MODES.includes(r.mode)) return
    const q = r.questions[r.index]
    const len = q.letters.length
    let i = Number.isInteger(lastSlot) ? lastSlot : -1
    for (let step = 0; step < len; step++) {
      i = (i + delta + len) % len
      if (!q.reveal[i] && !r.hintRevealed.includes(i)) break
    }
    lastSlot = i
    render()
  }

  function memNext() {
    if (!session || session.phase !== 'memorize' || ui.transition) return
    const r = session.round
    const scope = r.scopeIds
    if (r.index < scope.length - 1) {
      r.index++
      persist()
      render()
    } else {
      ui.transition = true
      render()
      toast(t('toast.memDone', { mode: nextModeLabel() }))
      later(advance, DELAY.transition)
    }
  }

  /* ── review games ──────────────────────────────────────────
     A separate five-round layer. It reads the same pack, preferences and
     mistake book, but writes no group progress and cannot change the order
     of the practice pipeline.                                            */
  const gameTotal = (s) => s.game === 'memory' ? 5
    : s.game === 'flashcard' ? s.data.cards.length
      : s.data.questions.length
  const gameKeyFor = (s) => FI.gameKey(s.game, s.variant)
  const gameRecord = (game, variant) => state.games[FI.gameKey(game, variant)] ?? { best: 0, plays: 0 }

  function startGame(game, variant) {
    stopTimers()
    ui.transition = false
    const seed = fixedItems() ? 0 : newSeed()
    gameSession = {
      game,
      variant: variant ?? null,
      seed,
      level: ui.level,
      data: FI.buildGame(game, {
        level: ui.level, seed, variant, pack,
        mistakeIds: Object.keys(state.mistakes),
      }),
      index: 0,
      answers: [],
      feedback: null,
      flipped: false,
      flips: [],
      matched: [],
      flipLock: false,
      moves: 0,
      missIds: [],
      chunks: [],
      startedAt: Date.now(),
      result: null,
      _spoken: null,
    }
    ui.view = 'gameplay'
    render()
    autoPlayGame()
  }

  function exitGame(msg) {
    gameSession = null
    ui.view = 'games'
    render()
    if (msg) toast(msg)
  }

  function autoPlayGame() {
    const s = gameSession
    if (!autoplayOn() || !s || !['soundPic', 'flashcard'].includes(s.game) || ui.transition) return
    const q = s.game === 'flashcard' ? s.data.cards[s.index] : s.data.questions[s.index]
    if (!q?.audioText) return
    const key = `${s.game}:${s.seed}:${s.index}`
    if (s._spoken === key) return
    s._spoken = key
    speak(q.audioText, 'normal', q.audioFile)
  }

  function gameNext() {
    const s = gameSession
    if (!s) return
    if (s.index < gameTotal(s) - 1) {
      s.index++
      s.feedback = null
      s.chunks = []
      render()
      autoPlayGame()
    } else finishGame()
  }

  function finishGame() {
    const s = gameSession
    if (!s) return
    stopTimers()
    const total = gameTotal(s)
    const correct = s.answers.filter((a) => a.correct).length
    const percent = total ? Math.round((correct / total) * 100) : 0
    const wrongIds = [...new Set([
      ...s.answers.filter((a) => !a.correct).map((a) => a.itemId),
      ...s.missIds,
    ])]
    const prevBest = gameRecord(s.game, s.variant).best ?? 0
    const reviewed = s.answers.length
    const best = FI.Store.recordGame(state, s.game, s.variant, {
      total, correct, percent, wrongIds, reviewed,
    })
    s.result = {
      total, correct, percent, wrongIds, best: best.best,
      newBest: percent > prevBest, moves: s.moves, reviewed,
    }
    persist()
    sfx('complete')
    render()
  }

  function gamePick(idx) {
    const s = gameSession
    if (!s || s.feedback || !['soundPic', 'paradigm'].includes(s.game)) return
    const q = s.data.questions[s.index]
    const opt = q.options[idx]
    if (!opt) return
    const correct = s.game === 'soundPic' ? opt.id === q.itemId : opt.correct === true
    const correctIdx = q.options.findIndex((o) => s.game === 'soundPic' ? o.id === q.itemId : o.correct === true)
    s.answers.push({ itemId: q.itemId, correct })
    s.feedback = { idx, correct, correctIdx }
    sfx(correct ? 'correct' : 'wrong')
    if (s.game === 'soundPic') speak(q.audioText, 'normal', q.audioFile)
    render()
    later(gameNext, DELAY.feedback)
  }

  function memoryFlip(i) {
    const s = gameSession
    if (!s || s.game !== 'memory' || s.feedback || s.flipLock) return
    const card = s.data.cards[i]
    if (!card || s.flips.includes(i) || s.matched.includes(card.id)) return
    s.flips.push(i)
    if (s.flips.length < 2) { render(); return }
    s.moves++
    const [a, b] = s.flips
    const ca = s.data.cards[a], cb = s.data.cards[b]
    sfx(ca.id === cb.id && ca.side !== cb.side ? 'correct' : 'wrong')
    if (ca.id === cb.id && ca.side !== cb.side) {
      s.matched.push(ca.id)
      s.answers.push({ itemId: ca.id, correct: true })
      s.flips = []
      render()
      toast(t('game.toast.match'))
      if (s.matched.length === 5) later(finishGame, DELAY.matchClear)
    } else {
      s.feedback = { miss: [a, b] }
      s.flipLock = true
      s.missIds.push(ca.id, cb.id)
      render()
      later(() => {
        s.flips = []
        s.feedback = null
        s.flipLock = false
        render()
      }, DELAY.matchWrong)
    }
  }

  /* Flashcards are self-rated: flipping reveals the answer, and only the
     learner decides whether the item goes back into the mistake book. */
  function flashFlip() {
    const s = gameSession
    if (!s || s.game !== 'flashcard' || s.result || s.flipped) return
    s.flipped = true
    render()
  }
  function flashRate(known) {
    const s = gameSession
    if (!s || s.game !== 'flashcard' || !s.flipped || s.result) return
    const card = s.data.cards[s.index]
    if (!card) return
    s.answers.push({ itemId: card.itemId, correct: known === true })
    s.flipped = false
    gameNext()
  }

  function puzzlePick(at) {
    const s = gameSession
    if (!s || s.game !== 'sentencePuzzle' || s.feedback || s.chunks.includes(at)) return
    s.chunks.push(at)
    render()
  }
  function puzzleUndo() {
    const s = gameSession
    if (!s || s.game !== 'sentencePuzzle' || s.feedback) return
    s.chunks.pop()
    render()
  }
  function puzzleCheck() {
    const s = gameSession
    if (!s || s.game !== 'sentencePuzzle' || s.feedback) return
    const q = s.data.questions[s.index]
    if (s.chunks.length !== q.chunks.length) { toast(t('game.toast.needAll')); return }
    const built = s.chunks.map((i) => q.chunks[i].text).join(' ')
    const fold = (x) => String(x).replace(/\s+/g, ' ').trim().toLocaleLowerCase('fi')
    const correct = fold(built) === fold(q.text)
    s.answers.push({ itemId: q.itemId, correct })
    s.feedback = { correct, built, answer: q.text }
    sfx(correct ? 'correct' : 'wrong')
    render()
    later(gameNext, DELAY.feedback)
  }

  function renderGames() {
    const cards = FI.GAMES.map((game) => {
      const variants = FI.gameVariants(game)
      const best = variants.length
        ? Math.max(0, ...variants.map((v) => gameRecord(game, v).best ?? 0))
        : (gameRecord(game, null).best ?? 0)
      const plays = variants.length
        ? variants.reduce((n, v) => n + (gameRecord(game, v).plays ?? 0), 0)
        : (gameRecord(game, null).plays ?? 0)
      const buttons = variants.length
        ? variants.map((v) => `<button class="btn sm primary" data-act="start-game" data-game="${game}" data-variant="${v}">${th('game.start')} · ${esc(FI.gameVariantName(game, v, uiLang()))}</button>`).join('')
        : `<button class="btn sm primary" data-act="start-game" data-game="${game}">${th('game.start')}</button>`
      // Self-rated flashcards have no meaningful "best score": their progress
      // is the number of cards the learner has actually reviewed.
      const first = game === 'flashcard'
        ? variants.reduce((n, v) => n + (gameRecord(game, v).reviewed ?? 0), 0)
        : best
      const firstText = game === 'flashcard'
        ? (first ? th('game.flashcard.hub', { n: first }) : '')
        : (first ? th('game.hub.best', { n: first }) : '')
      const foot = [firstText, plays ? th('game.hub.played', { n: plays }) : ''].filter(Boolean).join(' · ')
      return `<div class="gcard game-card">
        <h4>${esc(FI.gameName(game, uiLang()))}</h4>
        <p>${esc(FI.gameDesc(game, uiLang()))}</p>
        <div class="gcard-foot"><small>${foot}</small></div>
        <div class="actions">${buttons}</div>
      </div>`
    }).join('')
    app.innerHTML = `<div class="wrap">
      <div class="page-head"><h2>${th('game.hub.title')}</h2><span class="tip">${th('game.hub.desc')}</span></div>
      <div class="group-grid">${cards}</div>
    </div>`
  }

  function gameFace(card, seed) {
    if (card.side === 'picture') return picture(card.image, seed, 'memory-pic', card.label)
    if (card.side === 'meaning') return `<div class="memory-meaning">${meaningLines(card.zh, card.en)}</div>`
    return `<b class="memory-word">${esc(card.label)}</b><small>${esc(card.sub ?? '')}</small>`
  }

  function renderMemory(s) {
    const cards = s.data.cards.map((c, i) => {
      const up = s.flips.includes(i) || s.matched.includes(c.id)
      const miss = s.feedback?.miss?.includes(i) ? ' miss' : ''
      return `<button class="mcard ${up ? 'up' : ''}${miss}" data-act="memory-flip" data-i="${i}" data-id="${esc(c.id)}" data-side="${c.side}" ${miss ? 'disabled' : ''}>
        ${up ? gameFace(c, `${s.seed}:${i}`) : '<span class="mback">?</span>'}
      </button>`
    }).join('')
    return `<div class="game-memory">
      <p class="tip">${th('game.memory.hint', { partner: th(`game.memory.partner.${s.variant}`) })}</p>
      <div class="memory-meta"><span class="pill">${th('game.round', { pos: Math.min(s.matched.length + 1, 5), total: 5 })}</span><span class="tip">${th('game.memory.moves', { n: s.moves })}</span></div>
      <div class="memory-grid">${cards}</div>
    </div>`
  }

  function renderSoundPic(s) {
    const q = s.data.questions[s.index]
    const fb = s.feedback
    const opts = q.options.map((o, i) => {
      const cls = fb ? (fb.correctIdx === i ? ' correct reveal' : fb.idx === i ? ' wrong' : '') : ''
      return `<button class="optcard${cls}" data-act="game-pick" data-i="${i}" data-id="${esc(o.id)}">
        <span class="num">${i + 1}</span>
        ${picture(o.image, `${s.seed}:${s.index}:${i}`, 'optcard-pic')}
        ${meaningOption(o.zh, o.en)}
        ${fb && fb.correctIdx === i ? `<b class="optcard-label">${esc(q.options[fb.correctIdx].id)}</b>` : ''}
      </button>`
    }).join('')
    return `<div class="game-quiz">
      <div class="listen-hero"><p class="tip">${th('game.sound.hint')}</p>
        <div class="audio-row"><button class="btn primary" data-act="speak" data-text="${esc(q.audioText)}" data-audio="${esc(q.audioFile ?? '')}" title="${th('audio.pronounceTitle')}">🔊 ${th('game.sound.replay')}</button></div>
        ${voiceHint(q.audioFile)}
      </div>
      <div class="optcards with-meaning">${opts}</div>
    </div>`
  }

  function renderParadigm(s) {
    const q = s.data.questions[s.index]
    const fb = s.feedback
    const opts = q.options.map((o, i) => {
      const cls = fb ? (fb.correctIdx === i ? ' correct' : fb.idx === i ? ' wrong' : '') : ''
      return `<button class="opt${cls}" data-act="game-pick" data-i="${i}" data-correct="${o.correct ? '1' : '0'}"><span class="num">${i + 1}</span>${esc(o.text)}</button>`
    }).join('')
    return `<div class="game-quiz">
      <div class="quiz-prompt"><h4 class="fi">${esc(q.label)}</h4>
        <div class="gloss-box">${meaningLines(q.meaning.zh, q.meaning.en)}</div>
        <p class="pill amber">${esc(uiLang() === 'en' ? q.prompt.en : q.prompt.zh)}</p>
        <p class="tip">${th('game.paradigm.hint')}</p>
      </div>
      <div class="opts">${opts}</div>
    </div>`
  }

  function renderPuzzle(s) {
    const q = s.data.questions[s.index]
    const fb = s.feedback
    const built = s.chunks.map((i) => q.chunks[i].text).join(' ')
    const left = q.chunks.map((c, i) => {
      const used = s.chunks.includes(i)
      return `<button class="opt puzzle-chip${used ? ' used' : ''}" data-act="puzzle-pick" data-i="${i}" data-at="${c.at}" ${used || fb ? 'disabled' : ''}>${esc(c.text)}</button>`
    }).join('')
    return `<div class="game-quiz puzzle">
      <div class="quiz-prompt"><div class="gloss-box">${meaningLines(q.zh, q.en)}</div><p class="tip">${th('game.puzzle.hint')}</p></div>
      <div class="puzzle-built"><span class="tip">${th('game.puzzle.built')}</span><div class="fi">${esc(built || '—')}</div></div>
      ${fb ? `<div class="feedback ${fb.correct ? 'ok' : 'no'}">${th(fb.correct ? 'game.toast.correct' : 'game.toast.wrong')} · ${th('game.answer.label')}：<b class="fi">${esc(fb.answer)}</b></div>` : ''}
      <div class="opts puzzle-bank">${left}</div>
      <div class="actions"><button class="btn" data-act="puzzle-undo" ${!s.chunks.length || fb ? 'disabled' : ''}>${th('game.puzzle.undo')}</button>
        <button class="btn primary" data-act="puzzle-check" ${fb ? 'disabled' : ''}>${th('game.puzzle.check')}</button></div>
    </div>`
  }

  function renderFlashcard(s) {
    const card = s.data.cards[s.index]
    const knownMistake = new Set(Object.keys(state.mistakes)).has(card.itemId)
    const front = card.kind === 'word'
      ? `<div class="flash-pic-wrap">${picture(card.image, card.seed, 'flash-pic', card.label)}</div>
         <b class="flash-word">${esc(card.label)}</b><small>${esc(card.ipa)}</small>`
      : `<span class="tip">${th('game.flashcard.answer')}</span><div class="flash-prompt">${meaningLines(card.meaning.zh, card.meaning.en)}</div>`
    const back = card.kind === 'word'
      ? `<b class="flash-word">${esc(card.label)}</b><div class="flash-meaning">${meaningLines(card.meaning.zh, card.meaning.en)}</div>${exampleBlock(card.example)}`
      : `<div class="flash-sentence fi">${esc(card.label)}</div><div class="flash-meaning">${meaningLines(card.meaning.zh, card.meaning.en)}</div>`
    return `<div class="game-flash">
      <p class="tip">${th('game.flashcard.hint')}</p>
      <div class="flash-meta"><span class="pill">${th('game.round', { pos: s.index + 1, total: gameTotal(s) })}</span>
        ${knownMistake ? `<span class="tip">${th('game.flashcard.mistakeFirst')}</span>` : ''}</div>
      <div class="flash-card${s.flipped ? ' revealed' : ''}" data-item-id="${esc(card.itemId)}">
        <div class="flash-face front${s.flipped ? '' : ' active'}" aria-hidden="${s.flipped ? 'true' : 'false'}">
          ${front}
          <div class="flash-actions"><button class="btn primary" data-act="flash-flip">${th('game.flashcard.flip')}</button>
            <button class="btn sm ghost" data-act="speak" data-text="${esc(card.audioText)}" data-audio="${esc(card.audioFile ?? '')}">${th('game.sound.replay')}</button></div>
        </div>
        <div class="flash-face back${s.flipped ? ' active' : ''}" aria-hidden="${s.flipped ? 'false' : 'true'}">
          <span class="tip">${th('game.flashcard.answer')}</span>${back}
          <div class="actions"><button class="btn" data-act="flash-rate" data-known="0">${th('game.flashcard.again')}</button>
            <button class="btn primary" data-act="flash-rate" data-known="1">${th('game.flashcard.known')}</button></div>
        </div>
      </div>
      <p class="tip">${th('game.flashcard.keyboard')}</p>
    </div>`
  }

  function gameWrongList(ids) {
    return ids.map((id) => {
      const kind = maps.words.has(id) ? 'word' : 'sentence'
      const item = source(kind).get(id)
      if (!item) return ''
      const m = FI.itemMeaning(item, kind)
      return `<div class="wrong-item"><b>${esc(FI.itemLabel(item, kind))}</b><span>${meaningInline(m.zh, m.en)}</span></div>`
    }).join('')
  }

  function renderGameResult(s) {
    const r = s.result
    const name = FI.gameName(s.game, uiLang())
    if (s.game === 'flashcard') {
      const known = r.correct
      const again = r.total - known
      return `<div class="stage">
        <div class="stage-head"><h3>${th('game.result.title', { name })}</h3><span class="spacer"></span><span class="pill ${again ? 'amber' : 'teal'}">${esc(FI.gameVariantName(s.game, s.variant, uiLang()))}</span></div>
        <div class="flash-result"><b>${th('game.flashcard.result', { known, again })}</b>
          <p class="tip">${th('game.flashcard.hint')}</p></div>
        ${r.wrongIds.length ? `<p class="tip">${th('game.result.wrong')}</p><div class="wrong-list">${gameWrongList(r.wrongIds)}</div>` : ''}
        <div class="actions"><button class="btn primary" data-act="game-retry">${th('game.retry')}</button>
          <button class="btn" data-act="game-result-back">${th('game.result.back')}</button></div>
      </div>`
    }
    return `<div class="stage">
      <div class="stage-head"><h3>${th('game.result.title', { name })}</h3><span class="spacer"></span><span class="pill ${r.percent === 100 ? 'teal' : 'amber'}">${r.newBest ? th('game.result.newBest') : th('game.result.best', { n: r.best })}</span></div>
      <div class="score"><div class="score-ring" style="--pct:${r.percent}%"><i>${r.percent}%</i></div>
        <div class="score-txt"><h4>${th('game.result.score', { correct: r.correct, total: r.total, percent: r.percent })}</h4>
        <p>${s.game === 'memory' ? th('game.memory.moves', { n: r.moves }) : ''}</p></div></div>
      ${r.wrongIds.length ? `<p class="tip">${th('game.result.wrong')}</p><div class="wrong-list">${gameWrongList(r.wrongIds)}</div>` : ''}
      <div class="actions"><button class="btn primary" data-act="game-retry">${th('game.retry')}</button>
        <button class="btn" data-act="game-result-back">${th('game.result.back')}</button></div>
    </div>`
  }

  function renderGameplay() {
    const s = gameSession
    if (!s) { ui.view = 'games'; renderGames(); return }
    let stage
    if (s.result) stage = renderGameResult(s)
    else {
      const name = FI.gameName(s.game, uiLang())
      const variant = s.variant ? ` · ${FI.gameVariantName(s.game, s.variant, uiLang())}` : ''
      let body
      if (s.game === 'memory') body = renderMemory(s)
      else if (s.game === 'soundPic') body = renderSoundPic(s)
      else if (s.game === 'paradigm') body = renderParadigm(s)
      else if (s.game === 'flashcard') body = renderFlashcard(s)
      else body = renderPuzzle(s)
      const round = s.game === 'memory' ? '' : th('game.round', { pos: s.index + 1, total: gameTotal(s) })
      stage = `<div class="stage game-stage"><div class="stage-head"><h3>${esc(name)}${esc(variant)}</h3><span class="spacer"></span>${round ? `<span class="pill">${round}</span>` : ''}</div>${body}</div>`
    }
    app.innerHTML = `${focusBar({ ...gameProgress(s), closeAct: 'focus-close', closeLabel: t('focus.close') })}<div class="focus-wrap"><div class="focus-col">${stage}</div></div>`
  }

  /* ── mistake book ───────────────────────────────────────────
     One shared book for practice rounds and games. Entries can be reviewed
     in groups of five through the exact same fixed pipeline; group progress
     is never written for these virtual sessions.                        */
  function mistakeEntries() {
    const out = []
    for (const [id, rec] of Object.entries(state.mistakes)) {
      const kind = maps.words.has(id) ? 'word' : maps.sentences.has(id) ? 'sentence' : null
      if (!kind) continue
      const item = source(kind).get(id)
      const meaning = FI.itemMeaning(item, kind)
      out.push({
        id, rec, kind, item,
        label: FI.itemLabel(item, kind),
        meaning,
        level: item.cefr ?? 'mixed',
        image: FI.itemImage(item, kind),
        audio: FI.itemAudio(item),
      })
    }
    out.sort((a, b) =>
      (Number(b.rec.count) || 0) - (Number(a.rec.count) || 0) ||
      String(b.rec.lastWrongAt ?? '').localeCompare(String(a.rec.lastWrongAt ?? '')))
    return out
  }

  /* ── codex (图鉴) ───────────────────────────────────────────
     A read-only browse layer over every word in the pack: picture, lemma,
     meaning, level and topic. It writes nothing to state, so it can never
     disturb group progress, the mistake book or the fixed pipeline.       */

  /** Fold the Finnish vowel letters so a search for "syoda" finds "syödä" and
      "a" finds "ä". Searches are otherwise plain case-insensitive substring. */
  function foldSearch(s) {
    return String(s ?? '')
      .toLocaleLowerCase('fi')
      .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/å/g, 'a')
      .replace(/é/g, 'e').replace(/ü/g, 'u')
      .trim()
  }

  /** Every word matching the current search / level / topic filter, in a
      stable order: the pack order, which is already level-then-source. */
  function codexWords() {
    const c = ui.codex
    const needle = foldSearch(c.q)
    return pack.words.filter((w) => {
      if (c.level !== 'all' && w.cefr !== c.level) return false
      if (c.topic !== 'all' && w.topicId !== c.topic) return false
      if (!needle) return true
      const m = FI.itemMeaning(w, 'word')
      return foldSearch(w.lemma).includes(needle) ||
        foldSearch(m.zh).includes(needle) ||
        foldSearch(m.en).includes(needle)
    })
  }

  /** Topic ids present in the pack, ordered by how many words they hold so the
      biggest subjects sit at the top of the picker. */
  function codexTopics() {
    const counts = new Map()
    for (const w of pack.words) {
      if (!w.topicId) continue
      counts.set(w.topicId, (counts.get(w.topicId) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([id, n]) => ({ id, n, label: FI.topicLabel(topicTable, id, uiLang()) }))
  }

  /** Split the filtered words into headed sections. `none` returns a single
      unnamed section so the grid markup stays identical in all three modes. */
  function codexSections(words) {
    const mode = ui.codex.group
    if (mode === 'none') return [{ key: '', label: '', items: words }]
    const by = new Map()
    for (const w of words) {
      const key = mode === 'level' ? w.cefr : (w.topicId ?? '')
      if (!by.has(key)) by.set(key, [])
      by.get(key).push(w)
    }
    const order = mode === 'level'
      ? FI.CEFR
      : codexTopics().map((x) => x.id)
    const keys = [...by.keys()].sort((a, b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b)
      if (ia !== ib) return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib)
      return a.localeCompare(b)
    })
    return keys.map((key) => ({
      key,
      label: mode === 'level' ? key : FI.topicLabel(topicTable, key, uiLang()),
      items: by.get(key),
    }))
  }

  /** Any filter change invalidates every page cap, otherwise a narrowed
      result set would keep the old (larger) caps and defeat paging. */
  function resetCodexPaging() {
    ui.codex.shown = CODEX_PAGE
    ui.codex.shownBy = {}
  }

  /** The filtered words in the exact order the grid renders them. Prev/next in
      the detail view walk this, so "next" is always the next card on screen —
      paging and grouping must never make the arrows skip or repeat a word. */
  function codexOrder() {
    // Opened from the top-bar search: walk exactly that hit list.
    if (ui.codex.pool?.length) return ui.codex.pool.map((id) => maps.words.get(id)).filter(Boolean)
    return codexSections(codexWords()).flatMap((s) => s.items)
  }

  function codexCard(w) {
    const m = FI.itemMeaning(w, 'word')
    const topic = FI.topicLabel(topicTable, w.topicId, uiLang())
    // The whole card is the button: the picture is the obvious target, but a
    // learner tapping the lemma or the gloss means the same thing.
    return `<button class="ccard" data-act="codex-open" data-id="${esc(w.id)}" title="${th('codex.card.open')}">
      ${picture(w.senses[0].image, w.id, 'ccard-pic', w.lemma, true)}
      <span class="ccard-body">
        <b class="ccard-lemma fi">${esc(w.lemma)}</b>
        <span class="ccard-meaning">${meaningLines(m.zh, m.en)}</span>
        <span class="ccard-meta"><span class="badge blue">${esc(w.cefr)}</span>${topic ? `<span class="badge">${esc(topic)}</span>` : ''}</span>
      </span>
    </button>`
  }

  /** Only the grid + count, so typing can refresh results without replacing
      the search input (replacing it would break IME composition on phones). */
  function codexResultsHTML() {
    const c = ui.codex
    const words = codexWords()
    const sections = codexSections(words)
    const grouped = c.group !== 'none'
    const unfiltered = c.level === 'all' && c.topic === 'all' && !c.q
    const count = `<p class="codex-count">${th(unfiltered ? 'codex.count' : 'codex.count.filtered', { n: words.length })}</p>`
    if (!words.length) return `${count}<div class="empty">${th('codex.search.none')}</div>`

    // Ungrouped: one flat list, paged. Grouped: EVERY group gets a heading and
    // its own page, so "by level" really shows all six levels and "by topic"
    // really shows every topic. A single global cap would fill the page with
    // the first group and bury all the others behind "load more", which is the
    // opposite of what grouping is for.
    if (!grouped) {
      const visible = words.slice(0, c.shown)
      const remaining = words.length - visible.length
      return `${count}
        <div class="codex-grid">${visible.map(codexCard).join('')}</div>
        ${remaining > 0 ? `<div class="codex-more"><button class="btn" data-act="codex-more">${th('codex.more', { n: remaining })}</button></div>` : ''}`
    }
    const body = sections.map((sec) => {
      const cap = c.shownBy[sec.key] ?? CODEX_PAGE
      const items = sec.items.slice(0, cap)
      const rest = sec.items.length - items.length
      return `<h4 class="codex-sec">${esc(sec.label)}<span>${sec.items.length}</span></h4>
        <div class="codex-grid">${items.map(codexCard).join('')}</div>
        ${rest > 0 ? `<div class="codex-more"><button class="btn sm ghost" data-act="codex-more" data-key="${esc(sec.key)}">${th('codex.more', { n: rest })}</button></div>` : ''}`
    }).join('')
    return `${count}${body}`
  }

  function renderCodex() {
    const c = ui.codex
    const topics = codexTopics()
    const levelTabs = ['all', ...FI.CEFR].map((l) =>
      `<button class="leveltab ${l === c.level ? 'active' : ''}" data-act="codex-level" data-level="${l}">${l === 'all' ? esc(t('codex.level.all')) : esc(l)}</button>`).join('')
    const topicOptions = [`<option value="all">${esc(t('codex.topic.all'))}</option>`]
      .concat(topics.map((x) => `<option value="${esc(x.id)}" ${x.id === c.topic ? 'selected' : ''}>${esc(x.label)} · ${x.n}</option>`))
      .join('')
    const groupTabs = [['none', t('codex.group.none')], ['level', t('codex.group.level')], ['topic', t('codex.group.topic')]]
      .map(([v, label]) => `<button class="leveltab ${v === c.group ? 'active' : ''}" data-act="codex-group" data-group="${v}">${esc(label)}</button>`).join('')

    app.innerHTML = `<div class="wrap">
      <div class="page-head"><h2>${th('codex.title')}</h2><span class="tip">${th('codex.desc', { n: pack.words.length })}</span></div>
      <div class="hero">
        <div class="codex-search">
          <input type="search" id="codex-q" value="${esc(c.q)}" placeholder="${th('codex.search')}" autocomplete="off" spellcheck="false">
          <button class="btn sm ghost" data-act="codex-clear" id="codex-clear" ${c.q ? '' : 'hidden'}>${th('codex.search.clear')}</button>
        </div>
        <div class="leveltabs">${levelTabs}</div>
        <div class="codex-filters">
          <label class="codex-pick"><span>${th('codex.topic')}</span>
            <select id="codex-topic" data-act="codex-topic">${topicOptions}</select></label>
          <div class="codex-groups"><span>${th('codex.group.label')}</span>${groupTabs}</div>
        </div>
      </div>
      <div id="codex-results">${codexResultsHTML()}</div>
    </div>`
  }

  /** Refresh only the results region, keeping the search box (and the caret)
      exactly where the learner left it. */
  function refreshCodexResults() {
    const box = document.getElementById('codex-results')
    if (!box) { renderCodex(); return }
    box.innerHTML = codexResultsHTML()
    const clear = document.getElementById('codex-clear')
    if (clear) clear.hidden = !ui.codex.q
  }

  /** The word detail reuses the memorise card so a codex entry and a practice
      card can never drift apart in what they show. */
  function renderCodexDetail() {
    const id = ui.codex.detailId
    const item = maps.words.get(id)
    if (!item) { ui.codex.detailId = null; renderCodex(); return }
    // A word can be opened from a filter it no longer matches (a deep link, or
    // a filter change while the detail is open). Keep it viewable, but fall
    // back to the whole pack for prev/next so the arrows still do something.
    const order = codexOrder()
    const list = order.some((w) => w.id === id) ? order : pack.words
    const pos = list.findIndex((w) => w.id === id)
    const prev = pos > 0 ? list[pos - 1] : null
    const next = pos >= 0 && pos < list.length - 1 ? list[pos + 1] : null
    const topic = FI.topicLabel(topicTable, item.topicId, uiLang())
    app.innerHTML = `<div class="wrap">
      <div class="page-head">
        <h2>${esc(item.lemma)}</h2>
        <span class="pill">${th('codex.detail.pos', { pos: pos + 1, total: list.length })}</span>
        ${topic ? `<span class="pill teal">${esc(topic)}</span>` : ''}
        <span class="spacer"></span>
        <button class="btn sm" data-act="codex-detail-back">${FI.icon('arrowLeft')}<span>${th('codex.detail.back')}</span></button>
      </div>
      <div class="stage">
        ${memorizeWord(item)}
        <div class="stage-foot">
          <button class="btn sm" data-act="codex-prev" data-id="${esc(prev?.id ?? '')}" ${prev ? '' : 'disabled'}>← ${th('codex.detail.prev')}</button>
          <span class="spacer"></span><span class="tip">${th('codex.detail.keys')}</span>
          <button class="btn sm" data-act="codex-next" data-id="${esc(next?.id ?? '')}" ${next ? '' : 'disabled'}>${th('codex.detail.next')} →</button>
        </div>
      </div>
    </div>`
    autoSpeakCodex()
  }

  /** Read the lemma only. The example sentence stays behind its own speaker
      button, so nothing template-generated is forced on the listener. Keyed
      per word so a re-render of the same entry never repeats. */
  function autoSpeakCodex() {
    const id = ui.codex.detailId
    if (!id || !autoplayOn()) return
    const item = maps.words.get(id)
    if (!item) return
    const key = `codex:${id}`
    if (ui.codex._spoken === key) return
    ui.codex._spoken = key
    speakSequence([{ text: item.lemma, path: FI.itemAudio(item), sec: FI.itemAudioSec(item) }])
  }

  function openCodexDetail(id, pool) {
    if (!maps.words.has(id)) return
    // Remember where the entry was opened from so "back" returns there: the
    // codex grid, or whatever tab the top-bar search was used on.
    if (ui.view !== 'codexDetail') ui.codex.returnView = ui.view === 'codex' ? 'codex' : ui.view
    ui.codex.detailId = id
    ui.codex.pool = Array.isArray(pool) && pool.length ? pool.slice() : null
    ui.codex._spoken = null
    ui.view = 'codexDetail'
    stopTimers()
    render()
  }

  function renderMistakes() {
    const all = mistakeEntries()
    const filtered = all.filter((x) =>
      (ui.mistakeKind === 'all' || x.kind === ui.mistakeKind) &&
      (ui.mistakeLevel === 'all' || x.level === ui.mistakeLevel))
    const visible = new Set(filtered.map((x) => x.id))
    ui.mistakeSelected = ui.mistakeSelected.filter((id) => visible.has(id))
    const selected = ui.mistakeSelected

    const kindTabs = [
      ['all', t('mistake.all')], ['word', t('mistake.kind.word')], ['sentence', t('mistake.kind.sentence')],
    ].map(([v, label]) => `<button class="leveltab ${ui.mistakeKind === v ? 'active' : ''}" data-act="mistake-kind" data-kind="${v}">${esc(label)}</button>`).join('')
    const levels = [...new Set(all.map((x) => x.level))].sort()
    const levelTabs = ['all', ...levels].map((v) => `<button class="leveltab ${ui.mistakeLevel === v ? 'active' : ''}" data-act="mistake-level" data-level="${v}">${v === 'all' ? esc(t('mistake.all')) : esc(v)}</button>`).join('')

    const rows = filtered.map((x) => {
      const chosen = selected.includes(x.id)
      const date = x.rec.lastWrongAt
        ? new Date(x.rec.lastWrongAt).toLocaleDateString(uiLang() === 'en' ? 'en-GB' : 'zh-CN')
        : '—'
      const meta = [x.level, kindName(x.kind), th('mistake.count', { n: x.rec.count ?? 1 }),
        th('mistake.last', { d: date }), th('mistake.source', { s: x.rec.groupId ?? '—' })].join(' · ')
      return `<div class="mistake-row ${chosen ? 'selected' : ''}">
        <label class="mistake-pick">
          <input type="checkbox" data-act="mistake-toggle" data-id="${esc(x.id)}" ${chosen ? 'checked' : ''}>
          <span class="mistake-main">
            <span class="mistake-label">${esc(x.label)}</span>
            <span class="mistake-meaning">${meaningInline(x.meaning.zh, x.meaning.en)}</span>
            <span class="mistake-meta">${meta}</span>
          </span>
        </label>
        ${x.image?.path ? `<img class="mistake-thumb" src="${esc(x.image.path)}" alt="${esc(imageAlt(x.image))}" loading="lazy">` : ''}
        <button class="btn sm icon" data-act="mistake-speak" data-text="${esc(x.label)}" data-audio="${esc(x.audio ?? '')}" title="${th('audio.pronounceTitle')}">${th('audio.pronounce')}</button>
        <button class="btn sm ghost" data-act="mistake-remove" data-id="${esc(x.id)}">${th('mistake.remove')}</button>
      </div>`
    }).join('')

    const tooMany = selected.length > FI.GROUP_SIZE
    app.innerHTML = `<div class="wrap">
      <div class="page-head">
        <h2>${th('mistake.title')}</h2>
        <button class="btn sm" data-act="mistakes-back">${FI.icon('arrowLeft')}<span>${th('mistake.back')}</span></button>
      </div>
      <div class="hero"><p>${th('mistake.desc', { size: FI.GROUP_SIZE })}</p></div>
      <div class="mistake-tabs">${kindTabs}</div>
      <div class="mistake-tabs">${levelTabs}</div>
      ${all.length ? (filtered.length
        ? `<div class="mistake-list">${rows}</div>`
        : `<div class="empty">${th('mistake.emptyFilter')}</div>`)
        : `<div class="empty">${th('mistake.empty')}</div>`}
      <div class="mistake-tools">
        <button class="btn sm" data-act="mistake-pick-five" ${filtered.length ? '' : 'disabled'}>${th('mistake.pickFive')}</button>
        <button class="btn primary" data-act="mistake-review" ${selected.length && !tooMany ? '' : 'disabled'}>${th('mistake.review', { n: selected.length })}</button>
        ${tooMany ? `<span class="tip">${th('mistake.tooMany', { n: FI.GROUP_SIZE })}</span>` : ''}
        <button class="btn sm danger" data-act="mistake-clear" ${all.length ? '' : 'disabled'}>${th(ui.confirmMistakeClear ? 'mistake.clearConfirm' : 'mistake.clear')}</button>
      </div>
    </div>`
  }

  /* ── shared pieces of the tab views ───────────────────────── */
  function completedGroupCount() {
    return Object.values(state.groups).filter((g) => g.status === 'completed').length
  }
  /** Distinct words inside every completed word group — "words learned". */
  function learnedWordCount() {
    const ids = new Set()
    for (const [gid, rec] of Object.entries(state.groups)) {
      if (rec?.status !== 'completed') continue
      const g = groupById.get(gid)
      if (!g || g.kind !== 'word') continue
      for (const id of g.itemIds) ids.add(id)
    }
    return ids.size
  }
  /** The group "今日" recommends: the first unfinished word group at the
      learner's start level, or the first group again once all are done. */
  function todayTarget() {
    const level = pref().targetLevel
    const groups = groupIndex.groups.filter((g) => g.level === level && g.kind === 'word')
    if (!groups.length) return null
    const next = groups.find((g) => (state.groups[g.id]?.status ?? 'not-started') !== 'completed')
    return { level, group: next ?? groups[0], allDone: !next }
  }
  function groupCard(g) {
    const p = state.groups[g.id] ?? {}
    const status = p.status ?? 'not-started'
    const label = status === 'completed' ? t('home.card.completed')
      : status === 'in-progress' ? t('home.card.inProgress') : t('home.card.notStarted')
    // The parked session is reachable from the Today task card when it is the
    // recommended group; from the grid, Continue resumes it in place instead
    // of starting the group over.
    const parked = Boolean(state.session && Array.isArray(state.session.pipeline)
      && currentGroup(state.session)?.id === g.id)
    const button = parked ? t('home.card.continue')
      : status === 'completed' ? t('home.card.relearn')
        : status === 'in-progress' ? t('home.card.continue') : t('home.card.start')
    const items = g.itemIds.map((id) => {
      const item = source(g.kind).get(id)
      return `<span class="chip fi">${esc(FI.itemLabel(item, g.kind))}</span>`
    }).join('')
    const foot = th('home.card.size', { n: g.size })
      + (p.bestScore ? th('home.card.best', { n: p.bestScore }) : '')
      + (p.attempts ? th('home.card.attempts', { n: p.attempts }) : '')
    return `<div class="gcard ${status === 'completed' ? 'done' : ''}">
      <div class="gcard-head"><span class="gid">${esc(g.id)}</span><span class="status ${status === 'completed' ? 'done' : status === 'in-progress' ? 'active' : ''}">${label}</span></div>
      <h4>${esc(groupTitle(g))}</h4>
      <div class="chips">${items}</div>
      <div class="gcard-foot">
        <small>${foot}</small>
        <button class="btn sm primary" data-act="${parked ? 'resume' : 'start-group'}" data-id="${esc(g.id)}">${button}</button>
      </div>
    </div>`
  }
  function streakDots(days = 14) {
    const set = new Set(FI.Streak.streakStats(state).days)
    const dots = []
    let day = today()
    for (let i = 0; i < days; i++) { dots.unshift(day); day = FI.Streak.dayBefore(day) }
    return dots.map((d) => `<i class="${set.has(d) ? 'on' : ''}" title="${esc(d)}"></i>`).join('')
  }

  /* ── 今日 tab ─────────────────────────────────────────────── */
  function renderToday() {
    const target = todayTarget()
    const doneToday = FI.Store.todayGroups(state)
    const streakInfo = FI.Streak.streakStats(state)
    const completed = completedGroupCount()
    const mistakes = Object.keys(state.mistakes).length
    const words = learnedWordCount()
    const wordGroups = groupIndex.groups.filter((g) => g.level === ui.level && g.kind === 'word')
    const sentenceGroups = groupIndex.groups.filter((g) => g.level === ui.level && g.kind === 'sentence')

    const levelTabs = FI.CEFR.map((l) => {
      const info = groupIndex.levels.find((x) => x.level === l)
      return `<button class="leveltab ${l === ui.level ? 'active' : ''}" data-act="level" data-level="${l}">${l}<span style="opacity:.7;font-size:11px">${th('home.levelTab', { n: info.wordGroups })}</span></button>`
    }).join('')

    let task = ''
    if (target) {
      const g = target.group
      const thumbs = g.itemIds.map((id) => {
        const item = maps.words.get(id)
        if (!item) return ''
        const s = item.senses[0]
        return `<div class="tword">${picture(s.image, item.id, 'tword-pic', imageAlt(s.image))}<b class="fi">${esc(item.lemma)}</b></div>`
      }).join('')
      const paused = state.session && currentGroup(state.session)?.id === g.id
      const cta = paused ? t('today.task.continue')
        : target.allDone ? t('today.task.relearn')
          : doneToday.length ? t('today.task.next') : t('today.task.start')
      const act = paused ? 'resume' : 'start-group'
      task = `<section class="today-card">
        <div class="today-head">
          <div>
            <p class="today-kicker">${th('today.hello')}</p>
            <h2>${th('today.task.title')}</h2>
            <p class="today-meta">${th('today.task.meta', { level: g.level, id: g.id, title: groupTitle(g) })}</p>
          </div>
          <div class="today-chips">
            <button class="chip-pill" data-act="go-level" title="${th('today.changeLevel')}">${FI.icon('target')}<span>${th('today.level', { level: target.level })}</span></button>
            <button class="chip-pill amber" data-act="streak">${starSvg()}<span>${th('today.streak', { n: streakInfo.current })}</span></button>
          </div>
        </div>
        <div class="today-words">${thumbs}</div>
        ${target.allDone ? `<p class="tip">${th('today.task.allDone', { level: target.level })}</p>` : ''}
        <div class="today-foot">
          <div class="today-progress">
            <b>${doneToday.length ? th('today.done', { n: doneToday.length }) : th('today.done.none')}</b>
            <div class="streak-week">${streakDots(7)}</div>
          </div>
          <button class="btn primary lg" data-act="${act}" ${paused ? '' : `data-id="${esc(g.id)}"`}>${FI.icon('play')}<span>${esc(cta)}</span></button>
        </div>
      </section>`
    }

    app.innerHTML = `<div class="wrap">
      ${state.contentMismatch ? `<div class="resume"><p>${th('home.mismatch', { from: state.contentVersion, to: pack.version })}</p></div>` : ''}
      ${task}

      <div class="stats">
        <div class="stat"><span>${th('today.stat.groups')}</span><b>${completed}<small> / ${groupIndex.groups.length}</small></b></div>
        <div class="stat"><span>${th('today.stat.words')}</span><b>${words}<small> / ${pack.words.length}</small></b></div>
        <button class="stat stat-btn" data-act="streak" title="${th('streak.stat.title', streakInfo)}"><span>${th('today.stat.days')}</span><b>${streakInfo.total}<small>${th('streak.stat.unit')}</small></b></button>
        <button class="stat stat-btn" data-act="mistakes" title="${th('mistake.entry.title')}"><span>${th('today.stat.mistakes')}</span><b>${mistakes}<small>${th('home.stat.unit')}</small></b></button>
      </div>

      <div class="section-head"><h3>${th('today.all.title')}</h3><span>${th('today.all.tip')}</span></div>
      <div class="leveltabs">${levelTabs}</div>

      <div class="section-head sub"><h4>${th('today.words')}</h4></div>
      <div class="group-grid">${wordGroups.map(groupCard).join('')}</div>

      <div class="section-head sub"><h4>${th('today.sentences')}</h4></div>
      ${sentenceGroups.length
        ? `<div class="group-grid">${sentenceGroups.map(groupCard).join('')}</div>`
        : `<div class="empty">${th('home.empty', { level: ui.level, size: FI.GROUP_SIZE })}</div>`}
    </div>`
  }

  /* ── 短文 tab (coming soon) ───────────────────────────────── */
  /* ── 文库: shelf → contents → reading ─────────────────────────
     Reading material only: it never writes practice progress, so the 今日
     task, the fixed pipeline and the streak stay untouched. Read state lives
     in state.library.read. Audio is one clip per line; "play all" walks the
     clips in order and highlights the line that is speaking. */
  const LIB = window.FI_LIBRARY ?? null
  const libUi = { level: 'shelf', textId: null, vocabOpen: {}, playing: null }
  let libTimer = null

  function libStop() {
    if (libTimer) { clearTimeout(libTimer); libTimer = null }
    libUi.playing = null
    document.querySelectorAll('.lib-line.playing').forEach((el) => el.classList.remove('playing'))
  }
  function libTexts() { return LIB ? LIB.chapters.flatMap((c) => c.texts) : [] }
  function libText(id) { return libTexts().find((t) => t.id === id) ?? null }
  function libChapterOf(textId) { return LIB?.chapters.find((c) => c.texts.some((t) => t.id === textId)) ?? null }
  function libReadCount() { return libTexts().filter((t) => state.library.read[t.id]).length }
  function libMarkRead(id) {
    if (state.library.read[id]) return
    state.library.read[id] = new Date().toISOString()
    persist()
  }
  /** Words worth highlighting: plain words and short phrases only. Grammar
      patterns (`G + kanssa`), abbreviations and whole sentences are skipped. */
  function libTerms(chapter) {
    const out = []
    for (const e of chapter?.vocab ?? []) {
      for (const term of [e.fi, e.standard]) {
        if (!term || term.length < 2 || /[+()/.?!*]/.test(term)) continue
        out.push({ term, entry: e })
      }
    }
    return out.sort((a, b) => b.term.length - a.term.length)
  }
  const isLetter = (ch) => !!ch && /[\p{L}]/u.test(ch)
  function libHighlight(text, terms) {
    const lower = text.toLowerCase()
    const hits = []
    for (const { term } of terms) {
      const tl = term.toLowerCase()
      let i = lower.indexOf(tl)
      while (i >= 0) {
        if (!isLetter(lower[i - 1]) && !isLetter(lower[i + tl.length])) hits.push({ i, n: tl.length })
        i = lower.indexOf(tl, i + 1)
      }
    }
    hits.sort((a, b) => a.i - b.i || b.n - a.n)
    const kept = []
    let end = -1
    for (const h of hits) { if (h.i >= end) { kept.push(h); end = h.i + h.n } }
    if (!kept.length) return esc(text)
    let out = '', pos = 0
    for (const h of kept) {
      out += esc(text.slice(pos, h.i))
      const surface = text.slice(h.i, h.i + h.n)
      out += `<mark class="lib-w" data-act="lib-word" data-term="${esc(surface)}">${esc(surface)}</mark>`
      pos = h.i + h.n
    }
    return out + esc(text.slice(pos))
  }
  function libVocabPanel(chapter, open) {
    if (!open) return ''
    const items = chapter?.vocab ?? []
    if (!items.length) return `<p class="tip">${th('lib.vocab.empty')}</p>`
    return `<ul class="lib-vocab">${items.map((e) => `<li>
        <button class="lib-vocab-fi" data-act="lib-say" data-text="${esc(e.fi)}" data-id="${esc(e.wordId ?? '')}">
          <b>${esc(e.fi)}</b>${e.colloquial ? `<span class="pill amber">${th('lib.colloquial')}</span>` : ''}${e.standard ? `<span class="lib-std">= ${esc(e.standard)}</span>` : ''}
        </button>
        <span class="lib-vocab-zh">${esc(e.zh)}</span>
        ${e.wordId ? `<button class="lib-card-link" data-act="lib-card" data-id="${esc(e.wordId)}">${th('lib.word.card')}</button>` : ''}
      </li>`).join('')}</ul>`
  }
  function libSayWord(text, wordId) {
    const item = wordId ? pack.words.find((w) => w.id === wordId) : null
    speak(item ? item.lemma : text, 'normal', item ? FI.itemAudio(item) : null)
  }
  function libKindPill(kind) {
    const cls = kind === 'dialogue' ? 'amber' : kind === 'bio' || kind === 'pattern' ? '' : 'teal'
    return `<span class="pill ${cls}">${th(`lib.kind.${kind}`)}</span>`
  }
  function renderLibShelf() {
    if (!LIB) { app.innerHTML = `<div class="wrap"><div class="page-head"><h2>${th('articles.title')}</h2></div></div>`; return }
    const total = libTexts().length
    const read = libReadCount()
    const pct = total ? Math.round((read / total) * 100) : 0
    app.innerHTML = `<div class="wrap">
      <div class="page-head"><h2>${th('articles.title')}</h2></div>
      <button class="lib-book" data-act="lib-open">
        <span class="lib-cover" aria-hidden="true"><b>Suomen<br>Mastari 1</b></span>
        <span class="lib-book-meta">
          <b>${esc(LIB.title)}</b>
          <small>${th('lib.book.kind')} · ${th('lib.texts', { n: total })}</small>
          <span class="lib-bar"><i style="width:${pct}%"></i></span>
          <small>${th('lib.shelf.read', { n: read, total })}</small>
        </span>
        <span class="btn primary sm">${read ? th('lib.shelf.continue') : th('lib.shelf.start')}</span>
      </button>
    </div>`
  }
  function renderLibToc() {
    const total = libTexts().length
    app.innerHTML = `<div class="wrap">
      <div class="page-head">
        <h2>${esc(LIB.title)}</h2>
        <span class="pill">${libReadCount()} / ${total}</span>
        <span class="spacer"></span>
        <button class="btn sm" data-act="lib-back">${FI.icon('arrowLeft')}<span>${th('lib.back.shelf')}</span></button>
      </div>
      ${LIB.chapters.map((ch) => `<section class="lib-chapter">
        <h3>${esc(ch.title)}</h3>
        ${ch.texts.map((t) => `<button class="lib-item${state.library.read[t.id] ? ' read' : ''}" data-act="lib-text" data-id="${esc(t.id)}">
          <b>${esc(t.title)}</b>${libKindPill(t.kind)}<span class="lib-tick">${state.library.read[t.id] ? '✓' : ''}</span>
        </button>`).join('')}
        ${ch.vocab.length ? `<button class="lib-item vocab" data-act="lib-vocab" data-ch="${esc(ch.id)}">
          <b>${th('lib.vocab', { n: ch.vocab.length })}</b><span class="lib-tick">${libUi.vocabOpen[ch.id] ? '▾' : '▸'}</span>
        </button>${libVocabPanel(ch, libUi.vocabOpen[ch.id])}` : ''}
      </section>`).join('')}
    </div>`
  }
  function renderLibRead() {
    const text = libText(libUi.textId)
    if (!text) { libUi.level = 'toc'; renderLibToc(); return }
    const chapter = libChapterOf(text.id)
    const terms = libTerms(chapter)
    const all = libTexts()
    const at = all.findIndex((t) => t.id === text.id)
    const prev = at > 0 ? all[at - 1] : null
    const next = at < all.length - 1 ? all[at + 1] : null
    const playing = libUi.playing === text.id
    app.innerHTML = `<div class="wrap lib-read">
      <div class="page-head">
        <h2>${esc(text.title)}</h2>${libKindPill(text.kind)}
        <span class="spacer"></span>
        <button class="btn sm" data-act="lib-back">${FI.icon('arrowLeft')}<span>${th('lib.back.toc')}</span></button>
      </div>
      <div class="lib-toolbar">
        <button class="btn sm" data-act="lib-play" data-id="${esc(text.id)}">${FI.icon('play')}<span>${playing ? th('lib.stop') : th('lib.play')}</span></button>
        ${state.library.read[text.id] ? `<span class="pill teal">${th('lib.done')}</span>` : ''}
      </div>
      <div class="lib-lines">
        ${text.lines.map((l, i) => `<div class="lib-line${l.speaker ? '' : ' prose'}" data-act="lib-line" data-i="${i}" role="button" tabindex="0">
          ${l.speaker ? `<b class="lib-who">${esc(l.speaker)}</b>` : ''}
          <span class="lib-say">${libHighlight(l.text, terms)}</span>
        </div>`).join('')}
      </div>
      <div class="lib-foot">
        ${prev ? `<button class="btn sm" data-act="lib-text" data-id="${esc(prev.id)}">${th('lib.prev')}</button>` : '<span></span>'}
        <span class="spacer"></span>
        ${next ? `<button class="btn primary sm" data-act="lib-next" data-id="${esc(next.id)}">${th('lib.next')}</button>` : ''}
      </div>
      ${chapter?.vocab.length ? `<div class="lib-chapter-vocab">
        <button class="lib-item vocab" data-act="lib-vocab" data-ch="${esc(chapter.id)}">
          <b>${th('lib.vocab', { n: chapter.vocab.length })}</b><span class="lib-tick">${libUi.vocabOpen[chapter.id] ? '▾' : '▸'}</span>
        </button>
        ${libVocabPanel(chapter, libUi.vocabOpen[chapter.id])}
      </div>` : ''}
    </div>`
  }
  function renderArticles() {
    if (libUi.level === 'read') return renderLibRead()
    if (libUi.level === 'toc') return renderLibToc()
    return renderLibShelf()
  }
  function libPlayFrom(text, i) {
    const line = text.lines[i]
    if (!line) { libStop(); libMarkRead(text.id); render(); return }
    libUi.playing = text.id
    document.querySelectorAll('.lib-line.playing').forEach((el) => el.classList.remove('playing'))
    const el = document.querySelector(`.lib-line[data-i="${i}"]`)
    if (el) { el.classList.add('playing'); el.scrollIntoView({ block: 'nearest' }) }
    play(line.text, 'normal', line.audio?.path ?? null)
    const sec = line.audio?.durationSec || 1.5
    libTimer = setTimeout(() => libPlayFrom(text, i + 1), Math.round((sec / FI.SPEECH_RATE.normal) * 1000) + 260)
  }
  function libShowWord(term) {
    const chapter = libChapterOf(libUi.textId)
    const entry = (chapter?.vocab ?? []).find((e) =>
      e.fi.toLowerCase() === term.toLowerCase() || e.standard.toLowerCase() === term.toLowerCase())
    if (!entry) return
    showModal(`<div class="lib-pop">
      <div class="info-head"><h3>${esc(entry.fi)}</h3><button class="info-close" data-modal="cancel" aria-label="${th('common.close')}">${FI.icon('close')}</button></div>
      <p class="lib-pop-zh">${esc(entry.zh)}</p>
      ${entry.standard ? `<p class="lib-pop-std">${th('lib.standard')}：<b>${esc(entry.standard)}</b></p>` : ''}
      <div class="actions">
        <button class="btn sm" data-modal="lib-say" data-text="${esc(entry.fi)}" data-id="${esc(entry.wordId ?? '')}">${FI.icon('play')}<span>${th('audio.pronounce')}</span></button>
        ${entry.wordId ? `<button class="btn primary sm" data-modal="lib-card" data-id="${esc(entry.wordId)}">${th('lib.word.card')}</button>` : ''}
      </div>
    </div>`, 'info-modal')
  }

  /* ── 我的 tab ─────────────────────────────────────────────── */
  function renderMe() {
    const p = pref()
    const streakInfo = FI.Streak.streakStats(state)
    const completed = completedGroupCount()
    const words = learnedWordCount()
    const mistakes = Object.keys(state.mistakes).length
    const doneToday = FI.Store.todayGroups(state)
    const levels = groupIndex.levels
    const seg = (key, list, labels) => list.map((v) =>
      `<button class="segbtn${v === p[key] ? ' on' : ''}" data-act="me-pref" data-key="${key}" data-value="${v}" aria-pressed="${v === p[key]}">${esc(labels[v])}</button>`).join('')
    const toggle = (key, labelKey, descKey) =>
      `<button class="switch-row" role="switch" aria-checked="${p[key] === true}" data-act="me-toggle" data-key="${key}">
        <span class="switch-ui"><i></i></span>
        <span class="switch-txt"><b>${th(labelKey)}</b><small>${th(descKey)}</small></span>
      </button>`
    const modeChips = FI.PRACTICE_MODES.map((m) => {
      const on = p.enabledModes.includes(m)
      const scope = t(FI.MODE_META[m].word && FI.MODE_META[m].sentence ? 'settings.scope.both' : 'settings.scope.wordOnly')
      return `<button class="modechip${on ? ' on' : ''}" data-act="me-mode" data-mode="${m}" aria-pressed="${on}">
        <b>${esc(modeLabel(m))}</b><small>${esc(modeDesc(m))}</small><em class="tip">${scope}</em></button>`
    }).join('')
    const tracks = FI.BGM_TRACKS.map((track) => {
      const on = p.bgmTrack === track.id
      const previewing = FI.Bgm?.previewTrack?.() === track.id
      return `<div class="bgm-track${on ? ' active' : ''}">
        <button class="bgm-track-main" data-act="me-bgm-track" data-track="${esc(track.id)}" aria-pressed="${on}">
          <span><b>${esc(bgmName(track.id))}</b><small>${esc(bgmDesc(track.id))}</small></span>
        </button>
        <button type="button" class="btn sm${previewing ? ' on' : ''}" data-act="me-bgm-preview" data-track="${esc(track.id)}">${th(previewing ? 'settings.bgm.stopPreview' : 'settings.bgm.preview')}</button>
      </div>`
    }).join('')

    app.innerHTML = `<div class="wrap">
      <div class="page-head"><h2>${th('me.title')}</h2></div>

      <section class="card">
        <div class="card-title">${FI.icon('flame')}<h3>${th('me.status.title')}</h3></div>
        ${completed || streakInfo.total
          ? `<div class="me-stats">
              <div><span>${th('me.status.streak')}</span><b>${streakInfo.current}</b></div>
              <div><span>${th('me.status.longest')}</span><b>${streakInfo.longest}</b></div>
              <div><span>${th('me.status.days')}</span><b>${streakInfo.total}</b></div>
              <div><span>${th('me.status.groups')}</span><b>${completed}<small> / ${groupIndex.groups.length}</small></b></div>
              <div><span>${th('me.status.words')}</span><b>${words}<small> / ${pack.words.length}</small></b></div>
              <div><span>${th('me.status.mistakes')}</span><b>${mistakes}</b></div>
            </div>
            <div class="me-streak"><div class="streak-week">${streakDots(14)}</div><span class="tip">${th('today.done', { n: doneToday.length })}</span></div>`
          : `<p class="tip">${th('me.status.empty')}</p>`}
      </section>

      <section class="card" id="me-level">
        <div class="card-title">${FI.icon('target')}<h3>${th('me.level.title')}</h3></div>
        <div class="lvgrid compact">${FI.CEFR.map((l) => {
          const info = levels.find((x) => x.level === l)
          return `<button class="lvcard${l === p.targetLevel ? ' on' : ''}" data-act="me-level" data-level="${l}" aria-pressed="${l === p.targetLevel}">
            <b>${l}</b><span>${th('intro.level.words', { n: info?.wordCount ?? 0 })}</span></button>`
        }).join('')}</div>
        <p class="tip">${th('me.level.desc')}</p>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('globe')}<h3>${th('me.ui.title')}</h3></div>
        <div class="seg">${seg('uiLang', FI.UI_LANGS, FI.UI_LANG_LABEL)}</div>
        <div class="card-title tight">${FI.icon('book')}<h3>${th('me.meaning.title')}</h3></div>
        <div class="seg">${seg('meaningLang', FI.MEANING_LANGS, Object.fromEntries(FI.MEANING_LANGS.map((v) => [v, t(`meaningLang.${v}`)])))}</div>
        <p class="tip">${th('settings.meaning.tip')}</p>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('theme')}<h3>${th('me.appearance.title')}</h3></div>
        <div class="themes">${FI.THEME_OPTIONS.map((v) => `
          <button class="themecard${v === p.theme ? ' on' : ''}" data-act="me-pref" data-key="theme" data-value="${v}" aria-pressed="${v === p.theme}">
            <span class="swatch sw-${v}" aria-hidden="true"><i></i><i></i><i></i></span>
            <b>${esc(t('theme.' + v))}</b>
          </button>`).join('')}</div>
        <p class="tip">${th('me.appearance.desc')}</p>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('sliders')}<h3>${th('me.pref.title')}</h3></div>
        ${toggle('autoplay', 'me.autoplay.label', 'me.autoplay.desc')}
        ${toggle('splash', 'me.splash.label', 'me.splash.desc')}
        ${toggle('sfx', 'me.sfx.label', 'me.sfx.desc')}
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('music')}<h3>${th('me.bgm.title')}</h3></div>
        ${toggle('bgm', 'settings.bgm.label', 'me.bgm.desc')}
        <div class="vol-row">
          <span class="vol-ico">${FI.icon('volume')}</span>
          <label for="bgm-vol">${th('settings.bgm.volume')}</label>
          <input type="range" id="bgm-vol" class="vol-range" min="0" max="100" step="1"
            value="${p.bgmVolume}" aria-valuetext="${p.bgmVolume}%">
          <output id="bgm-vol-out" for="bgm-vol">${p.bgmVolume}%</output>
        </div>
        <div class="bgm-tracks">${tracks}</div>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('layers')}<h3>${th('me.flow.title')}</h3></div>
        <p class="tip">${th('me.flow.tip')}</p>
        <div class="modechips">${modeChips}</div>
        <div class="actions">
          <button class="btn sm" data-act="me-preset" data-preset="full">${th('settings.presetFull')}</button>
          <button class="btn sm" data-act="me-preset" data-preset="slim">${th('settings.presetSlim')}</button>
        </div>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('sparkles')}<h3>${th('me.tour.title')}</h3></div>
        <p class="tip">${th('me.tour.desc')}</p>
        <div class="actions"><button class="btn" data-act="me-tour">${FI.icon('refresh')}<span>${th('me.tour.btn')}</span></button></div>
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('download')}<h3>${th('me.data.title')}</h3></div>
        <p class="tip">${th('me.data.desc')}</p>
        <p class="tip">${th('me.data.lastExport', { date: state.lastExportedAt ? state.lastExportedAt.slice(0, 16).replace('T', ' ') : t('me.data.never') })}</p>
        <div class="actions">
          <button class="btn sm" data-act="me-export">${FI.icon('download')}<span>${th('me.data.export')}</span></button>
          <button class="btn sm" data-act="me-import">${FI.icon('upload')}<span>${th('me.data.import')}</span></button>
          <button class="btn sm danger" data-act="me-clear">${FI.icon('trash')}<span>${th('me.data.clear')}</span></button>
        </div>
        <input type="file" id="import-file" accept=".json,application/json" class="hidden">
      </section>

      <section class="card">
        <div class="card-title">${FI.icon('info')}<h3>${th('me.about.title')}</h3></div>
        <p class="tip">${th('about.desc')}</p>
        <div class="actions"><button class="btn sm" data-act="me-github">${FI.icon('github')}<span>${th('about.title')}</span></button></div>
      </section>
    </div>`
  }

  /* ── tour artwork: real cards from the pack, never fake screenshots ── */
  function tourArt(step) {
    const words = pack.words
    if (step === 0) {
      const w = words.find((x) => x.id === 'talo') ?? words[0]
      const s = w.senses[0]
      return `<div class="mock-card">
        ${picture(s.image, w.id, 'mock-pic', imageAlt(s.image))}
        <div class="mock-body">
          <p class="lemma">${esc(w.lemma)}</p>
          <p class="ipa">${esc(w.ipa)}</p>
          <div class="gloss-box">${meaningLines(s.zh, s.en)}</div>
        </div>
      </div>`
    }
    if (step === 1) {
      const flow = ['memorize', ...FI.PRACTICE_MODES]
      return `<div class="mock-flow">${flow.map((m, i) =>
        `<span class="mock-step"><i>${i + 1}</i>${esc(modeShort(m))}</span>`).join('<b class="mock-arrow" aria-hidden="true">›</b>')}</div>`
    }
    if (step === 2) {
      return `<div class="mock-grid">${words.slice(0, 4).map((w) => `
        <div class="mock-tile">${picture(w.senses[0].image, w.id, 'mock-tile-pic', imageAlt(w.senses[0].image))}
          <b class="fi">${esc(w.lemma)}</b><small>${esc(w.cefr)}</small></div>`).join('')}</div>`
    }
    if (step === 3) {
      return `<div class="mock-memory">${words.slice(0, 5).map((w, i) => (i === 1
        ? `<div class="mock-mcard up">${picture(w.senses[0].image, w.id, 'mock-mcard-pic', imageAlt(w.senses[0].image))}<b class="fi">${esc(w.lemma)}</b></div>`
        : `<div class="mock-mcard"><span>?</span></div>`)).join('')}</div>`
    }
    return `<div class="mock-today">
      <div class="mock-row"><span class="pill">${th('today.task.title')}</span><span class="pill teal">A1 · 5</span></div>
      <div class="mock-bar"><i style="width:62%"></i></div>
      <div class="mock-row"><b>${th('today.done', { n: 2 })}</b><span class="chip-pill amber">${starSvg()}<span>${th('today.streak', { n: 3 })}</span></span></div>
    </div>`
  }

  /* ── learning view ────────────────────────────────────────── */
  /* Focus mode: while a group or a game is running the shell hides its top
     bar and tab bar, and this bar becomes the only chrome on screen —
     ✕ · progress · step counter · music. The step counter is the stage
     ("1/7"); the bar itself is the overall progress of the whole group, so it
     never resets between stages. Item-level progress stays in the stage head. */
  function focusBar({ pos, total, pct, closeAct, closeLabel }) {
    const p = pref()
    const bgmTitle = SHELL?.bgmTitle?.() ?? t('shell.bgm.title', { name: p.bgm ? bgmName(p.bgmTrack) : t('shell.bgm.muted') })
    const clamped = Math.max(0, Math.min(100, Math.round(pct)))
    return `<div class="focus-bar">
      <button class="focus-btn" data-act="${closeAct}" aria-label="${esc(closeLabel)}" title="${esc(closeLabel)}">${FI.icon('close')}</button>
      <div class="focus-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${clamped}" aria-label="${esc(t('focus.progress'))}"><i style="width:${clamped}%"></i></div>
      <span class="focus-count">${pos}/${total}</span>
      <button class="focus-btn${p.bgm ? ' on' : ''}" data-act="focus-bgm" aria-label="${esc(bgmTitle)}" title="${esc(bgmTitle)}">${FI.icon('music')}</button>
    </div>`
  }

  /** Stage index, stage count and overall percentage for the focus bar. */
  function learnProgress() {
    const flow = session.pipeline.filter((m) => m !== 'complete')
    const steps = Math.max(flow.length, 1)
    const idx = Math.min(Math.max(session.pipelineIndex, 0), steps - 1)
    if (session.phase === 'complete') return { pos: steps, total: steps, pct: 100 }
    const r = session.round
    let within = 0
    // The item on screen counts as started, so the bar is never empty while
    // the learner is looking at the first question of the first stage.
    if (session.phase === 'result') within = 1
    else if (session.phase === 'memorize') {
      const total = r?.scopeIds?.length || session.scopeIds.length || 1
      within = ((r?.index ?? 0) + 1) / total
    } else if (session.phase === 'match') {
      const total = r?.scopeIds?.length || 1
      within = (r?.matched?.length ?? 0) / total
    } else {
      const total = r?.questions?.length || session.scopeIds.length || 1
      within = ((r?.index ?? 0) + 1) / total
    }
    const pct = ((idx + Math.min(Math.max(within, 0), 1)) / steps) * 100
    return { pos: idx + 1, total: steps, pct }
  }

  /** The old header card shrinks to one muted line above the stage, so the
      group is still identifiable without spending a card on it. */
  function learnContext(g) {
    const retry = session.attempt > 1
      ? `<span class="pill amber">${th('head.retryBadge', { n: session.attempt })}</span>` : ''
    return `<p class="focus-ctx"><span>${esc(g.level)} · ${esc(kindName(g.kind))}</span><b>${esc(g.id)} · ${esc(groupTitle(g))}</b>${retry}</p>`
  }

  /** Games count rounds, not stages: the bar shows the current round and the
      share of rounds already finished. */
  function gameProgress(s) {
    const total = Math.max(gameTotal(s), 1)
    const done = s.result ? total : (s.game === 'memory' ? s.matched.length : s.index)
    return {
      pos: s.result ? total : Math.min(done + 1, total),
      total,
      pct: (Math.min(done, total) / total) * 100,
    }
  }

  function memorizeWord(item) {
    const s = item.senses[0]
    const isVerb = item.pos === 'verb'
    const numberBlock = isVerb
      ? `<dt>${th('mem.number')}</dt><dd>${th('mem.number.verb')}</dd>`
      : `<dt>${th('mem.singular')}</dt><dd class="fi">${esc(item.number.singular)}</dd><dt>${th('mem.plural')}</dt><dd class="fi">${esc(item.number.plural)}</dd>`
    const verbBadge = isVerb ? `<span class="badge amber">${th('mem.verbType', { n: item.verb.verbType, irr: item.verb.irregular ? t('mem.irregular') : '' })}</span>` : ''
    const more = isVerb
      ? `<details class="more"><summary>${th('mem.verbDetails', { n: item.verb.verbType })}</summary>
          <div class="vrow">
            <div><span>${th('mem.infEnding')}</span><b>${esc(item.verb.infinitiveEnding)}</b></div>
            <div><span>${th('mem.presentStem')}</span><b>${esc(item.verb.presentStem)}</b></div>
            <div><span>${th('mem.present1sg')}</span><b>${esc(item.verb.present1sg)}</b></div>
            <div><span>${th('mem.past3sg')}</span><b>${esc(item.verb.past3sg)}</b></div>
            <div><span>${th('mem.nutParticiple')}</span><b>${esc(item.verb.nutParticiple)}</b></div>
          </div>
          <p style="color:var(--muted);margin:10px 0 0">${th('mem.verbFoot', {
            kotus: item.verb.kotusType ?? '—',
            note: FI.verbNote(item.verb.note, uiLang()),
          })}</p>
        </details>`
      : `<details class="more"><summary>${th('mem.nominalDetails')}</summary>
          <div class="vrow">
            <div><span>${th('mem.stemStrong')}</span><b>${esc(item.nominal.stems.strong)}</b></div>
            <div><span>${th('mem.stemWeak')}</span><b>${esc(item.nominal.stems.weak)}</b></div>
            <div><span>${th('mem.harmony')}</span><b>${esc(item.nominal.harmony)}</b></div>
            <div><span>${th('mem.declClass')}</span><b>${esc(FI.declText(`Kotus ${item.nominal.kotusType ?? '—'}`, uiLang()))}</b></div>
          </div>
          <table class="cases"><tr><th>${th('mem.table.case')}</th><th>${th('mem.table.form')}</th><th>${th('mem.table.suffix')}</th><th>${th('mem.table.stem')}</th></tr>
          ${item.nominal.caseForms.map((f) => `<tr><td>${esc(FI.caseText(f, uiLang()))}</td><td class="f">${esc(f.form)}</td><td class="f">${esc(f.suffix)}</td><td>${th(f.stemUsed === 'strong' ? 'mem.stem.strong' : 'mem.stem.weak')}</td></tr>`).join('')}
          </table>
        </details>`
    return `<div class="mem">
      ${picture(s.image, item.id, 'mem-pic')}
      <div>
        <p class="lemma">${esc(item.lemma)}</p>
        <p class="ipa">${esc(item.ipa)} <button class="btn sm ghost" data-act="speak" data-text="${esc(item.lemma)}" data-audio="${esc(item.audio?.path ?? '')}" title="${th('audio.pronounceTitle')}">${th('audio.pronounce')}</button></p>
        <div class="badges"><span class="badge blue">${esc(item.cefr)}</span><span class="badge">${esc(FI.posText(item, uiLang()))}</span>${verbBadge}</div>
        <dl class="kv">${numberBlock}<dt>${th('mem.morphClass')}</dt><dd>${isVerb ? th('mem.kotus', { n: item.verb.kotusType ?? '—' }) : esc(FI.declText(item.nominal.declensionClass, uiLang()))}</dd></dl>
        <div class="gloss-box">${meaningLines(s.zh, s.en)}</div>
        ${exampleBlock(item.example)}
        ${more}
      </div>
    </div>`
  }

  function memorizeSentence(item) {
    return `<div class="cloze-q" style="text-align:left">
        <div class="fi" style="font-size:26px">${esc(item.fiText)} <button class="btn sm ghost" data-act="speak" data-text="${esc(item.fiText)}" data-audio="${esc(item.audio?.path ?? '')}">🔊</button></div>
        ${meaningLines(item.zhText, item.enText)}
      </div>
      <div class="badges"><span class="badge blue">${esc(item.cefr)}</span>${item.grammarPoints.map((c) => `<span class="badge amber">${esc(FI.caseName(c, uiLang()))}</span>`).join('')}</div>
      <p class="tip" style="margin:12px 0 6px">${th('mem.sentence.gloss')}</p>
      <div class="chips">${item.gloss.map((g) => `<span class="chip fi">${esc(g.token)}${g.caseForm ? ` · ${esc(g.caseForm)}` : ''}</span>`).join('')}</div>`
  }

  /* ── stage header + on-demand mode guide ───────────────────────
     The learning view keeps only the task on screen. Everything that
     explains the mode (goal, controls, scoring, design rules, data notes)
     lives behind a quiet ⓘ that sits right next to the title. */
  const INFO_MODES = ['memorize', 'choice', 'listen', 'findImage', 'match', 'cloze', 'dictation']
  function infoButton(mode) {
    const label = th('info.aria', { mode: th(`info.title.${mode}`) })
    return `<button class="info-btn" data-act="info" data-mode="${mode}" aria-label="${label}" title="${label}">${FI.icon('info')}</button>`
  }
  function stageHead(title, mode, pills = '') {
    return `<div class="stage-head"><h3>${title}</h3>${mode ? infoButton(mode) : ''}<span class="spacer"></span>${pills}</div>`
  }
  function showInfo(mode) {
    if (!INFO_MODES.includes(mode)) return
    const rows = ['goal', 'how', 'score', 'rule'].map((k) => th(`info.${mode}.${k}`))
    const data = mode === 'memorize' ? `<p class="info-note">${th('info.memorize.data')}</p>` : ''
    showModal(`<div class="info-sheet">
      <div class="info-head"><h3>${th(`info.title.${mode}`)}</h3><button class="info-close" data-modal="cancel" aria-label="${th('common.close')}">${FI.icon('close')}</button></div>
      <ul class="info-list">${rows.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      ${data}
      <div class="actions"><button class="btn primary" data-modal="cancel">${th('info.close')}</button></div>
    </div>`, 'info-modal')
  }

  function renderMemorize(g) {
    const r = session.round
    const index = r?.index ?? 0
    const scope = r?.scopeIds ?? session.scopeIds
    const item = source(session.kind).get(scope[index])
    const body = ui.transition
      ? `<div style="text-align:center;padding:36px 0"><div class="pill teal">${th('mem.transition.title')}</div><h3 style="margin:14px 0 4px">${th('mem.transition.heading', { mode: nextModeLabel() })}</h3><p class="tip">${th('mem.transition.tip', { n: scope.length })}</p></div>`
      : session.kind === 'word' ? memorizeWord(item) : memorizeSentence(item)
    return `<div class="stage">
      ${stageHead(th('mem.title'), 'memorize', `<span class="pill">${index + 1} / ${scope.length}</span>`)}
      ${body}
      <div class="stage-foot">
        <button class="btn sm" data-act="mem-prev" ${index === 0 || ui.transition ? 'disabled' : ''}>${th('mem.prev')}</button>
        <span class="spacer"></span>
        <button class="btn primary" data-act="mem-next" ${ui.transition ? 'disabled' : ''}>${index < scope.length - 1 ? th('mem.next') : th('mem.finish', { mode: modeShort(session.pipeline[1] ?? 'complete') })}</button>
      </div>
    </div>`
  }

  function renderChoice(g) {
    const r = session.round
    const q = r.questions[r.index]
    const fb = r.feedback
    const opts = q.options.map((o, i) => {
      let cls = 'opt'
      if (fb) {
        if (i === fb.idx) cls += fb.correct ? ' correct' : ' wrong'
        else if (!fb.correct && i === fb.correctIdx) cls += ' reveal'
      }
      return `<button class="${cls}" data-act="pick" data-idx="${i}" ${fb ? 'disabled' : ''}><span class="num">${i + 1}</span> ${esc(o.label)}</button>`
    }).join('')
    return `<div class="stage">
      ${stageHead(esc(modeLabel('choice')), 'choice', `<span class="pill">${r.index + 1} / ${r.questions.length}</span>`)}
      <div class="quiz-prompt">
        ${picture(q.image, q.itemId, 'quiz-pic')}
        ${meaningLines(q.promptZh, q.promptEn)}
      </div>
      <div class="opts">${opts}</div>
    </div>`
  }

  function renderSelectWithImages(g, mode) {
    const r = session.round
    const q = r.questions[r.index]
    const fb = r.feedback
    const isListen = mode === 'listen'
    const isFind = mode === 'findImage'
    const cards = q.options.map((o, i) => {
      let cls = 'optcard'
      if (fb) {
        if (i === fb.idx) cls += fb.correct ? ' correct' : ' wrong'
        else if (!fb.correct && i === fb.correctIdx) cls += ' reveal'
      }
      // Listen: picture + meaning, never the Finnish word. Showing the word
      // would let learners match sound→spelling without understanding it.
      // Find-image: the prompt holds ONE meaning and no picture; the four
      // options are plain words. Only a correctly picked card turns over to
      // reveal the target illustration, so pictures never give the answer away.
      //
      // Only ONE face exists in the DOM. The old two-sided card kept both
      // faces absolutely positioned and relied on backface-visibility +
      // preserve-3d; mobile WebKit (iOS Safari, in-app WebViews) swallows
      // taps on those overlay children and can shrink an abspos flex face
      // to one glyph per line. A single normal-flow face has a definite
      // width, always shows the picture, and never intercepts the button's
      // own click. Both faces share one 1:1 square box on desktop and phones,
      // so the WebP art fills it and flipping never changes the card's shape.
      // WebKit additionally keeps an anonymous flex box inside <button> and
      // inherits align-items:center
      // from .optcard; the find-image rule resets it to stretch so the face
      // fills the whole column instead of shrink-wrapping to the word.
      // See .optcards.find-image .optcard in styles.css.
      const flipped = isFind && Boolean(fb?.correct) && i === fb.idx
      if (flipped) cls += ' flipped'
      const front = `<span class="flip-face flip-front"><span class="num">${i + 1}</span><span class="optcard-label fi">${esc(o.label)}</span></span>`
      const back = `<span class="flip-face flip-back">${picture(q.image, q.itemId, 'optcard-pic')}<span class="flip-word fi">${esc(o.label)}</span></span>`
      const body = isListen
        ? `${picture(o.image, o.id, 'optcard-pic')}${meaningOption(o.zh, o.en)}`
        : `<span class="flip-inner">${flipped ? back : front}</span>`
      return `<button class="${cls}" data-act="pick" data-idx="${i}" ${fb ? 'disabled' : ''}>
        ${isListen ? `<span class="num">${i + 1}</span>` : ''}${body}
      </button>`
    }).join('')
    const prompt = isListen
      ? `<div class="listen-hero">
          <div class="audio-big">🎧</div>
          <div class="audio-row">
            <button class="btn primary" data-act="speak" data-text="${esc(q.audioText)}" data-audio="${esc(q.audioFile ?? '')}" data-speed="normal" data-rate="${FI.SPEECH_RATE.normal}">${th('audio.normal')}</button>
            <button class="btn sm" data-act="speak" data-text="${esc(q.audioText)}" data-audio="${esc(q.audioFile ?? '')}" data-speed="slow" data-rate="${FI.SPEECH_RATE.slow}">${th('audio.slow')}${q.audioFile ? '' : th('audio.slowSyllables')}</button>
          </div>
          ${voiceHint(q.audioFile)}
        </div>`
      : `<div class="quiz-prompt find-prompt">
          ${meaningLines(q.promptZh, q.promptEn)}
        </div>`
    return `<div class="stage">
      ${stageHead(esc(modeLabel(mode)), mode, `<span class="pill">${r.index + 1} / ${r.questions.length}</span>`)}
      ${prompt}
      <div class="optcards ${isListen ? 'with-meaning' : 'find-image'}">${cards}</div>
    </div>`
  }

  function renderMatch(g) {
    const r = session.round
    const p = r.pairs
    const alive = (side) => p[side].filter((x) => !r.matched.includes(x.id))
    const tile = (side, x) => {
      const selected = r.selected?.side === side && r.selected?.id === x.id
      const flashed = (r.flash?.side === side && r.flash?.id === x.id) ||
        (r.flash?.firstSide === side && r.flash?.firstId === x.id)
      const cls = `mtile ${selected ? 'selected' : ''} ${flashed ? 'wrong' : ''} ${side === 'left' ? 'fi' : ''}`
      const label = side === 'right' && x.zh !== undefined
        ? FI.formatMeaning(x.zh, x.en, pref().meaningLang, ' · ')
        : x.label
      return `<button class="${cls}" data-act="match-${side}" data-id="${esc(x.id)}">${esc(label)}</button>`
    }
    const done = r.matched.length === r.scopeIds.length
    return `<div class="stage">
      ${stageHead(esc(modeLabel('match')), 'match', `<span class="pill">${th('match.pill', { done: r.matched.length, total: r.scopeIds.length })}</span>`)}
      <div class="match-row">${alive('left').map((x) => tile('left', x)).join('') || `<span class="tip">${th('match.allMatched')}</span>`}</div>
      <div class="match-row">${alive('right').map((x) => tile('right', x)).join('') || `<span class="tip">${th('match.allMatched')}</span>`}</div>
      ${r.mismatches.length ? `<p class="tip" style="margin-top:12px;color:var(--no-text)">${th('match.mismatch', { n: r.mismatches.length })}</p>` : ''}
      ${done ? `<div class="feedback ok" role="status">${th('match.done')}</div>` : ''}
    </div>`
  }

  /* Cloze and dictation share the underline-slot renderer. Cloze shows the
     illustration alongside the meaning; dictation hides the meaning. On a
     wrong answer the correct letters are shown in place, inside the same
     red slots — no separate status label is printed below. */
  function renderLetters(g, mode) {
    const r = session.round
    const q = r.questions[r.index]
    const fb = r.feedback
    const isDictation = mode === 'dictation'
    const cursor = fb ? -1 : nextOpenSlot(q, r, lastSlot)
    const slots = q.letters.map((ch, i) => {
      const fixed = q.reveal[i] || r.hintRevealed.includes(i)
      if (fixed) return `<span class="slot fixed" aria-label="${th('letters.aria.given')}">${esc(ch)}</span>`
      const shown = fb && !fb.correct ? q.letters[i] : (r.slots[i] ?? '')
      // The active blank is marked with a CSS cursor so a tapped letter can
      // advance it without focusing an <input> (which pops the mobile IME).
      const cls = [fb ? (fb.correct ? 'ok' : 'no') : '', !fb && i === cursor ? 'cursor' : ''].filter(Boolean).join(' ')
      // Read-only + inputmode=none: phones never open the soft keyboard, so
      // the 12-letter board stays visible and dictation audio is not cancelled.
      // Physical keyboards are handled globally (see the keydown listener).
      return `<input class="slot ${cls}" data-slot="${i}" maxlength="1" value="${esc(shown)}" aria-label="${th('letters.aria.slot', { n: i + 1 })}" autocomplete="off" autocapitalize="off" spellcheck="false" readonly inputmode="none" ${fb ? 'disabled' : ''}>`
    }).join('')
    const audio = `<div class="audio-row">
        <button class="btn primary" data-act="speak" data-text="${esc(q.audioText)}" data-audio="${esc(q.audioFile ?? '')}" data-speed="normal" data-rate="${FI.SPEECH_RATE.normal}">${th('audio.normal')}</button>
        <button class="btn" data-act="speak" data-text="${esc(q.audioText)}" data-audio="${esc(q.audioFile ?? '')}" data-speed="slow" data-rate="${FI.SPEECH_RATE.slow}">${th('audio.slow')}</button>
      </div>${voiceHint(q.audioFile)}`
    const clozePrompt = `<div class="cloze-q cloze-with-pic">
        ${picture(q.image, q.itemId, 'cloze-pic')}
        ${meaningLines(q.promptZh, q.promptEn)}
        ${q.fiLine ? `<div class="fi">${esc(q.fiLine).replace('______', '<span class="blank">______</span>')}</div>` : ''}
      </div>`
    const prompt = isDictation
      ? `<div class="dictation-prompt">
          ${picture(q.image, q.itemId, 'quiz-pic')}
          ${audio}
        </div>`
      : clozePrompt
    const peeking = !fb && peek && peek.itemId === q.itemId
    return `<div class="stage">
      ${stageHead(esc(modeLabel(mode)), mode, `<span class="pill">${r.index + 1} / ${r.questions.length}</span>`)}
      ${prompt}
      ${peeking ? `<div class="peek" role="status">${esc(peek.answer)}</div>` : ''}
      <div class="slots" id="slots">${slots}</div>
      <div class="letter-keyboard-wrap">
        <div class="letter-keyboard" role="group" aria-label="${th('letters.keyboard.aria')}">
          ${letterPool(q, mode, r).map((c) => `<button class="btn letter-key" data-act="slot-letter" data-letter="${esc(c)}" aria-label="${th('letters.aria.pick', { ch: c })}">${esc(c)}</button>`).join('')}
        </div>
      </div>
      <div class="answer-row">
        <button class="btn sm" data-act="hint" ${fb || peeking ? 'disabled' : ''}>${th('letters.hint')}</button>
        <span class="spacer"></span>
        ${fb ? `<button class="btn primary" data-act="next">${th('letters.next')}</button>` : ''}
      </div>
    </div>`
  }

  function resultExtraText(r) {
    let text = ''
    if (r.extraKey === 'result.mismatch') text = t('result.mismatch', { n: r.extraCount })
    else if (r.extraKey === 'result.hinted') text = t('result.hinted', { n: r.extraCount })
    else if (r.extra) text = r.extra // legacy paused session
    return text ? th('result.scoreExtra', { text }) : ''
  }

  function renderResult(g) {
    const r = session.lastResult
    if (!r) return '<div class="stage"></div>'
    const listOf = (ids) => ids.map((id) => {
      const item = source(session.kind).get(id)
      const m = FI.itemMeaning(item, session.kind)
      return `<div class="wrong-item"><b>${esc(FI.itemLabel(item, session.kind))}</b><span>${meaningInline(m.zh, m.en)}</span><small>${th(r.wrongIds.includes(id) ? 'result.wrongTag' : 'result.hintTag')}</small></div>`
    }).join('')
    const reviewIds = r.retryIds
    // A retry always runs at least two questions — padRetryScope pulls one more
    // item from the group — so the button has to count the real scope.
    const retryLabel = th('result.retry.other', { n: padRetryScope(reviewIds).length })
    return `<div class="stage">
      ${stageHead(th('result.title', { mode: modeLabel(r.mode) }), null, `<span class="pill ${r.perfect ? 'teal' : 'amber'}">${r.perfect ? th('result.perfect') : th('result.needWork', { n: reviewIds.length })}</span>`)}
      <div class="score">
        <div class="score-ring" style="--pct:${r.percent}%"><i>${r.percent}%</i></div>
        <div class="score-txt"><h4>${th('result.score', { correct: r.correct, total: r.total })}${resultExtraText(r)}</h4>${r.wrongIds.length ? `<p>${th('result.mistakeNote')}</p>` : ''}</div>
      </div>
      ${reviewIds.length ? `<p class="tip">${th('result.reviewTitle')}</p><div class="wrong-list">${listOf(reviewIds)}</div>` : ''}
      <div class="actions">
        <button class="btn primary" data-act="result-continue">${th('result.continue', { mode: nextModeLabel() })}</button>
        ${r.perfect ? '' : `<button class="btn" data-act="result-retry">${retryLabel}</button>`}
        <button class="btn ghost" data-act="pause">${th('common.backToday')}</button>
      </div>
      ${session.retryCount >= 3 ? `<p class="tip" style="margin-top:12px">${th('result.afterThree')}</p>` : ''}
    </div>`
  }

  /* ── completed-group share card ─────────────────────────────── */
  let sharePreviewUrl = null
  let sharePreviewName = ''

  function shareAccuracy() {
    const scores = Object.values(session.results ?? {})
      .map((r) => Number(r?.percent))
      .filter((n) => Number.isFinite(n))
    if (!scores.length) return null
    return scores.reduce((sum, n) => sum + n, 0) / scores.length
  }

  async function openSharePreview() {
    if (!FI.ShareCard?.available) { toast(t('share.failed')); return }
    const g = currentGroup(session)
    const streak = FI.Streak.streakStats(state)
    const items = (session.itemIds ?? []).map((id) => {
      const item = source(session.kind).get(id)
      if (!item) return null
      const meaning = FI.itemMeaning(item, session.kind)
      return {
        id,
        label: FI.itemLabel(item, session.kind),
        meaning: `${meaning.zh} · ${meaning.en}`,
        imageSrc: window.FI_CARD_THUMBS?.[id] ?? null,
      }
    }).filter(Boolean)
    const data = {
      groupId: session.groupId,
      level: session.level,
      kind: session.kind,
      kindLabel: groupKindName(session.kind),
      title: g ? groupTitle(g) : t('share.groupFallback'),
      date: today(),
      items,
      accuracy: shareAccuracy(),
      streak: streak.current,
      totalDays: streak.total,
    }
    showModal(`<div class="share-preview"><h3>${th('share.title')}</h3><p class="tip">${th('share.generating')}</p></div>`)
    try {
      const built = await FI.ShareCard.build(data, (key, vars) => t(key, vars))
      if (!built?.dataUrl) throw new Error('share canvas unavailable')
      sharePreviewUrl = built.dataUrl
      sharePreviewName = FI.ShareCard.fileName(data)
      modalRoot.innerHTML = `<div class="modal-mask"><div class="modal">
        <h3>${th('share.title')}</h3>
        <div class="share-preview"><img src="${sharePreviewUrl}" alt="${esc(t('share.previewAlt'))}"></div>
        <div class="actions">
          <button class="btn primary" data-modal="share-download">${FI.icon('download')}${th('share.download')}</button>
          <button class="btn ghost" data-modal="cancel">${th('common.cancel')}</button>
        </div>
      </div></div>`
    } catch {
      sharePreviewUrl = null
      modalRoot.innerHTML = `<div class="modal-mask"><div class="modal">
        <h3>${th('share.title')}</h3><p class="tip">${th('share.failed')}</p>
        <div class="actions"><button class="btn primary" data-modal="cancel">${th('common.ok')}</button></div>
      </div></div>`
    }
  }

  function downloadShareCard() {
    if (!sharePreviewUrl) return
    const a = document.createElement('a')
    a.href = sharePreviewUrl
    a.download = sharePreviewName
    document.body.appendChild(a); a.click(); a.remove()
    toast(t('share.saved'))
  }

  function renderComplete(g) {
    const next = FI.nextGroupId(groupIndex, g.id)
    const results = session.results ?? {}
    const grid = Object.entries(results).map(([mode, r]) =>
      `<div><span>${esc(modeShort(mode))}</span><b>${r.percent}%</b></div>`
    ).join('')
    return `<div class="stage">
      ${stageHead(session.review ? th('mistake.review.title') : th('complete.title'), null, `<span class="pill teal">${th(session.review ? 'mistake.review.pill' : 'complete.pill')}</span>`)}
      <div class="complete-grid">${grid || `<div><span>${th('complete.grid.group')}</span><b>${th('complete.grid.done')}</b></div>`}<div><span>${th('complete.grid.retries')}</span><b>${session.retryCount}</b></div></div>
      <p class="tip">${session.review
        ? th('mistake.resultTip', { n: session.resolvedCount ?? 0 })
        : th('complete.tip', { id: g.id, title: groupTitle(g) })}</p>
      <div class="actions">
        ${next ? `<button class="btn primary" data-act="complete-next" data-id="${esc(next)}">${th('complete.next', { id: next })}</button>` : `<button class="btn primary" data-act="complete-pause">${th('complete.last')}</button>`}
        ${session.review ? '' : `<button class="btn ghost" data-act="share-card">${FI.icon('download')}${th('complete.share')}</button>`}
        <button class="btn ghost" data-act="complete-pause">${th('common.backToday')}</button>
      </div>
    </div>`
  }

  function renderLearn() {
    const g = currentGroup()
    if (!g) { goHome(t('toast.groupInvalid')); return }
    const p = session.phase
    let stage
    if (p === 'memorize') stage = renderMemorize(g)
    else if (p === 'result') stage = renderResult(g)
    else if (p === 'complete') stage = renderComplete(g)
    else if (p === 'choice') stage = renderChoice(g)
    else if (p === 'listen' || p === 'findImage') stage = renderSelectWithImages(g, p)
    else if (p === 'match') stage = renderMatch(g)
    else if (LETTER_MODES.includes(p)) stage = renderLetters(g, p)
    else stage = renderComplete(g)
    app.innerHTML = `${focusBar({ ...learnProgress(), closeAct: 'focus-close', closeLabel: t('focus.close') })}<div class="focus-wrap"><div class="focus-col">${learnContext(g)}${stage}</div></div>`
    // No automatic focus in letter modes: on a phone that opens the IME and
    // covers the letter keyboard. The active blank is marked by CSS instead.
    autoSpeak()
    autoPlayDictation()
  }

  /* Which tab owns a view. Practice and games are "focus" views: the shell
     hides the tab bar and the search box so a stray tap cannot leave a round. */
  const TAB_OF_VIEW = {
    today: 'today', mistakes: 'today', learn: 'today',
    codex: 'codex', codexDetail: 'codex',
    articles: 'articles',
    games: 'games', gameplay: 'games',
    me: 'me',
  }
  const FOCUS_VIEWS = ['learn', 'gameplay']

  function render() {
    const view = ui.view
    // Entering practice starts at the top of the new single-page view. Without
    // this, a scroll position left in 我的 (or a long result page) carries over
    // and hides the group line under the sticky focus bar on phones.
    const wasFocus = document.body.classList.contains('shell-focus')
    if (view === 'today') renderToday()
    else if (view === 'games') renderGames()
    else if (view === 'gameplay') renderGameplay()
    else if (view === 'mistakes') renderMistakes()
    else if (view === 'codex') renderCodex()
    else if (view === 'codexDetail') renderCodexDetail()
    else if (view === 'articles') renderArticles()
    else if (view === 'me') renderMe()
    else renderLearn()
    SHELL?.setActive(TAB_OF_VIEW[view] ?? 'today')
    const focus = FOCUS_VIEWS.includes(view)
    SHELL?.setMode(focus ? 'focus' : 'browse')
    if (focus && !wasFocus) window.scrollTo(0, 0)
  }

  /** Leave the current view for a tab. A practice round is paused, never
      dropped: the session stays in the store and Today offers Continue. */
  function navigate(tab) {
    if (!SHELL?.TABS.includes(tab)) return
    if (ui.view === 'learn') pauseSession()
    gameSession = null
    ui.transition = false
    ui.codex.detailId = null
    ui.codex.pool = null
    ui.codex._spoken = null
    ui.view = tab
    stopTimers()
    persist()
    render()
  }

  /* ── import / export / modal ──────────────────────────────── */
  async function doExport() {
    const { text } = await FI.Store.buildExport(state)
    state.lastExportedAt = new Date().toISOString()
    FI.Store.save(state)
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `fi-progress-${ui.level}-${today().replace(/-/g, '')}.json`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast(t('toast.exported'))
    render()
  }
  function showModal(html, cls = '') {
    modalRoot.innerHTML = `<div class="modal-mask"><div class="modal ${cls}">${html}</div></div>`
    ui.modal = true
  }
  function closeModal() {
    FI.Bgm?.endPreview?.()
    modalRoot.innerHTML = ''
    ui.modal = false
    pendingImport = null
    sharePreviewUrl = null
    sharePreviewName = ''
  }
  async function handleImportFile(file) {
    const text = await file.text()
    const parsed = FI.Store.parseImport(text)
    if (!parsed.ok) { toast(parsed.errorKey ? t(parsed.errorKey, parsed.errorParams) : parsed.error); return }
    const valid = await FI.Store.verifyChecksum(parsed.file)
    if (!valid) { toast(t('toast.checksum')); return }
    pendingImport = parsed.file
    const d = FI.Store.diff(state, parsed.file)
    showModal(`<h3>${th('import.title')}</h3>
      <p>${th('import.source', { file: file.name, date: String(parsed.file.exportedAt).slice(0, 16).replace('T', ' ') })}</p>
      <div class="diff">
        ${th('import.diff', {
          newGroups: d.newGroups, upgraded: d.upgraded, conflicts: d.conflicts,
          newEvents: d.newEvents, mistakeItems: d.mistakeItems, incomingGroups: d.incomingGroups,
          mismatch: th(d.contentMismatch ? 'import.mismatch' : 'import.match'),
        })}
      </div>
      <p>${th('import.explain')}</p>
      <div class="actions">
        <button class="btn primary" data-modal="merge">${th('import.merge')}</button>
        <button class="btn danger" data-modal="overwrite">${th('import.overwrite')}</button>
        <button class="btn ghost" data-modal="cancel">${th('common.cancel')}</button>
      </div>`)
  }
  function confirmClear() {
    showModal(`<h3>${th('clear.title')}</h3><p>${th('clear.desc')}</p>
      <div class="actions"><button class="btn danger" data-modal="clear-yes">${th('clear.confirm')}</button><button class="btn ghost" data-modal="cancel">${th('common.cancel')}</button></div>`)
  }

  /* ── delegated events ─────────────────────────────────────── */
  app.addEventListener('click', (e) => {
    // Clicking a blank sets the visual cursor without focusing the input,
    // which would pop the mobile IME over the letter board.
    const slot = e.target.closest?.('input[data-slot]')
    if (slot && session && LETTER_MODES.includes(session.phase)) {
      const i = Number(slot.dataset.slot)
      const r = session.round
      const q = r?.questions?.[r.index]
      if (q && r && slotOpen(q, r, i)) lastSlot = i
    }
    const el = e.target.closest('[data-act]')
    if (!el || el.disabled) return
    const act = el.dataset.act
    switch (act) {
      case 'level': ui.level = el.dataset.level; render(); break
      case 'start-group': startGroup(el.dataset.id); break
      case 'games': navigate('games'); break
      case 'codex': navigate('codex'); break
      case 'codex-back': navigate('today'); break
      case 'codex-level': ui.codex.level = el.dataset.level; resetCodexPaging(); refreshCodexResults(); break
      case 'codex-group': ui.codex.group = el.dataset.group; resetCodexPaging(); refreshCodexResults(); break
      case 'codex-more': {
        const key = el.dataset.key
        // Grouped: grow only the group that was tapped. Flat: grow the list.
        if (key) ui.codex.shownBy[key] = (ui.codex.shownBy[key] ?? CODEX_PAGE) + CODEX_PAGE
        else ui.codex.shown += CODEX_PAGE
        refreshCodexResults()
        break
      }
      case 'codex-clear': {
        ui.codex.q = ''; resetCodexPaging()
        const box = document.getElementById('codex-q')
        if (box) { box.value = ''; box.focus() }
        refreshCodexResults()
        break
      }
      case 'codex-open': openCodexDetail(el.dataset.id); break
      case 'codex-detail-back': {
        ui.codex.detailId = null; ui.codex.pool = null; ui.codex._spoken = null
        ui.view = ui.codex.returnView ?? 'codex'
        stopTimers(); render()
        break
      }
      case 'codex-prev': case 'codex-next':
        if (el.dataset.id) openCodexDetail(el.dataset.id)
        break
      case 'mistakes': ui.confirmMistakeClear = false; ui.view = 'mistakes'; render(); break
      case 'mistakes-back': ui.confirmMistakeClear = false; navigate('today'); break
      case 'mistake-kind': ui.mistakeKind = el.dataset.kind; ui.confirmMistakeClear = false; render(); break
      case 'mistake-level': ui.mistakeLevel = el.dataset.level; ui.confirmMistakeClear = false; render(); break
      case 'mistake-toggle': {
        const id = el.dataset.id
        const i = ui.mistakeSelected.indexOf(id)
        if (i >= 0) ui.mistakeSelected.splice(i, 1)
        else ui.mistakeSelected.push(id)
        render()
        break
      }
      case 'mistake-pick-five': {
        const available = mistakeEntries().filter((x) =>
          (ui.mistakeKind === 'all' || x.kind === ui.mistakeKind) &&
          (ui.mistakeLevel === 'all' || x.level === ui.mistakeLevel))
        ui.mistakeSelected = available.slice(0, FI.GROUP_SIZE).map((x) => x.id)
        render()
        break
      }
      case 'mistake-review': {
        if (!ui.mistakeSelected.length || ui.mistakeSelected.length > FI.GROUP_SIZE) break
        startReview(ui.mistakeSelected)
        break
      }
      case 'mistake-remove': {
        delete state.mistakes[el.dataset.id]
        FI.Store.event(state, 'mistake_removed', { id: el.dataset.id })
        ui.mistakeSelected = ui.mistakeSelected.filter((id) => id !== el.dataset.id)
        persist(); render(); toast(t('mistake.toast.removed'))
        break
      }
      case 'mistake-clear': {
        if (!ui.confirmMistakeClear) { ui.confirmMistakeClear = true; render(); break }
        FI.Store.clearMistakes(state)
        ui.confirmMistakeClear = false
        ui.mistakeSelected = []
        persist(); render(); toast(t('mistake.toast.cleared'))
        break
      }
      case 'mistake-speak': speak(el.dataset.text, 'normal', el.dataset.audio || null); break
      case 'home': navigate('today'); break
      case 'settings': navigate('me'); break
      case 'go-level': navigate('me'); requestAnimationFrame(() => document.getElementById('me-level')?.scrollIntoView({ block: 'center' })); break
      case 'start-game': startGame(el.dataset.game, el.dataset.variant || (FI.gameVariants(el.dataset.game)[0] ?? null)); break
      case 'game-exit': exitGame(); break
      case 'game-retry': if (gameSession) startGame(gameSession.game, gameSession.variant); break
      case 'game-result-back': gameSession = null; ui.view = 'games'; render(); break
      case 'memory-flip': memoryFlip(Number(el.dataset.i)); break
      case 'flash-flip': flashFlip(); break
      case 'flash-rate': flashRate(el.dataset.known === '1'); break
      case 'game-pick': gamePick(Number(el.dataset.i)); break
      case 'puzzle-pick': puzzlePick(Number(el.dataset.i)); break
      case 'puzzle-undo': puzzleUndo(); break
      case 'puzzle-check': puzzleCheck(); break
      case 'settings': navigate('me'); break
      case 'streak': showStreak(); break
      case 'resume': {
        if (!state.session) break
        const g = currentGroup(state.session)
        if (!g || !Array.isArray(state.session.pipeline)) { state.session = null; persist(); render(); toast(t('toast.oldSession')); break }
        session = state.session
        session._spoken = null // replay the auto-read once on resume
        state.paused = false
        ui.view = 'learn'; ui.transition = false
        persist(); render()
        break
      }
      // No visible control uses this any more: Today's task card resumes a
      // parked session, and starting another group replaces it. Kept as a
      // programmatic reset for harnesses that need a clean slate.
      case 'discard': state.session = null; state.paused = false; persist(); render(); toast(t('toast.discarded')); break
      case 'pause': goHome(t('toast.paused')); break
      case 'focus-close':
        // The ✕ in the focus bar never discards anything: a practice session
        // is parked for Today's Continue button, a game simply ends.
        if (ui.view === 'gameplay') exitGame(t('game.exit'))
        else goHome(t('toast.paused'))
        break
      case 'focus-bgm':
        sfx('tap')
        SHELL?.cycleBgm?.()
        render()
        break
      case 'mem-prev': {
        const r = session?.round
        if (r && r.index > 0) { r.index--; persist(); render() }
        break
      }
      case 'mem-next': memNext(); break
      case 'pick': pick(Number(el.dataset.idx)); break
      case 'match-left': matchPick('left', el.dataset.id); break
      case 'match-right': matchPick('right', el.dataset.id); break
      case 'hint': useHint(); break
      case 'info': showInfo(el.dataset.mode); break
      case 'lib-open': libStop(); libUi.level = 'toc'; render(); break
      case 'lib-back': libStop(); libUi.level = libUi.level === 'read' ? 'toc' : 'shelf'; render(); break
      case 'lib-text': libStop(); libUi.textId = el.dataset.id; libUi.level = 'read'; render(); break
      case 'lib-next': libStop(); libMarkRead(libUi.textId); libUi.textId = el.dataset.id; render(); break
      case 'lib-vocab': libUi.vocabOpen[el.dataset.ch] = !libUi.vocabOpen[el.dataset.ch]; render(); break
      case 'lib-line': {
        const line = libText(libUi.textId)?.lines[Number(el.dataset.i)]
        if (line) { libStop(); play(line.text, 'normal', line.audio?.path ?? null) }
        break
      }
      case 'lib-play': {
        const text = libText(el.dataset.id)
        if (!text) break
        if (libUi.playing) { libStop(); render(); break }
        libUi.playing = text.id
        render()
        libPlayFrom(text, 0)
        break
      }
      case 'lib-word': libShowWord(el.dataset.term); break
      case 'lib-say': libSayWord(el.dataset.text, el.dataset.id); break
      case 'lib-card': openCodexDetail(el.dataset.id, pack.words); break
      case 'submit': submitAnswer(); break
      case 'next': nextQuestion(); break
      case 'slot-letter': insertLetter(el.dataset.letter); break
      case 'result-continue': advance(); break
      case 'result-retry': retryRound(); break
      case 'complete-next': startGroup(el.dataset.id); break
      case 'complete-pause': goHome(t('toast.completePause')); break
      case 'share-card': openSharePreview(); break
      /* ── 我的 tab ── */
      case 'me-pref': {
        setPref(el.dataset.key, el.dataset.value)
        if (el.dataset.key === 'theme') toast(t('toast.theme', { name: themeName(el.dataset.value) }))
        if (el.dataset.key === 'uiLang') toast(t('toast.uiLang', { name: uiName() }))
        sfx('tap'); render()
        break
      }
      case 'me-toggle': {
        const key = el.dataset.key
        setPref(key, !(pref()[key] === true))
        if (key === 'bgm') toast(t(pref().bgm ? 'toast.bgmOn' : 'toast.bgmOff'))
        sfx('tap'); render()
        break
      }
      case 'me-level':
        setPref('targetLevel', el.dataset.level)
        ui.level = el.dataset.level
        sfx('tap'); render()
        break
      case 'me-mode': {
        const mode = el.dataset.mode
        const picked = new Set(pref().enabledModes)
        if (picked.has(mode)) picked.delete(mode); else picked.add(mode)
        // An empty pipeline is impossible: sanitizeModes falls back to choice.
        setPref('enabledModes', [...picked])
        sfx('tap'); render()
        break
      }
      case 'me-preset':
        setPref('enabledModes', (el.dataset.preset === 'slim' ? FI.SLIM_MODES : FI.DEFAULT_MODES).slice())
        toast(t(el.dataset.preset === 'slim' ? 'toast.presetSlim' : 'toast.presetFull'))
        render()
        break
      case 'me-bgm-track': setPref('bgmTrack', el.dataset.track); sfx('tap'); render(); break
      case 'me-bgm-preview': FI.Bgm?.preview(el.dataset.track, () => render()); render(); break
      case 'me-tour': SHELL?.replayIntro(); break
      case 'me-export': doExport(); break
      case 'me-import': document.getElementById('import-file')?.click(); break
      case 'me-clear': confirmClear(); break
      case 'me-github': SHELL?.showAbout(); break
      case 'speak': {
        const speed = el.dataset.speed === 'slow' ? 'slow' : 'normal'
        if (session?.round && ['listen', 'dictation'].includes(session.phase)) {
          session.round.speed = speed
          persist()
        }
        speak(el.dataset.text, speed, el.dataset.audio)
        break
      }
    }
  })
  app.addEventListener('error', (e) => {
    const img = e.target
    if (img?.tagName !== 'IMG' || img.dataset.motif === undefined) return
    const holder = document.createElement('div')
    holder.className = img.className
    holder.setAttribute('role', 'img')
    holder.setAttribute('aria-label', img.alt)
    holder.innerHTML = FI.motifSVG(img.dataset.motif, img.dataset.seed || img.alt)
    img.replaceWith(holder)
  }, true)
  app.addEventListener('focusin', (e) => {
    if (e.target?.dataset?.slot !== undefined) lastSlot = Number(e.target.dataset.slot)
  })
  app.addEventListener('input', (e) => {
    // Background-music volume: apply live while dragging, never re-render
    // (a re-render would replace the very input being dragged).
    if (e.target?.id === 'bgm-vol') {
      const n = FI.sanitizeVolume(e.target.value)
      state.preferences.bgmVolume = n
      FI.Bgm?.setVolume(n)
      e.target.setAttribute('aria-valuetext', `${n}%`)
      const out = document.getElementById('bgm-vol-out')
      if (out) out.textContent = `${n}%`
      return
    }
    // Codex search: refresh the grid only, never the input the learner is
    // typing into (a re-render mid-composition breaks phone IMEs).
    if (e.target?.id === 'codex-q') {
      ui.codex.q = e.target.value
      resetCodexPaging()
      refreshCodexResults()
      return
    }
    const el = e.target.closest?.('[data-slot]')
    if (!el || !session || !LETTER_MODES.includes(session.phase)) return
    const r = session.round
    if (r.feedback) return
    const i = Number(el.dataset.slot)
    const ch = FI.lettersOf(el.value).slice(-1)[0] ?? ''
    r.slots[i] = ch
    el.value = ch
    persist()
    if (!ch) return
    const q = r.questions[r.index]
    if (maybeAutoSubmit(q, r)) return
    focusNextEmpty(i)
  })
  app.addEventListener('change', (e) => {
    if (e.target.id === 'import-file' && e.target.files?.[0]) {
      handleImportFile(e.target.files[0]).catch(() => toast(t('toast.fileRead')))
      e.target.value = ''
      return
    }
    // The slider only writes to the save file once the thumb is released.
    if (e.target.id === 'bgm-vol') {
      setPref('bgmVolume', FI.sanitizeVolume(e.target.value))
      return
    }
    // A <select> fires change, not click, so the topic picker is wired here.
    if (e.target.id === 'codex-topic') {
      ui.codex.topic = e.target.value || 'all'
      resetCodexPaging()
      refreshCodexResults()
    }
  })
  modalRoot.addEventListener('click', (e) => {
    const el = e.target.closest('[data-modal]')
    if (!el) return
    const act = el.dataset.modal
    if (act === 'cancel') { closeModal(); return }
    if (act === 'lib-say') { libSayWord(el.dataset.text, el.dataset.id); return }
    if (act === 'lib-card') { closeModal(); openCodexDetail(el.dataset.id, pack.words); return }
    if (act === 'share-download') { downloadShareCard(); return }
    if (act === 'clear-yes') {
      // A full reset also drops the intro flags, so the next visit starts
      // from the splash and the tour again, exactly like a first run.
      state = FI.Store.reset(); session = null; ui.view = 'today'
      FI.Store.save(state); applyPrefs(); closeModal(); render(); toast(t('toast.cleared')); return
    }
    if (act === 'export-progress') { doExport(); return }
    if (act === 'import-progress') { document.getElementById('import-file')?.click(); return }
    if (act === 'clear-data') { confirmClear(); return }
    if (!pendingImport) { closeModal(); return }
    if (act === 'merge') state = FI.Store.merge(state, pendingImport)
    else state = FI.Store.overwrite(state, pendingImport)
    state.preferences = FI.sanitizePrefs(state.preferences)
    applyPrefs(); persist(); closeModal(); render()
    toast(t(act === 'merge' ? 'toast.merged' : 'toast.overwritten'))
  })
  // The dimming scrim takes pointer input while encouragement is up, so any
  // click lands on the card/wrapper and closes it early. The short guard keeps
  // the click that finished the stage from closing the card it just opened.
  document.addEventListener('click', () => {
    if (!celebrateRoot.firstChild) return
    if (Date.now() - celebrateShownAt < 150) return
    dismissCelebration()
  }, true)
  document.addEventListener('keydown', (e) => {
    if (ui.modal) { if (e.key === 'Escape') closeModal(); return }
    if (celebrateRoot.firstChild && e.key === 'Escape') { dismissCelebration(); return }
    // Codex detail: ← / → walk the current list, Esc goes back to where the
    // entry was opened from.
    if (ui.view === 'codexDetail') {
      if (e.key === 'Escape') {
        ui.codex.detailId = null; ui.codex.pool = null; ui.codex._spoken = null
        ui.view = ui.codex.returnView ?? 'codex'
        stopTimers(); render(); return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const order = codexOrder()
        const pool = order.some((w) => w.id === ui.codex.detailId) ? order : pack.words
        const pos = pool.findIndex((w) => w.id === ui.codex.detailId)
        const target = e.key === 'ArrowLeft' ? pool[pos - 1] : pool[pos + 1]
        if (target) { e.preventDefault(); openCodexDetail(target.id) }
      }
      return
    }
    if (ui.view === 'gameplay' && gameSession) {
      if (e.key === 'Escape') { exitGame(); return }
      if (/^[1-4]$/.test(e.key) && ['soundPic', 'paradigm'].includes(gameSession.game)) {
        gamePick(Number(e.key) - 1)
      }
      if (gameSession.game === 'flashcard') {
        const onButton = e.target?.tagName === 'BUTTON'
        if ((e.key === ' ' || e.key === 'Enter') && !onButton) {
          e.preventDefault(); flashFlip(); return
        }
        if (gameSession.flipped && (e.key === '1' || e.key === '2')) {
          e.preventDefault(); flashRate(e.key === '2'); return
        }
      }
      return
    }
    if (ui.view !== 'learn' || !session) return
    if (e.key === 'Escape') { goHome(t('toast.paused')); return }
    if (SELECT_MODES.includes(session.phase) && /^[1-9]$/.test(e.key)) { pick(Number(e.key) - 1); return }
    if (session.phase === 'memorize' && e.key === 'ArrowRight') { memNext(); return }
    if (LETTER_MODES.includes(session.phase)) {
      // A physical keyboard can type straight into the logical cursor on a
      // computer; the 12 on-screen letters remain the only phone input path.
      const target = e.target
      const inOtherField = target && (target.tagName === 'TEXTAREA' ||
        (target.tagName === 'INPUT' && !target.classList.contains('slot')) || target.isContentEditable)
      if (!inOtherField && !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && !session.round?.feedback) {
        if (e.key === 'Backspace') { e.preventDefault(); deleteLetter(); return }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault(); moveCursor(e.key === 'ArrowLeft' ? -1 : 1); return
        }
        if (e.key.length === 1 && FI.isFinnishLetter(e.key)) {
          e.preventDefault(); insertLetter(e.key.toLowerCase()); return
        }
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        session.round.feedback ? nextQuestion() : submitAnswer()
        return
      }
    }
    if (session.phase === 'result' && e.key === 'Enter') { advance(); return }
  })
  document.addEventListener('paste', (e) => {
    if (ui.modal || !session || !LETTER_MODES.includes(session.phase)) return
    const target = e.target
    if (target && (target.tagName === 'TEXTAREA' || target.isContentEditable)) return
    const chars = FI.lettersOf(e.clipboardData?.getData('text') ?? '').filter(FI.isFinnishLetter)
    if (!chars.length) return
    e.preventDefault()
    const r = session.round
    if (r.feedback) return
    const q = r.questions[r.index]
    let pos = Number.isInteger(lastSlot) ? lastSlot : -1
    if (!slotOpen(q, r, pos)) pos = nextOpenSlot(q, r, -1)
    for (const ch of chars) {
      while (pos < q.letters.length && !slotOpen(q, r, pos)) pos++
      if (pos >= q.letters.length) break
      r.slots[pos] = ch.toLowerCase()
      pos++
    }
    persist()
    if (maybeAutoSubmit(q, r)) return
    render()
  })

  /* ── shell wiring ─────────────────────────────────────────── */
  // The shell owns the top bar, the tabs, the global search and the intro.
  // Everything below is the small contract it needs from the learning layer.
  if (SHELL) {
    SHELL.init({
      state: () => state,
      persist: () => persist(),
      navigate,
      setPref,
      toast: (msg) => toast(msg),
      /** Open a word entry from the top-bar search; prev/next walk the hits. */
      openWord: (id, pool) => openCodexDetail(id, pool),
      /** "See all results": hand the query to the codex grid. */
      searchAll: (q) => {
        ui.codex.q = String(q ?? '')
        ui.codex.detailId = null
        ui.codex.pool = null
        resetCodexPaging()
        if (ui.view === 'learn') pauseSession()
        ui.view = 'codex'
        stopTimers(); render()
      },
      setLevel: (level) => {
        state.preferences = FI.sanitizePrefs({ ...state.preferences, targetLevel: level })
        ui.level = level
        applyPrefs(); persist()
      },
      onboarded: () => { state.onboarded = true; persist() },
      tourArt,
    })
  }

  applyPrefs()
  const contentMigration = FI.Store.takeContentMigration()
  if (contentMigration) {
    FI.Store.save(state)
    toast(t('toast.contentMigrated', contentMigration))
  }
  render()
  SHELL?.maybeIntro()
})()
