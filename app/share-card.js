/* 1080x1440 share card for a completed group.
 *
 * Drawn from embedded data-URL thumbnails so the canvas stays readable when
 * index.html is opened directly from file://. No network, no external fonts.
 */
(function () {
  const FI = (window.FI = window.FI || {})
  const W = 1080
  const H = 1440
  const C = {
    bg: '#F4F7FB',
    card: '#FFFFFF',
    ink: '#142033',
    muted: '#64748B',
    blue: '#2563EB',
    blueSoft: '#E8F0FE',
    amber: '#D97706',
    line: '#DCE5F0',
  }
  const FONT = "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + h, rr)
    ctx.arcTo(x + w, y + h, x, y + h, rr)
    ctx.arcTo(x, y + h, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
  }

  function fitSize(ctx, text, maxWidth, size, min, weight) {
    let s = size
    while (s > min) {
      ctx.font = `${weight} ${s}px ${FONT}`
      if (ctx.measureText(text).width <= maxWidth) break
      s -= 2
    }
    return s
  }

  function centered(ctx, text, x, y, maxWidth, size, min, weight, color) {
    fitSize(ctx, text, maxWidth, size, min, weight)
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.fillText(text, x, y)
    ctx.textAlign = 'left'
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return }
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = src
    })
  }

  function sparkle(ctx, x, y, size, color) {
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = color
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(2, size / 12)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(0, -size * 0.42)
    ctx.lineTo(size * 0.12, -size * 0.12)
    ctx.lineTo(size * 0.42, 0)
    ctx.lineTo(size * 0.12, size * 0.12)
    ctx.lineTo(0, size * 0.42)
    ctx.lineTo(-size * 0.12, size * 0.12)
    ctx.lineTo(-size * 0.42, 0)
    ctx.lineTo(-size * 0.12, -size * 0.12)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.arc(size * 0.36, size * 0.36, size * 0.05, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  function speechBubble(ctx, x, y, size, color) {
    ctx.save()
    ctx.translate(x, y)
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(3, size / 18)
    ctx.lineJoin = 'round'
    roundRect(ctx, -size * 0.34, -size * 0.3, size * 0.68, size * 0.5, size * 0.12)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-size * 0.12, size * 0.2)
    ctx.lineTo(-size * 0.22, size * 0.34)
    ctx.lineTo(size * 0.02, size * 0.2)
    ctx.stroke()
    ctx.restore()
  }

  function statCard(ctx, x, y, w, h, label, value, accent) {
    roundRect(ctx, x, y, w, h, 20)
    ctx.fillStyle = C.bg
    ctx.fill()
    ctx.fillStyle = C.muted
    ctx.font = `400 20px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(label, x + w / 2, y + 38)
    fitSize(ctx, value, w - 28, 44, 26, '500')
    ctx.fillStyle = accent
    ctx.fillText(value, x + w / 2, y + 96)
    ctx.textAlign = 'left'
  }

  async function build(data, tr) {
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext && canvas.getContext('2d')
    if (!ctx) return null
    const say = (key, vars) => (typeof tr === 'function' ? tr(key, vars) : key)

    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, W, H)
    roundRect(ctx, 36, 36, W - 72, H - 72, 34)
    ctx.fillStyle = C.card
    ctx.fill()
    ctx.strokeStyle = C.line
    ctx.lineWidth = 2
    ctx.stroke()

    // Group heading.
    ctx.fillStyle = C.muted
    ctx.font = `400 22px ${FONT}`
    ctx.fillText(`${data.level} · ${data.kindLabel} · ${data.groupId}`, 82, 118)
    fitSize(ctx, data.title, W - 164, 46, 28, '500')
    ctx.fillStyle = C.ink
    ctx.fillText(data.title, 82, 186)
    ctx.fillStyle = C.muted
    ctx.font = `400 22px ${FONT}`
    ctx.fillText(data.date, 82, 232)
    ctx.beginPath()
    ctx.moveTo(82, 264)
    ctx.lineTo(W - 82, 264)
    ctx.strokeStyle = C.line
    ctx.stroke()

    // Two centered rows: 3 + 2 larger illustrations.
    const size = 180
    const gap = 42
    const rows = [data.items.slice(0, 3), data.items.slice(3, 5)]
    const tops = [306, 596]
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (!row.length) continue
      const total = row.length * size + (row.length - 1) * gap
      const start = (W - total) / 2
      const y = tops[r]
      for (let i = 0; i < row.length; i++) {
        const item = row[i]
        const x = start + i * (size + gap)
        roundRect(ctx, x, y, size, size, 22)
        ctx.fillStyle = C.blueSoft
        ctx.fill()
        const img = await loadImage(item.imageSrc)
        if (img) {
          ctx.save()
          roundRect(ctx, x, y, size, size, 22)
          ctx.clip()
          const scale = Math.max(size / img.width, size / img.height)
          const dw = img.width * scale
          const dh = img.height * scale
          ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh)
          ctx.restore()
        } else if (data.kind === 'sentence') {
          ctx.save()
          ctx.fillStyle = C.blue
          speechBubble(ctx, x + size / 2, y + size / 2, size * 0.72, C.blue)
          ctx.restore()
        } else {
          ctx.fillStyle = C.blue
          sparkle(ctx, x + size / 2, y + size / 2, size * 0.55, C.blue)
        }
        centered(ctx, item.label, x + size / 2, y + size + 36, size + 32, 27, 17, '500', C.ink)
        centered(ctx, item.meaning, x + size / 2, y + size + 70, size + 32, 19, 14, '400', C.muted)
      }
    }

    // Summary numbers: one overall accuracy, no per-word scores.
    const y = 910
    const w = 290
    statCard(ctx, 75, y, w, 140, say('share.accuracy'),
      data.accuracy == null ? say('share.notScored') : `${Math.round(data.accuracy)}%`, C.amber)
    statCard(ctx, 395, y, w, 140, say('share.streak'), say('share.days', { n: data.streak }), C.blue)
    statCard(ctx, 715, y, w, 140, say('share.total'), say('share.days', { n: data.totalDays }), C.blue)

    // Footer: logo, slogan and the illustration attribution.
    ctx.beginPath()
    ctx.moveTo(82, 1252)
    ctx.lineTo(W - 82, 1252)
    ctx.strokeStyle = C.line
    ctx.stroke()
    roundRect(ctx, 82, 1290, 56, 56, 16)
    ctx.fillStyle = C.blueSoft
    ctx.fill()
    sparkle(ctx, 110, 1318, 34, C.blue)
    ctx.fillStyle = C.ink
    ctx.font = `500 26px ${FONT}`
    ctx.fillText('Finnish Learn', 156, 1314)
    ctx.fillStyle = C.muted
    ctx.font = `400 19px ${FONT}`
    ctx.fillText(say('brand.subtitle'), 156, 1346)
    ctx.textAlign = 'right'
    ctx.fillStyle = C.muted
    ctx.font = `400 17px ${FONT}`
    ctx.fillText(say('share.attribution'), W - 82, 1315)
    ctx.fillText(say('share.offline'), W - 82, 1344)
    ctx.textAlign = 'left'

    return { canvas, dataUrl: canvas.toDataURL('image/png') }
  }

  function fileName(data) {
    const id = String(data.groupId || 'group').replace(/[^a-zA-Z0-9_-]+/g, '-')
    const day = String(data.date || '').replace(/[^0-9-]+/g, '')
    return `finnish-learn-${id}-${day}.png`
  }

  FI.ShareCard = {
    available: Boolean(document.createElement('canvas').getContext),
    width: W,
    height: H,
    build,
    fileName,
  }
})()
