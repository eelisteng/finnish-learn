/* Optional background music — five gentle, melodic pieces.
   No audio files, no network, no licence: every note is rendered live by the
   Web Audio API from the recipes in FI.BGM_TRACKS (app/grouping.js). Each
   piece walks a four-bar chord progression, plays it as a soft arpeggio over
   a warm pad, and lets a sparse melody float on top.

   The same engine drives a live AudioContext and an OfflineAudioContext
   (FI.Bgm.renderOffline), so the tests can measure loudness and peaks.

   Default OFF. Browsers block autoplay, so a suspended context is resumed on
   the first real user gesture. One AudioContext is reused for the page
   lifetime; switching tracks only rebuilds the graph. */
(function () {
  const FI = (window.FI = window.FI || {})
  const Ctor = window.AudioContext || window.webkitAudioContext
  const OffCtor = window.OfflineAudioContext || window.webkitOfflineAudioContext
  const HZ = (midi) => 440 * Math.pow(2, (midi - 69) / 12)
  const PREVIEW_MS = 12000
  const STEPS = 8 // eighth notes in one 4/4 bar
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

  /* Instrument definitions. Partials are [frequency ratio, level, decay
     scale]: higher partials are quieter and die away faster, which is what
     makes a pluck sound round instead of buzzy. */
  const TIMBRES = {
    piano: {
      attack: 0.014, tone: 2600, detune: 3,
      partials: [[1, 1, 1], [2, 0.30, 0.72], [3, 0.11, 0.5], [4, 0.04, 0.36]],
    },
    bell: {
      attack: 0.005, tone: 5200, detune: 1,
      partials: [[1, 1, 1], [2, 0.34, 0.8], [3, 0.16, 0.55], [4.2, 0.07, 0.4]],
    },
    kalimba: {
      attack: 0.007, tone: 3400, detune: 2,
      partials: [[1, 1, 1], [2, 0.22, 0.6], [5, 0.05, 0.28]],
    },
    flute: {
      attack: 0.11, tone: 3000, detune: 0, sustain: true, vibrato: 4.6,
      partials: [[1, 1, 1], [2, 0.14, 1], [3, 0.04, 1]],
    },
  }

  /* A decaying-noise impulse response gives the "room". The tail is darkened
     with a one-pole low-pass so the reverb stays soft instead of hissy. */
  function impulse(ctx, seconds) {
    const rate = ctx.sampleRate
    const len = Math.max(1, Math.floor(rate * seconds))
    const buf = ctx.createBuffer(2, len, rate)
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch)
      let lp = 0
      for (let i = 0; i < len; i++) {
        const n = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2)
        lp += (n - lp) * 0.32
        data[i] = lp
      }
    }
    return buf
  }

  function buildGraph(ctx, track, vol = 1) {
    const g = { nodes: [] }
    g.master = ctx.createGain()
    g.master.gain.value = 0.0001
    // The learner-facing volume lives on its own node after the master, so
    // moving the slider never fights the fade-in ramp scheduled on master.
    g.vol = ctx.createGain()
    g.vol.gain.value = vol
    g.master.connect(g.vol)
    g.vol.connect(ctx.destination)

    // A gentle compressor keeps stacked notes from ever spiking.
    g.comp = ctx.createDynamicsCompressor()
    g.comp.threshold.value = -22
    g.comp.knee.value = 14
    g.comp.ratio.value = 3
    g.comp.attack.value = 0.02
    g.comp.release.value = 0.3
    g.comp.connect(g.master)

    g.filter = ctx.createBiquadFilter()
    g.filter.type = 'lowpass'
    g.filter.frequency.value = track.cutoff
    g.filter.Q.value = 0.3
    g.filter.connect(g.comp)

    g.dry = ctx.createGain()
    g.dry.gain.value = 1 - track.reverb * 0.4
    g.dry.connect(g.filter)

    g.wet = ctx.createGain()
    g.wet.gain.value = track.reverb
    g.verb = ctx.createConvolver()
    g.verb.buffer = impulse(ctx, 2.2 + track.reverb * 3)
    g.wet.connect(g.verb)
    g.verb.connect(g.filter)
    return g
  }

  function route(ctx, eng, node, pan) {
    let tail = node
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner()
      p.pan.value = clamp(pan, -1, 1)
      node.connect(p)
      tail = p
    }
    tail.connect(eng.g.dry)
    tail.connect(eng.g.wet)
    return tail
  }

  /* One plucked or sustained note. */
  function note(eng, kind, midi, at, dur, vel, pan) {
    const { ctx } = eng
    const T = TIMBRES[kind] ?? TIMBRES.piano
    const freq = HZ(midi)
    const out = ctx.createGain()
    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = Math.min(T.tone, eng.track.cutoff * 1.2)
    tone.Q.value = 0.2
    out.connect(tone)
    route(ctx, eng, tone, pan)
    const stopAt = at + dur + 0.12
    T.partials.forEach(([ratio, level, decay], i) => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq * ratio
      if (T.detune) osc.detune.value = (Math.random() * 2 - 1) * T.detune
      const g = ctx.createGain()
      const peak = Math.max(0.0002, vel * level)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.linearRampToValueAtTime(peak, at + T.attack)
      if (T.sustain) {
        const hold = Math.max(0.1, dur - T.attack - 0.5)
        g.gain.setValueAtTime(peak, at + T.attack + hold)
        g.gain.linearRampToValueAtTime(0.0001, at + T.attack + hold + 0.5)
      } else {
        g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(T.attack + 0.05, dur * decay))
      }
      osc.connect(g)
      g.connect(out)
      osc.start(at)
      osc.stop(stopAt)
      eng.g.nodes.push(osc)
      if (T.vibrato && i === 0) {
        const lfo = ctx.createOscillator()
        lfo.frequency.value = T.vibrato
        const depth = ctx.createGain()
        depth.gain.value = 5 // cents
        lfo.connect(depth)
        depth.connect(osc.detune)
        lfo.start(at + 0.18)
        lfo.stop(stopAt)
        eng.g.nodes.push(lfo)
      }
    })
  }

  /* The sustained chord underneath: slow attack, long release, very low
     level. Sine + a little triangle keeps it warm and never nasal. */
  function padNote(eng, midi, at, dur, vel, pan) {
    const { ctx } = eng
    const out = ctx.createGain()
    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 900
    tone.Q.value = 0.2
    out.connect(tone)
    route(ctx, eng, tone, pan)
    const attack = Math.min(1.4, dur * 0.4)
    const holdEnd = at + Math.max(attack, dur - 0.2)
    out.gain.setValueAtTime(0.0001, at)
    out.gain.linearRampToValueAtTime(vel, at + attack)
    out.gain.setValueAtTime(vel, holdEnd)
    out.gain.linearRampToValueAtTime(0.0001, holdEnd + 1.8)
    const stopAt = holdEnd + 1.9
    ;[['sine', 1, 0.6], ['triangle', 1.003, 0.3]].forEach(([type, ratio, level]) => {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = HZ(midi) * ratio
      const g = ctx.createGain()
      g.gain.value = level
      osc.connect(g)
      g.connect(out)
      osc.start(at)
      osc.stop(stopAt)
      eng.g.nodes.push(osc)
    })
  }

  /** 'i' or 'i+' (one octave up) → [chord index, extra octaves]. */
  function parseStep(v) {
    if (v === null || v === undefined) return null
    if (typeof v === 'number') return [v, 0]
    const m = /^(\d+)(\+?)$/.exec(String(v))
    return m ? [Number(m[1]), m[2] ? 1 : 0] : null
  }

  function scheduleBar(eng, bar, at) {
    const t = eng.track
    const chord = t.chords[bar % t.chords.length]
    const stepSec = eng.barSec / STEPS
    if (t.pad > 0) {
      chord.forEach((off, i) => padNote(eng, t.key + off, at, eng.barSec + 0.6,
        t.pad * (i === 0 ? 1 : 0.8), (i % 2 ? 1 : -1) * t.pan * 0.5))
    }
    t.pattern.forEach((raw, i) => {
      const step = parseStep(raw)
      if (!step) return
      const midi = t.key + chord[step[0] % chord.length] + (t.octave ?? 0) + step[1] * 12
      // Downbeat strongest, off-beats softer, plus a little human variation.
      const accent = i === 0 ? 1 : i % 2 === 0 ? 0.82 : 0.7
      const vel = t.gain * accent * (0.88 + Math.random() * 0.24)
      const when = Math.max(at, at + i * stepSec + (Math.random() * 2 - 1) * 0.012)
      note(eng, t.timbre, midi, when, t.ring, vel, (i % 2 ? 1 : -1) * t.pan)
    })
    if (t.lead > 0 && Math.random() < t.lead) {
      const base = t.key + (t.octave ?? 0) + 12
      const tones = chord.map((off) => base + off)
      tones.push(base + chord[0] + 2) // an added ninth for colour
      const midi = tones[Math.floor(Math.random() * tones.length)]
      const when = at + (2 + Math.floor(Math.random() * 4)) * stepSec
      note(eng, t.leadTimbre ?? t.timbre, midi, when, t.ring * 1.15, t.gain * 0.8, -t.pan * 0.6)
    }
  }

  function createEngine(ctx, track, vol = 1) {
    return { ctx, track, g: buildGraph(ctx, track, vol), bar: 0, barSec: (60 / track.bpm) * 4, nextAt: 0 }
  }

  /* ── live playback ───────────────────────────────────────── */
  let ctx = null
  let eng = null
  let timer = null
  let running = false
  let currentId = FI.DEFAULT_BGM_TRACK ?? 'mist'
  let previewState = null
  let unlockAttached = false
  /* Slider position 0-100. The amplitude curve is slightly steeper than
     linear so the quiet half of the slider is still audible, while 100 stays
     exactly the level the recipes were tuned at. */
  let volumePct = FI.DEFAULT_BGM_VOLUME ?? 100
  const volumeGain = (pct) => Math.pow(Math.max(0, Math.min(100, pct)) / 100, 1.6)

  function setVolume(pct) {
    volumePct = FI.sanitizeVolume ? FI.sanitizeVolume(pct) : Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))
    if (!ctx || !eng) return volumePct
    try {
      eng.g.vol.gain.cancelScheduledValues(ctx.currentTime)
      eng.g.vol.gain.setTargetAtTime(volumeGain(volumePct), ctx.currentTime, 0.05)
    } catch { /* ignore */ }
    return volumePct
  }

  function unlock() {
    if (unlockAttached) return
    unlockAttached = true
    const resume = () => {
      try { ctx?.resume() } catch { /* ignore */ }
      document.removeEventListener('pointerdown', resume)
      document.removeEventListener('keydown', resume)
      unlockAttached = false
    }
    document.addEventListener('pointerdown', resume)
    document.addEventListener('keydown', resume)
  }

  function ensureCtx() {
    if (!Ctor) return null
    if (!ctx) {
      try { ctx = new Ctor() } catch { return null }
    }
    if (ctx.state === 'suspended') {
      try { ctx.resume() } catch { /* ignore */ }
      unlock()
    }
    return ctx
  }

  /* Look-ahead scheduling: notes are queued against the audio clock, so a
     busy main thread cannot make the music stutter. */
  function schedule() {
    if (!running || !ctx || !eng) return
    const horizon = ctx.currentTime + 1.2
    while (eng.nextAt < horizon) {
      scheduleBar(eng, eng.bar++, eng.nextAt)
      eng.nextAt += eng.barSec
    }
  }

  function teardown() {
    if (timer) { clearInterval(timer); timer = null }
    running = false
    const e = eng
    eng = null
    if (!e || !ctx) return
    const now = ctx.currentTime
    try {
      e.g.master.gain.cancelScheduledValues(now)
      e.g.master.gain.setTargetAtTime(0.0001, now, 0.08)
    } catch { /* ignore */ }
    setTimeout(() => {
      for (const node of e.g.nodes) { try { node.stop() } catch { /* already stopped */ } }
      for (const node of [e.g.dry, e.g.wet, e.g.verb, e.g.filter, e.g.comp, e.g.master, e.g.vol]) {
        try { node?.disconnect() } catch { /* ignore */ }
      }
    }, 400)
  }

  function begin(id) {
    const track = FI.bgmTrack(id)
    if (!ensureCtx()) return false
    try {
      eng = createEngine(ctx, track, volumeGain(volumePct))
      const now = ctx.currentTime
      eng.g.master.gain.setValueAtTime(0.0001, now)
      eng.g.master.gain.linearRampToValueAtTime(track.master, now + 2.4)
      eng.nextAt = now + 0.1
      currentId = track.id
      running = true
      schedule()
      timer = setInterval(schedule, 220)
      return true
    } catch {
      teardown()
      return false
    }
  }

  function cancelPreview() {
    if (!previewState) return
    clearTimeout(previewState.timer)
    previewState = null
  }

  /** Audition a track for 12s. It never changes the saved preference: when
      it ends, the previous track (or silence) is restored automatically. */
  function preview(id, onEnd) {
    const wanted = FI.bgmTrack(id).id
    if (previewState && previewState.id === wanted) { endPreview(); return }
    if (!previewState) {
      previewState = { id: wanted, savedId: currentId, wasOn: running, timer: null, onEnd: null }
    }
    previewState.id = wanted
    if (typeof onEnd === 'function') previewState.onEnd = onEnd
    teardown()
    begin(wanted)
    clearTimeout(previewState.timer)
    previewState.timer = setTimeout(endPreview, PREVIEW_MS)
  }

  function endPreview() {
    if (!previewState) return
    const p = previewState
    clearTimeout(p.timer)
    previewState = null
    teardown()
    if (p.wasOn) begin(p.savedId)
    else currentId = p.savedId
    try { p.onEnd?.() } catch { /* ignore */ }
  }

  function start(id) {
    cancelPreview()
    const wanted = FI.bgmTrack(id ?? currentId).id
    if (running && wanted === currentId) return true
    teardown()
    return begin(wanted)
  }

  function stop() {
    cancelPreview()
    teardown()
  }

  function setTrack(id) {
    const wanted = FI.bgmTrack(id).id
    if (previewState) return
    if (running && wanted !== currentId) { teardown(); begin(wanted) }
    else currentId = wanted
  }

  /** Render a track without playing it, then report peak and RMS. Used by
      the tests to prove no recipe clips or drifts into silence. It always
      renders at full volume so the measurements describe the recipe itself,
      not whatever the slider happens to be set to. */
  async function renderOffline(id, seconds = 24, sampleRate = 44100) {
    if (!OffCtor) return null
    const track = FI.bgmTrack(id)
    const off = new OffCtor(2, Math.ceil(sampleRate * seconds), sampleRate)
    const e = createEngine(off, track, 1)
    e.g.master.gain.setValueAtTime(track.master, 0)
    let at = 0.05
    while (at < seconds - 1) {
      scheduleBar(e, e.bar++, at)
      at += e.barSec
    }
    const buf = await off.startRendering()
    const skip = Math.floor(sampleRate * 3) // ignore the fade-in
    let peak = 0
    let sum = 0
    let n = 0
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const data = buf.getChannelData(ch)
      for (let i = skip; i < data.length; i++) {
        const v = Math.abs(data[i])
        if (v > peak) peak = v
        sum += v * v
        n++
      }
    }
    return { id: track.id, seconds, peak, rms: Math.sqrt(sum / Math.max(1, n)), buffer: buf }
  }

  FI.Bgm = {
    available: Boolean(Ctor),
    start,
    stop,
    setTrack,
    setVolume,
    getVolume: () => volumePct,
    volumeGain,
    preview,
    endPreview,
    renderOffline,
    isOn: () => running,
    isPreviewing: () => Boolean(previewState),
    previewTrack: () => previewState?.id ?? null,
    currentTrack: () => currentId,
  }
})()
