/* Review games. Pure, deterministic question builders — no DOM and no state.
   Every game serves exactly five rounds and every answer pool has four
   options, matching the main practice flow. Loaded after grouping.js / i18n.js
   and before store.js / main.js so both the domain tests and the browser get
   the same builders. */
(function () {
  const FI = (window.FI = window.FI || {})

  FI.GAMES = ['memory', 'soundPic', 'sentencePuzzle', 'paradigm', 'flashcard']

  FI.GAME_META = {
    memory: {
      zh: { name: '记忆翻牌', desc: '五组词卡翻面配对，词与图或释义一一对应' },
      en: { name: 'Memory match', desc: 'Flip five pairs: word with picture or meaning' },
      variants: ['pic', 'meaning'],
    },
    soundPic: {
      zh: { name: '听音寻图', desc: '听发音，从四张配图中选出正确的一张' },
      en: { name: 'Sound & picture', desc: 'Hear a word and pick the right one of four pictures' },
      variants: [],
    },
    sentencePuzzle: {
      zh: { name: '句子拼图', desc: '把例句词块重新排成通顺的句子' },
      en: { name: 'Sentence puzzle', desc: 'Put the shuffled chunks back into a real sentence' },
      variants: [],
    },
    paradigm: {
      zh: { name: '变格转盘', desc: '转出格或人称，选出正确的词形' },
      en: { name: 'Paradigm wheel', desc: 'Spin a case or person and choose the right form' },
      variants: ['case', 'verb'],
    },
    flashcard: {
      zh: { name: '单词卡', desc: '先看后翻，自己判断认识还是再看看；错词优先出现' },
      en: { name: 'Flashcards', desc: 'Recall first, then flip and rate each card; shaky items come first' },
      variants: ['word', 'sentence'],
    },
  }

  const VARIANT_NAME = {
    memory: {
      pic: { zh: '词 ↔ 图', en: 'Word ↔ picture' },
      meaning: { zh: '词 ↔ 释义', en: 'Word ↔ meaning' },
    },
    paradigm: {
      case: { zh: '名词格', en: 'Noun cases' },
      verb: { zh: '动词变位', en: 'Verb forms' },
    },
    flashcard: {
      word: { zh: '词卡', en: 'Word cards' },
      sentence: { zh: '句卡', en: 'Sentence cards' },
    },
  }

  FI.gameName = function (game, lang) {
    return FI.GAME_META[game]?.[lang === 'en' ? 'en' : 'zh']?.name ?? game
  }
  FI.gameDesc = function (game, lang) {
    return FI.GAME_META[game]?.[lang === 'en' ? 'en' : 'zh']?.desc ?? ''
  }
  FI.gameVariants = function (game) { return FI.GAME_META[game]?.variants ?? [] }
  FI.gameVariantName = function (game, variant, lang) {
    const v = VARIANT_NAME[game]?.[variant]
    return v ? v[lang === 'en' ? 'en' : 'zh'] : (variant ?? '')
  }
  FI.gameKey = function (game, variant) { return `${game}:${variant || 'main'}` }

  /** Content currently stops at B1. A level with fewer than five matching
      items falls back to the whole bank so a game is always playable. */
  function pool(level, pack, kind) {
    const all = kind === 'word' ? pack.words : pack.sentences
    const same = all.filter((x) => x.cefr === level)
    return same.length >= 5 ? same : all
  }
  FI.gamePool = function (level, pack, kind) { return pool(level, pack, kind) }

  function pickIds(items, seed, n) {
    return FI.shuffle(items.map((x) => x.id), seed >>> 0).slice(0, n)
  }
  function wordInfo(w) {
    return {
      id: w.id,
      label: w.lemma,
      ipa: w.ipa,
      zh: w.senses[0].zh,
      en: w.senses[0].en,
      image: w.senses[0].image,
      audioFile: FI.itemAudio(w),
    }
  }
  function uniqueByText(list) {
    const seen = new Set()
    return list.filter((x) => {
      const key = String(x.text ?? '').toLocaleLowerCase('fi').trim()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  /* ── memory: ten cards, five word cards + five partner cards ──── */
  FI.buildMemoryGame = function (opts) {
    const { level, seed, variant = 'pic', pack } = opts
    const usable = pool(level, pack, 'word').filter((w) => w.senses[0]?.image?.path)
    const items = pickIds(usable, seed, 5).map((id) => wordInfo(usable.find((w) => w.id === id)))
    const cards = []
    for (const item of items) {
      cards.push({ id: item.id, side: 'word', label: item.label, sub: item.ipa })
      if (variant === 'pic') {
        cards.push({ id: item.id, side: 'picture', image: item.image, label: item.label })
      } else {
        cards.push({ id: item.id, side: 'meaning', zh: item.zh, en: item.en, label: item.label })
      }
    }
    return { game: 'memory', variant, items, cards: FI.shuffle(cards, (seed + 31) >>> 0) }
  }

  /* ── sound → picture: audio prompt, four picture + meaning cards ── */
  FI.buildSoundPicGame = function (opts) {
    const { level, seed, pack } = opts
    const usable = pool(level, pack, 'word').filter((w) => w.senses[0]?.image?.path)
    const ids = pickIds(usable, seed, 5)
    const questions = ids.map((itemId, i) => {
      const target = wordInfo(usable.find((w) => w.id === itemId))
      const others = FI.shuffle(usable.filter((w) => w.id !== itemId), (seed + i * 7919) >>> 0)
        .slice(0, 3).map(wordInfo)
      return {
        itemId,
        audioText: target.label,
        audioFile: target.audioFile,
        meaning: { zh: target.zh, en: target.en },
        options: FI.shuffle([target, ...others], (seed + i * 104729 + 17) >>> 0)
          .map((o) => ({ id: o.id, image: o.image, zh: o.zh, en: o.en })),
      }
    })
    return { game: 'soundPic', questions }
  }

  /* ── sentence puzzle: only the 151 curated sentences are used ──── */
  FI.buildSentencePuzzleGame = function (opts) {
    const { level, seed, pack } = opts
    const usable = pool(level, pack, 'sentence')
      .filter((s) => { const n = s.fiText.trim().split(/\s+/).length; return n >= 3 && n <= 9 })
    const questions = pickIds(usable, seed, 5).map((id, i) => {
      const s = usable.find((x) => x.id === id)
      const chunks = s.fiText.trim().split(/\s+/)
      return {
        itemId: id,
        text: s.fiText,
        chunks: FI.shuffle(chunks.map((text, at) => ({ text, at })), (seed + i * 7919) >>> 0),
        zh: s.zhText,
        en: s.enText,
        audioFile: FI.itemAudio(s),
      }
    })
    return { game: 'sentencePuzzle', questions }
  }

  const VERB_FORMS = [
    { key: 'present1sg', zh: '现在时 单数第一人称', en: 'Present, 1st person singular' },
    { key: 'past3sg', zh: '过去时 单数第三人称', en: 'Past, 3rd person singular' },
    { key: 'nutParticiple', zh: 'nut 分词', en: 'Nut participle' },
  ]

  /* ── paradigm wheel: four forms, one correct ──────────────────── */
  FI.buildParadigmGame = function (opts) {
    const { level, seed, variant = 'case', pack } = opts
    if (variant === 'verb') {
      const verbForms = (w) => [
        ...VERB_FORMS.map((f) => ({ text: String(w.verb?.[f.key] ?? ''), label: f })),
        { text: w.lemma, label: { zh: '动词原形', en: 'Infinitive' } },
      ]
      const usable = pool(level, pack, 'word').filter((w) =>
        w.pos === 'verb' && VERB_FORMS.every((f) => w.verb?.[f.key]) &&
        uniqueByText(verbForms(w)).length >= 4)
      const questions = pickIds(usable, seed, 5).map((id, i) => {
        const w = usable.find((x) => x.id === id)
        const info = wordInfo(w)
        const clean = uniqueByText(verbForms(w))
        const target = clean[(seed + i) % clean.length]
        const distractors = FI.shuffle(clean.filter((f) => f !== target), (seed + i * 7919) >>> 0).slice(0, 3)
        return {
          itemId: id,
          label: info.label,
          meaning: { zh: info.zh, en: info.en },
          prompt: target.label,
          options: FI.shuffle([target, ...distractors], (seed + i * 104729 + 17) >>> 0)
            .map((f) => ({ text: f.text, correct: f === target })),
        }
      })
      return { game: 'paradigm', variant, questions }
    }
    const formsOf = (w) => uniqueByText((w.nominal?.caseForms ?? []).map((f) => ({
      text: f.form,
      label: { zh: f.label, en: f.label },
    })))
    // Imported paradigms can contain '—' placeholders for unreviewed
    // cases. uniqueByText drops duplicates but a single '—' would still
    // leave too few real options, so filter those words out entirely.
    const usable = pool(level, pack, 'word').filter((w) =>
      ['noun', 'adjective'].includes(w.pos) && formsOf(w).length >= 4 &&
      formsOf(w).every((f) => f.text !== '—'))
    const questions = pickIds(usable, seed, 5).map((id, i) => {
      const w = usable.find((x) => x.id === id)
      const info = wordInfo(w)
      const forms = formsOf(w)
      const target = forms[(seed + i) % forms.length]
      const distractors = FI.shuffle(forms.filter((f) => f !== target), (seed + i * 7919) >>> 0).slice(0, 3)
      return {
        itemId: id,
        label: info.label,
        meaning: { zh: info.zh, en: info.en },
        prompt: target.label,
        options: FI.shuffle([target, ...distractors], (seed + i * 104729 + 17) >>> 0)
          .map((f) => ({ text: f.text, correct: f === target })),
      }
    })
    return { game: 'paradigm', variant, questions }
  }

  /* ── flashcards: five self-rated cards, mistake book first ──────
     Unlike the graded games these carry no right/wrong options. The front
     asks for recall; the back reveals the gloss (and an example for words).
     `mistakeIds` comes from the caller so the shared mistake book can seed
     the deck without this builder touching any browser state.            */
  FI.buildFlashcards = function (opts) {
    const { level, seed, variant = 'word', pack, mistakeIds = [] } = opts
    const kind = variant === 'sentence' ? 'sentence' : 'word'
    const all = pool(level, pack, kind)
    const byId = new Map(all.map((x) => [x.id, x]))
    const priority = [...new Set(mistakeIds)].filter((id) => byId.has(id))
    const rest = all.map((x) => x.id).filter((id) => !priority.includes(id))
    const ids = [
      ...FI.shuffle(priority, seed >>> 0),
      ...FI.shuffle(rest, seed >>> 0),
    ].slice(0, 5)
    const cards = ids.map((id, i) => {
      const item = byId.get(id)
      if (kind === 'word') {
        const info = wordInfo(item)
        return {
          itemId: id, kind: 'word', label: info.label, ipa: info.ipa,
          meaning: { zh: info.zh, en: info.en }, image: info.image,
          audioText: info.label, audioFile: info.audioFile,
          example: item.example ?? null, seed: (seed + i) >>> 0,
        }
      }
      return {
        itemId: id, kind: 'sentence', label: item.fiText,
        meaning: { zh: item.zhText, en: item.enText },
        audioText: item.fiText, audioFile: FI.itemAudio(item),
        example: null, seed: (seed + i) >>> 0,
      }
    })
    return { game: 'flashcard', variant, cards }
  }

  FI.buildGame = function (game, opts) {
    if (game === 'memory') return FI.buildMemoryGame(opts)
    if (game === 'soundPic') return FI.buildSoundPicGame(opts)
    if (game === 'sentencePuzzle') return FI.buildSentencePuzzleGame(opts)
    if (game === 'paradigm') return FI.buildParadigmGame(opts)
    if (game === 'flashcard') return FI.buildFlashcards(opts)
    throw new Error(`unknown game: ${game}`)
  }
})()
