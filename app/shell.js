/* App shell: sticky top bar, tab navigation, global word search, theme
   cycling, the about/GitHub dialog and the first-run intro.

   The shell owns its own DOM (created here, not declared in index.html) so
   every existing harness page keeps working unchanged: it only needs the
   script tags. main.js stays the owner of learning state and of the views
   inside #app; the shell talks to it through the small `hooks` contract
   passed to init().

   The search box is a persistent element: sync() never rewrites it, so a
   re-render can never steal the caret or break a phone IME mid-composition. */
(function () {
  const FI = (window.FI = window.FI || {})
  const TABS = ['today', 'codex', 'articles', 'games', 'me']
  const REPO = 'https://github.com/eelisteng/finnish-learn'
  const SEARCH_LIMIT = 8

  let hooks = null
  let els = null
  let ui = { active: 'today', mode: 'browse', q: '', sel: -1, matches: [], open: false }
  let intro = null // { kind: 'splash' | 'tour', step, level, timer }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const state = () => hooks.state()
  const pref = () => state().preferences
  const lang = () => pref().uiLang === 'en' ? 'en' : 'zh'
  const t = (key, vars) => FI.tr(lang(), key, vars)
  const th = (key, vars) => FI.trHtml(lang(), key, vars)

  /** Fold the Finnish vowel letters so "syoda" finds "syödä". */
  function fold(s) {
    return String(s ?? '')
      .toLocaleLowerCase('fi')
      .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/å/g, 'a')
      .replace(/é/g, 'e').replace(/ü/g, 'u')
      .trim()
  }

  /* ── DOM ──────────────────────────────────────────────────── */
  function build() {
    const top = document.createElement('header')
    top.id = 'shell-top'
    top.className = 'shell-top'
    top.innerHTML = `<div class="shell-inner">
      <button class="brand" data-shell="tab" data-tab="today" title="Finnish Learn">
        <span class="brand-mark">${FI.icon('sparkles')}</span>
        <span class="brand-text"><b>Finnish Learn</b><i id="shell-sub"></i></span>
      </button>
      <nav class="shell-tabs" id="shell-tabs-top" aria-label="Main"></nav>
      <div class="shell-tools">
        <div class="shell-search">
          <span class="shell-search-ico">${FI.icon('search')}</span>
          <input id="shell-q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search"
            aria-label="Search" aria-expanded="false" aria-controls="shell-pop">
          <div class="shell-pop" id="shell-pop" hidden role="listbox"></div>
        </div>
        <button class="shell-ico" data-shell="bgm" id="shell-bgm">${FI.icon('music')}</button>
        <button class="shell-ico" data-shell="theme" id="shell-theme">${FI.icon('theme')}</button>
        <button class="shell-ico" data-shell="github" id="shell-github">${FI.icon('github')}</button>
      </div>
    </div>`

    const bar = document.createElement('nav')
    bar.id = 'shell-tabs'
    bar.className = 'shell-tabbar'
    bar.setAttribute('aria-label', 'Main')

    const introRoot = document.createElement('div')
    introRoot.id = 'shell-intro'
    introRoot.className = 'intro-root'
    introRoot.hidden = true

    const modalRoot = document.createElement('div')
    modalRoot.id = 'shell-modal'

    document.body.prepend(top)
    document.body.append(bar, introRoot, modalRoot)
    els = {
      top, bar, introRoot, modalRoot,
      sub: top.querySelector('#shell-sub'),
      tabsTop: top.querySelector('#shell-tabs-top'),
      q: top.querySelector('#shell-q'),
      pop: top.querySelector('#shell-pop'),
      bgm: top.querySelector('#shell-bgm'),
      theme: top.querySelector('#shell-theme'),
      github: top.querySelector('#shell-github'),
    }
  }

  function tabsHTML() {
    return TABS.map((id) => {
      const on = id === ui.active
      return `<button class="tab${on ? ' active' : ''}" data-shell="tab" data-tab="${id}" aria-current="${on ? 'page' : 'false'}">
        ${FI.icon(TAB_ICON[id] ?? 'list')}<span>${th('tab.' + id)}</span></button>`
    }).join('')
  }
  const TAB_ICON = { today: 'today', codex: 'codex', articles: 'articles', games: 'games', me: 'me' }

  /* ── sync: repaint everything except the search input ─────── */
  function sync() {
    if (!els) return
    const p = pref()
    els.tabsTop.innerHTML = tabsHTML()
    els.bar.innerHTML = tabsHTML()
    els.sub.textContent = t('brand.subtitle')
    els.q.placeholder = t('shell.search.placeholder')
    els.bgm.classList.toggle('on', p.bgm === true)
    els.bgm.title = t('shell.bgm.title', { name: p.bgm ? trackName(p.bgmTrack) : t('shell.bgm.muted') })
    els.bgm.setAttribute('aria-pressed', String(p.bgm === true))
    els.theme.title = t('shell.theme.title', { name: themeName(p.theme) })
    els.github.title = t('shell.github.title')
    document.body.classList.toggle('shell-focus', ui.mode === 'focus')
    document.body.classList.toggle('shell-browse', ui.mode !== 'focus')
    document.body.dataset.tab = ui.active
  }

  function trackName(id) {
    return FI.bgmName(id, lang())
  }

  /** One button covers both questions — "which track?" and "on or off?":
      薄雾 → 落雪 → 极光 → 静湖 → 林间 → 静音 → 薄雾 … */
  function cycleBgm() {
    const p = pref()
    const order = FI.BGM_CYCLE ?? FI.BGM_TRACK_IDS ?? []
    if (!order.length) return
    if (p.bgm !== true) {
      hooks.setPref('bgmTrack', order[0])
      hooks.setPref('bgm', true)
      hooks.toast?.(t('toast.bgmTrack', { name: trackName(order[0]) }))
      return
    }
    const i = order.indexOf(p.bgmTrack)
    const next = i < 0 || i + 1 >= order.length ? null : order[i + 1]
    if (next) {
      hooks.setPref('bgmTrack', next)
      hooks.setPref('bgm', true)
      hooks.toast?.(t('toast.bgmTrack', { name: trackName(next) }))
    } else {
      hooks.setPref('bgm', false)
      hooks.toast?.(t('toast.bgmMuted'))
    }
  }

  function themeName(v) {
    const resolved = v === 'system'
      ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : v
    return t('theme.' + resolved)
  }

  /* ── global search ────────────────────────────────────────── */
  function searchWords(q) {
    const needle = fold(q)
    if (!needle) return []
    const words = window.FI_DATA?.pack?.words ?? []
    const out = []
    for (const w of words) {
      const lemma = fold(w.lemma)
      const zh = fold(w.senses?.[0]?.zh)
      const en = fold(w.senses?.[0]?.en)
      let rank = -1
      if (lemma === needle) rank = 0
      else if (lemma.startsWith(needle)) rank = 1
      else if (lemma.includes(needle)) rank = 2
      else if (zh.includes(needle) || en.includes(needle)) rank = 3
      if (rank >= 0) out.push({ w, rank })
    }
    out.sort((a, b) => a.rank - b.rank || a.w.lemma.localeCompare(b.w.lemma, 'fi'))
    return out.map((x) => x.w)
  }

  function popHTML() {
    const shown = ui.matches.slice(0, SEARCH_LIMIT)
    if (!shown.length) {
      return `<div class="pop-empty">${FI.icon('search')}<span>${th('shell.search.none')}</span></div>`
    }
    const rows = shown.map((w, i) => {
      const s = w.senses?.[0] ?? {}
      const meaning = pref().meaningLang === 'en' ? s.en : pref().meaningLang === 'zh' ? s.zh : `${s.zh ?? ''} · ${s.en ?? ''}`
      return `<button class="pop-item${i === ui.sel ? ' sel' : ''}" role="option" aria-selected="${i === ui.sel}" data-shell="pick" data-id="${esc(w.id)}">
        <b class="fi">${esc(w.lemma)}</b><span>${esc(meaning)}</span><em>${esc(w.cefr)}</em></button>`
    }).join('')
    const more = ui.matches.length > SEARCH_LIMIT
      ? `<button class="pop-all" data-shell="all">${th('shell.search.all', { n: ui.matches.length })}</button>` : ''
    return rows + more
  }

  function paintPop() {
    const show = ui.open && ui.q.trim().length > 0
    els.pop.hidden = !show
    els.q.setAttribute('aria-expanded', String(show))
    if (show) els.pop.innerHTML = popHTML()
  }

  function closePop() {
    ui.open = false
    ui.sel = -1
    paintPop()
  }

  function onSearchInput() {
    ui.q = els.q.value
    ui.open = ui.q.trim().length > 0
    ui.matches = ui.open ? searchWords(ui.q) : []
    ui.sel = ui.matches.length ? 0 : -1
    paintPop()
  }

  function pickWord(id) {
    const pool = ui.matches.map((w) => w.id)
    closePop()
    els.q.blur()
    hooks.openWord(id, pool.length ? pool : [id])
  }

  function onSearchKey(e) {
    if (e.key === 'Escape') { closePop(); els.q.blur(); return }
    if (!ui.open || !ui.matches.length) {
      if (e.key === 'Enter' && els.q.value.trim()) { onSearchInput(); e.preventDefault() }
      return
    }
    const max = Math.min(ui.matches.length, SEARCH_LIMIT) - 1
    if (e.key === 'ArrowDown') { ui.sel = Math.min(ui.sel + 1, max); paintPop(); e.preventDefault() }
    else if (e.key === 'ArrowUp') { ui.sel = Math.max(ui.sel - 1, 0); paintPop(); e.preventDefault() }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const w = ui.matches[Math.max(0, ui.sel)]
      if (w) pickWord(w.id)
    }
  }

  /* ── about / GitHub dialog ────────────────────────────────── */
  function showAbout() {
    const words = window.FI_DATA?.pack?.words?.length ?? 0
    const sentences = window.FI_DATA?.pack?.sentences?.length ?? 0
    els.modalRoot.innerHTML = `<div class="modal-mask" data-shell="modal-close"><div class="modal about" role="dialog" aria-modal="true">
      <div class="about-head">
        <span class="brand-mark">${FI.icon('sparkles')}</span>
        <div><h3>${th('about.title')}</h3><p class="tip">${th('about.license')}</p></div>
        <button class="shell-ico" data-shell="modal-close" aria-label="${esc(t('common.close'))}">${FI.icon('close')}</button>
      </div>
      <p>${th('about.desc')}</p>
      <a class="about-repo" href="${REPO}" target="_blank" rel="noopener noreferrer">
        ${FI.icon('github')}<span>${th('about.repo')}</span><em>${REPO.replace('https://', '')}</em>${FI.icon('external')}</a>
      <div class="pref-group">
        <div class="pref-title">${th('about.download.title')}</div>
        <div class="about-links">
          <a class="btn sm" href="data/words.csv" download>${FI.icon('download')}<span>${th('about.download.words', { n: words })}</span></a>
          <a class="btn sm" href="data/sentences.csv" download>${FI.icon('download')}<span>${th('about.download.sentences', { n: sentences })}</span></a>
          <a class="btn sm" href="app/data.js" download>${FI.icon('download')}<span>${th('about.download.pack')}</span></a>
        </div>
      </div>
      <p class="tip">${th('about.credits')}</p>
      <div class="actions">
        <a class="btn primary" href="${REPO}" target="_blank" rel="noopener noreferrer">${FI.icon('external')}<span>${th('about.open')}</span></a>
        <button class="btn ghost" data-shell="modal-close">${th('common.close')}</button>
      </div>
    </div></div>`
  }
  function closeAbout() { els.modalRoot.innerHTML = '' }

  /* ── intro: daily splash + feature tour ──────────────────── */
  const TOUR_STEPS = 5

  function introOpen(html) {
    els.introRoot.innerHTML = html
    els.introRoot.hidden = false
    document.body.classList.add('intro-open')
  }
  function introClose() {
    clearTimeout(intro?.timer)
    els.introRoot.innerHTML = ''
    els.introRoot.hidden = true
    document.body.classList.remove('intro-open')
    intro = null
  }

  function splashHTML() {
    return `<div class="intro splash" data-intro="splash" role="dialog" aria-modal="true" aria-label="Finnish Learn">
      <div class="splash-scene" aria-hidden="true"></div>
      <div class="splash-aurora" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="splash-body">
        <span class="brand-mark big">${FI.icon('sparkles')}</span>
        <h1>Finnish Learn</h1>
        <p class="splash-tag">${th('intro.splash.tagline')}</p>
        <p class="splash-sub">${th('intro.splash.sub')}</p>
      </div>
      <p class="splash-tap">${th('intro.splash.tap')}</p>
    </div>`
  }

  function levelCardsHTML() {
    const levels = window.FI_DATA?.groups?.levels ?? []
    return FI.CEFR.map((l) => {
      const info = levels.find((x) => x.level === l)
      const on = l === intro.level
      return `<button class="lvcard${on ? ' on' : ''}" data-intro="level" data-level="${l}" aria-pressed="${on}">
        <b>${l}</b>
        <span>${th('intro.level.words', { n: info?.wordCount ?? 0 })}</span>
        <small>${th('level.' + l + '.desc')}</small>
      </button>`
    }).join('')
  }

  function tourHTML() {
    const step = intro.step
    const dots = Array.from({ length: TOUR_STEPS + 1 }, (_, i) =>
      `<i class="${i === step ? 'on' : ''}"></i>`).join('')
    const isLevel = step >= TOUR_STEPS
    const art = isLevel ? `<div class="lvgrid">${levelCardsHTML()}</div>` : (hooks.tourArt?.(step) ?? '')
    const title = isLevel ? t('intro.level.title') : t(`intro.step${step + 1}.title`)
    const desc = isLevel ? t('intro.level.desc') : t(`intro.step${step + 1}.desc`)
    return `<div class="intro tour" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="tour-top">
        <span class="brand-mark">${FI.icon('sparkles')}</span>
        <div class="dots">${dots}</div>
        <button class="btn sm ghost" data-intro="skip">${th('intro.skip')}</button>
      </div>
      <div class="tour-art${isLevel ? ' wide' : ''}">${art}</div>
      <div class="tour-copy"><h2>${esc(title)}</h2><p>${esc(desc)}</p></div>
      <div class="tour-foot">
        <button class="btn ghost" data-intro="back" ${step === 0 ? 'disabled' : ''}>${FI.icon('arrowLeft')}<span>${th('intro.back')}</span></button>
        ${isLevel
          ? `<button class="btn primary lg" data-intro="start">${th('intro.start')}${FI.icon('arrowRight')}</button>`
          : `<button class="btn primary lg" data-intro="next">${th('intro.next')}${FI.icon('arrowRight')}</button>`}
      </div>
    </div>`
  }

  function paintIntro() {
    if (!intro) return
    introOpen(intro.kind === 'splash' ? splashHTML() : tourHTML())
  }

  function startSplash(next) {
    intro = { kind: 'splash', step: 0, level: pref().targetLevel, timer: null, next }
    paintIntro()
    // The splash is decorative: it also leaves by itself so a learner who
    // never taps is not stuck on it.
    intro.timer = setTimeout(() => { if (intro?.kind === 'splash') finishSplash() }, 3200)
  }
  function finishSplash() {
    const next = intro?.next
    clearTimeout(intro?.timer)
    if (next) next()
    else startTour()
  }

  function startTour() {
    intro = { kind: 'tour', step: 0, level: pref().targetLevel, timer: null }
    paintIntro()
  }

  function finishIntro() {
    const level = intro?.level ?? pref().targetLevel
    introClose()
    hooks.setLevel(level)
    hooks.onboarded()
    hooks.navigate('today')
  }

  function onIntroClick(e) {
    const el = e.target.closest('[data-intro]')
    if (!el || !intro) return
    const act = el.dataset.intro
    if (act === 'splash') { finishSplash(); return }
    if (act === 'skip') { finishIntro(); return }
    if (act === 'next') { intro.step = Math.min(intro.step + 1, TOUR_STEPS); paintIntro(); return }
    if (act === 'back') { intro.step = Math.max(intro.step - 1, 0); paintIntro(); return }
    if (act === 'level') { intro.level = el.dataset.level; paintIntro(); return }
    if (act === 'start') { finishIntro(); return }
  }

  function onIntroKey(e) {
    if (!intro) return
    if (intro.kind === 'splash') {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); finishSplash() }
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault()
      if (intro.step >= TOUR_STEPS) finishIntro(); else { intro.step++; paintIntro() }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault(); intro.step = Math.max(intro.step - 1, 0); paintIntro()
    } else if (e.key === 'Escape') { e.preventDefault(); finishIntro() }
  }

  /* ── events ──────────────────────────────────────────────── */
  function bind() {
    const onTopClick = (e) => {
      const el = e.target.closest('[data-shell]')
      if (!el) return
      const act = el.dataset.shell
      if (act === 'tab') {
        FI.Sfx?.play('tab')
        hooks.navigate(el.dataset.tab)
      } else if (act === 'bgm') {
        FI.Sfx?.play('tap')
        cycleBgm()
      } else if (act === 'theme') {
        const cur = FI.THEMES.includes(pref().theme) ? pref().theme : 'light'
        const next = FI.THEMES[(FI.THEMES.indexOf(cur) + 1) % FI.THEMES.length]
        hooks.setPref('theme', next)
      } else if (act === 'github') {
        FI.Sfx?.play('tap')
        showAbout()
      } else if (act === 'pick') {
        pickWord(el.dataset.id)
      } else if (act === 'all') {
        const q = ui.q
        closePop()
        els.q.blur()
        hooks.searchAll(q)
      } else if (act === 'modal-close') {
        if (e.target === el || el.tagName === 'BUTTON') closeAbout()
      }
    }
    els.top.addEventListener('click', onTopClick)
    els.bar.addEventListener('click', onTopClick)
    els.modalRoot.addEventListener('click', onTopClick)
    els.q.addEventListener('input', onSearchInput)
    els.q.addEventListener('keydown', onSearchKey)
    els.q.addEventListener('focus', () => { if (els.q.value.trim()) { onSearchInput() } })
    // Close on outside click, but only after the click had a chance to land
    // on a candidate (mousedown fires first, click second).
    document.addEventListener('mousedown', (e) => {
      if (ui.open && !els.top.contains(e.target)) closePop()
    })
    els.introRoot.addEventListener('click', onIntroClick)
    document.addEventListener('keydown', (e) => {
      if (intro) { onIntroKey(e); return }
      if (els.modalRoot.firstChild && e.key === 'Escape') closeAbout()
    })
  }

  /* ── public API ──────────────────────────────────────────── */
  FI.Shell = {
    TABS,
    init(h) {
      hooks = h
      build()
      bind()
      sync()
      return FI.Shell
    },
    sync,
    setActive(tab) { ui.active = tab; sync() },
    setMode(mode) { ui.mode = mode === 'focus' ? 'focus' : 'browse'; sync() },
    isIntroOpen() { return Boolean(intro) },
    closeIntro: introClose,
    startTour,
    /** Play the splash (when enabled and not shown today), then the tour on a
        first run. Test harnesses set FI_SKIP_INTRO / FI_FAST_TEST. */
    maybeIntro() {
      if (window.FI_SKIP_INTRO || window.FI_FAST_TEST || window.FI_TEST_FIXED_ITEMS) return false
      const s = state()
      const day = FI.Streak.localDay()
      const wantSplash = s.preferences.splash !== false && s.splashDay !== day
      if (!wantSplash && s.onboarded) return false
      if (wantSplash) {
        s.splashDay = day
        hooks.persist()
        startSplash(() => { if (!s.onboarded) startTour(); else introClose() })
        return true
      }
      startTour()
      return true
    },
    /** Replay from "Me": the splash first, then the whole tour. */
    replayIntro() { startSplash(() => startTour()) },
    showAbout,
    closeAbout,
    isAboutOpen() { return Boolean(els?.modalRoot.firstChild) },
    searchWords,
    /** The focus bar (practice / games) reuses the exact same track cycle as
        the top-bar music icon, so one behaviour covers both places. */
    cycleBgm,
    bgmTitle: () => t('shell.bgm.title', { name: pref().bgm ? trackName(pref().bgmTrack) : t('shell.bgm.muted') }),
    isBgmOn: () => pref().bgm === true,
  }
})()
