// 홈페이지에서 움직이는 팔레트. 아이패드 앱의 원형 도구(apple/NoteApp/Pen/Wheel.swift)와 같은 색, 크기, 용수철 값을 쓴다.
// 종이를 꾹 누르면 그 자리에서 펼쳐지고, 종이에 그으면 필기가 된다. 만지기 전에는 펜이 한 번 시범을 보인다.
{
  const { icons, families, ring, tones, bright } = paletteData
  const stage = document.querySelector('#stage'), [inkCanvas, top] = stage.querySelectorAll('canvas')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const p3 = CSS.supports('color', 'color(display-p3 1 1 1)'), ink = inkCanvas.getContext('2d', { colorSpace: p3 ? 'display-p3' : 'srgb', willReadFrequently: true }), g = top.getContext('2d', { colorSpace: p3 ? 'display-p3' : 'srgb' })

  // MARK: 색과 도형

  const rgb = x => [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255), light = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
  const css = (c, a = 1) => p3 ? `color(display-p3 ${c.map(v => v.toFixed(4)).join(' ')} / ${a})` : `rgb(${c.map(v => Math.round(v * 255)).join(' ')} / ${a})`
  const slate = [0.13, 0.155, 0.175], slateLight = [0.275, 0.325, 0.365], black = [0.08, 0.08, 0.08], white = [1, 1, 1], same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.002)
  const lifted = c => { const l = light(c); if (l >= 0.45) return c; const t = (0.45 - l) / (1 - l); return c.map(v => v + (1 - v) * t) }
  const fromHSL = (h, s, l) => [0, 8, 4].map(n => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) })
  function toHSL([r, g, b]) {
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2
    if (d < 1e-4) return [0, 0, l]
    return [(hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6, d / (1 - Math.abs(2 * l - 1)), l]
  }
  const rad = d => d * Math.PI / 180, at = (r, a) => [r * Math.cos(rad(a)), r * Math.sin(rad(a))], turn = d => (d % 360 + 360) % 360, clamp = (v, a, b) => Math.min(Math.max(v, a), b)
  const polar = (x, y) => [Math.hypot(x, y), turn(Math.atan2(y, x) * 180 / Math.PI)]
  const wedge = (r0, r1, a0, a1) => { const p = new Path2D(); p.arc(0, 0, r1, rad(a0), rad(a1)); p.arc(0, 0, r0, rad(a1), rad(a0), true); p.closePath(); return p }

  /** 시작 모습(0)에서 제자리(1)로 오는 용수철. 앱이 쓰는 CASpringAnimation과 같은 식이다. */
  function spring(t, stiffness, damping) {
    if (t <= 0) return 0
    const z = damping / 2, w = Math.sqrt(stiffness - z * z)
    return 1 - Math.exp(-z * t) * (Math.cos(w * t) + z / w * Math.sin(w * t))
  }
  const appear = t => clamp(t / 0.09, 0, 1), easeIn = t => t * t * (1.6 - 0.6 * t)

  // MARK: 그림

  const pictures = {}
  /** 원래 그림의 검은색이나 흰색을 다른 색으로 바꾼 그림 */
  function picture(name, x, y, size, color) {
    const key = name + (color ? css(color) : '')
    let i = pictures[key]
    if (!i) {
      const hex = color && '#' + color.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('')
      i = pictures[key] = new Image()
      i.onload = () => draw()
      i.src = 'data:image/svg+xml,' + encodeURIComponent((color ? icons[name].replace(/#(000000|FFFFFF)/g, hex) : icons[name]).replace('width="32" height="32"', 'width="128" height="128"'))
    }
    if (i.complete && i.naturalWidth) g.drawImage(i, x - size / 2, y - size / 2, size, size)
  }
  function text(s, x, y, size, color, weight = 700) {
    g.font = `${weight} ${size}px -apple-system, "Segoe UI", Roboto, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = css(color); g.fillText(s, x, y + size * 0.04)
  }

  // MARK: 도구

  const kinds = ['monoline', 'pen', 'fountainPen', 'reed', 'pencil', 'marker', 'crayon', 'watercolor', 'erase', 'eraseStroke', 'lasso']
  const inks = { monoline: [0.5, 20, 2], pen: [0.9, 25.7, 2.7], fountainPen: [1.5, 20, 3.6], reed: [2, 30, 6], pencil: [2.4, 16, 2.4], marker: [6, 60, 21], crayon: [6, 60, 14], watercolor: [10, 80, 40] }
  const range = tool => inks[tool] ?? (tool === 'erase' ? [4, 100, 24] : null), slot = (tool, color = black) => ({ tool, color, width: range(tool)?.[2] ?? 2, opacity: 1 })
  const slots = [slot('pen', [0.13, 0.30, 0.60]), slot('monoline'), slot('pencil'), slot('marker', [0.97, 0.85, 0.25]), slot('watercolor', [0.36, 0.66, 0.80]), slot('erase'), slot('lasso'), slot(null)]
  let current = 0, favorites = [], recents = []
  const now = () => slots[current], short = w => w >= 10 ? String(Math.round(w)) : w.toFixed(1)
  const widthAt = t => { const r = range(now().tool); return r ? r[0] * (r[1] / r[0]) ** clamp(t, 0, 1) : now().width }, widthPlace = () => { const r = range(now().tool); return r ? Math.log(now().width / r[0]) / Math.log(r[1] / r[0]) : 0 }
  const opacities = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1]

  // MARK: 크기

  let W = 0, H = 0, d = 1, k = 1
  function measure() {
    const w = stage.clientWidth, h = stage.clientHeight
    if (!w || (w === W && h === H && d === Math.min(devicePixelRatio, 2.5))) return
    // 크기가 바뀌면 그려 둔 것도 가운데를 따라 옮긴다.
    if (W) for (const s of [...strokes, ...undone.flat()]) if (s.points) for (const p of s.points) { p[0] += (w - W) / 2; p[1] += (h - H) / 2 }
    if (W) { hub.x += (w - W) / 2; hub.y += (h - H) / 2 }
    W = w; H = h; d = Math.min(devicePixelRatio, 2.5); k = clamp(Math.min(W, H) / 1235, 0.56, 0.72)
    for (const c of [inkCanvas, top]) { c.width = Math.round(W * d); c.height = Math.round(H * d) }
    paint(); draw()
  }

  // MARK: 필기

  let strokes = [], undone = [], live = null, picked = null
  const grain = document.createElement('canvas')
  grain.width = grain.height = 96
  {
    const c = grain.getContext('2d'), i = c.createImageData(96, 96)
    let n = 7
    for (let j = 3; j < i.data.length; j += 4) { n = (n * 16807) % 2147483647; i.data[j] = n % 100 < 66 ? 255 : 40 }
    c.putImageData(i, 0, 0)
  }
  const scratch = document.createElement('canvas')
  /** 획의 양쪽 가장자리를 이어 한 덩어리로 칠한다. 겹친 곳이 더 진해지지 않는다. */
  function outline(points) {
    const p = new Path2D(), n = points.length
    if (n < 2 || Math.hypot(points[n - 1][0] - points[0][0], points[n - 1][1] - points[0][1]) < 0.5 && n < 4) { p.arc(points[0][0], points[0][1], points[0][2] / 2, 0, 7); return p }
    for (let i = 0; i < n; i++) {
      const [x, y, w] = points[i]
      p.moveTo(x + w / 2, y); p.arc(x, y, w / 2, 0, 2 * Math.PI)
      if (!i) continue
      const [u, v, m] = points[i - 1], l = Math.hypot(x - u, y - v) || 1, a = (y - v) / l / 2, b = (u - x) / l / 2
      // 원과 같은 방향으로 돌아야 겹친 곳이 비지 않는다.
      p.moveTo(u - a * m, v - b * m); p.lineTo(u + a * m, v + b * m); p.lineTo(x + a * w, y + b * w); p.lineTo(x - a * w, y - b * w); p.closePath()
    }
    return p
  }
  function stroke(c, s) {
    c.save()
    const shape = s.shape ?? outline(s.points)
    if (!s.live) s.shape = shape
    if (s.tool === 'erase') { c.globalCompositeOperation = 'destination-out'; c.fill(shape) }
    else if (s.tool === 'pencil' || s.tool === 'crayon') {
      // 종이의 결이 비치게 칠한다.
      scratch.width = inkCanvas.width; scratch.height = inkCanvas.height
      const t = scratch.getContext('2d', { colorSpace: p3 ? 'display-p3' : 'srgb' })
      t.setTransform(d, 0, 0, d, 0, 0); t.fillStyle = css(s.color); t.fill(shape)
      t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'destination-in'; t.fillStyle = t.createPattern(grain, 'repeat'); t.fillRect(0, 0, scratch.width, scratch.height)
      c.globalAlpha = s.opacity * 0.9; c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(scratch, 0, 0)
    } else {
      const wet = s.tool === 'marker' || s.tool === 'watercolor'
      if (wet) c.globalCompositeOperation = 'multiply'
      c.fillStyle = css(s.color, s.opacity * (s.tool === 'watercolor' ? 0.42 : wet ? 0.8 : 1)); c.fill(shape)
      if (s.tool === 'watercolor') { c.globalAlpha = s.opacity * 0.22; c.lineWidth = 1.5; c.strokeStyle = css(s.color); c.clip(shape); c.stroke(edge(s)) }
    }
    c.restore()
  }
  /** 수채 물감이 마르며 가장자리에 모인 모양 */
  function edge(s) {
    const p = new Path2D(), side = v => s.points.forEach(([x, y, w], i) => { const [a, b] = s.points[Math.max(i - 1, 0)], [u, z] = s.points[Math.min(i + 1, s.points.length - 1)], l = Math.hypot(u - a, z - b) || 1, q = [x - (z - b) / l * v * (w / 2 - 1), y + (u - a) / l * v * (w / 2 - 1)]; i ? p.lineTo(...q) : p.moveTo(...q) })
    side(1); side(-1)
    return p
  }
  function paint() {
    ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, inkCanvas.width, inkCanvas.height); ink.setTransform(d, 0, 0, d, 0, 0)
    for (const s of strokes) stroke(ink, s)
  }
  const keep = () => { undone = []; past.push(before); before = [...strokes]; if (past.length > 60) past.shift() }
  let past = [], before = []
  function undo() { if (!past.length) return; undone.push(strokes); strokes = past.pop(); before = [...strokes]; picked = null; paint(); draw() }
  function redo() { if (!undone.length) return; past.push(strokes); strokes = undone.pop(); before = [...strokes]; picked = null; paint(); draw() }

  const widthScale = () => 1.15
  function begin(x, y) {
    const s = now()
    if (!s.tool) { current = 0; return begin(x, y) }
    live = { tool: s.tool, color: s.color, opacity: s.opacity, base: s.width * widthScale(), live: true, points: [], speed: 0 }
    extend(x, y)
  }
  function extend(x, y) {
    const s = live, n = s.points.length, last = s.points[n - 1]
    let w = s.base
    if (last) {
      const far = Math.hypot(x - last[0], y - last[1]), a = Math.atan2(y - last[1], x - last[0])
      if (far < 1.2) return
      s.speed = s.speed * 0.8 + far * 0.2
      if (s.tool === 'pen') w *= clamp(1.35 - s.speed / 26, 0.6, 1.35)
      if (s.tool === 'fountainPen') w *= 0.45 + 0.85 * Math.abs(Math.sin(a + 0.75))
      if (s.tool === 'reed') w *= 0.25 + 0.95 * Math.abs(Math.sin(a + 0.75))
      w = last[2] + (w - last[2]) * 0.35
      // 사이를 부드럽게 잇는다.
      const before = s.points[n - 2] ?? last, steps = Math.min(Math.ceil(far / 3), 24)
      const m0 = [(last[0] - before[0]) / 2, (last[1] - before[1]) / 2], grow = Math.min(1, far / (Math.hypot(...m0) * 2 || 1))
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, h = t * t * (3 - 2 * t), q = t * (1 - t) * (1 - t) * grow
        s.points.push([last[0] + (x - last[0]) * h + m0[0] * q, last[1] + (y - last[1]) * h + m0[1] * q, last[2] + (w - last[2]) * t])
      }
    } else s.points.push([x, y, s.tool === 'pen' ? w * 0.8 : w])
    if (s.tool === 'erase') { ink.setTransform(d, 0, 0, d, 0, 0); stroke(ink, { ...s, shape: null, points: s.points.slice(Math.max(0, n - 1)) }) }
    if (s.tool === 'eraseStroke') {
      const left = strokes.filter(o => !o.points.some(p => Math.hypot(p[0] - x, p[1] - y) < p[2] / 2 + 7))
      if (left.length !== strokes.length) { strokes = left; s.hit = true; paint() }
    }
  }
  function finish() {
    const s = live
    live = null
    if (!s) return
    if (s.tool === 'eraseStroke') { if (s.hit) keep(); draw(); return }
    if (s.tool === 'lasso') { enclose(s.points); draw(); return }
    delete s.live
    strokes.push(s); keep()
    if (s.tool !== 'erase') { ink.setTransform(d, 0, 0, d, 0, 0); stroke(ink, s) }
    draw()
  }
  /** 올가미 안에 거의 들어온 획을 고른다. */
  function enclose(points) {
    const p = new Path2D()
    points.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0)
    const inside = strokes.filter(s => s.tool !== 'erase' && s.points.filter(q => g.isPointInPath(p, q[0], q[1])).length > s.points.length * 0.6)
    g.restore()
    picked = inside.length ? inside : null
  }
  const box = () => { const p = picked.flatMap(s => s.points), x = p.map(q => q[0]), y = p.map(q => q[1]); return [Math.min(...x) - 14, Math.min(...y) - 14, Math.max(...x) + 14, Math.max(...y) + 14] }
  function carry(dx, dy) { const moved = new Map(picked.map(s => [s, { ...s, shape: null, points: s.points.map(q => [q[0] + dx, q[1] + dy, q[2]]) }])); strokes = strokes.map(s => moved.get(s) ?? s); picked = [...moved.values()]; paint() }

  // MARK: 팔레트의 상태

  const hub = { x: 0, y: 0, open: false, mode: 'slots', at: -9, gone: -9 }
  const disk = { open: false, wanted: false, panel: 'chart', at: -9, gone: -9, turn: 0, buttonsAt: -9 }
  const clock = () => performance.now() / 1000
  const base = 326, thick = 30.8, step = 5.0704
  const cells = [], lines = [], grays = [], brights = []
  const cell = (r0, r1, a0, a1, color) => { const c = { r0, r1, a0, a1, a: (a0 + a1) / 2, color, path: wedge(r0, r1, a0, a1), fill: css(color) }; return c }
  for (const [, start, count] of families) for (let i = 0; i < count; i++) {
    const c = (start + i) % ring.length, a = 1.5 + step * c, line = { a: a + step / 2, cells: ring[c].map((x, j) => cell(base + thick * j, base + thick * (j + 1), a, a + step, rgb(x))) }
    lines.push(line); cells.push(...line.cells)
  }
  for (const [, a, list] of tones) list.forEach((x, i) => grays.push(cell(286, 317, a + 7.45 * i, a + 7.45 * (i + 1), rgb(x))))
  for (const [a, c] of [...bright.map((x, i) => [-67.5 + 10.2 * i, rgb(x)]), [-79.7, white], [-89.9, black]]) brights.push(cell(244, 276, a, a + 10.2, c))
  brights.sort((a, b) => turn(a.a + 110) - turn(b.a + 110))
  cells.push(...grays, ...brights)
  let own = []
  function buildOwn() { own = [...favorites, ...recents].slice(0, 22).map((c, i) => { const a = -104 - 10.2 * i - (i >= favorites.length && favorites.length ? 4 : 0), z = cell(244, 276, a, a + 10.2, c); z.star = i < favorites.length; return z }) }

  function setColor(c, slide) {
    const s = now()
    s.color = c
    if (!slide) { recents = [c, ...recents.filter(x => !same(x, c))].filter(x => !favorites.some(y => same(x, y)) && !cells.some(z => z.r0 === 244 && same(z.color, x))).slice(0, 8); buildOwn() }
    draw()
  }
  const inside = (x, y) => { const m = 122 * k; return [clamp(x, m, Math.max(W - m, m)), clamp(y, m, Math.max(H - m, m))] }
  function toggle(x, y) {
    if (hub.open) return close(true)
    picked = null
    ;[hub.x, hub.y] = inside(x, y)
    Object.assign(hub, { open: true, mode: 'slots', at: clock(), gone: -9 })
    if (disk.wanted) unfold()
    tell(); run()
  }
  function close(animated) {
    if (!hub.open) return
    const t = animated ? clock() : -9
    hub.open = false; hub.gone = t; hub.mode = 'slots'
    if (disk.open) { disk.open = false; disk.gone = t }
    spin = 0
    tell(); run()
  }
  function unfold() { Object.assign(disk, { open: true, at: clock(), buttonsAt: clock(), gone: -9 }); run() }
  function fold() { disk.open = false; disk.gone = clock(); spin = 0; run() }

  /** 화면 안에 들어오는 가장 긴 각도 범위 */
  function arc(radius) {
    const ok = Array.from({ length: 360 }, (_, a) => { const [x, y] = at(radius * k, a); return hub.x + x > 8 && hub.y + y > 8 && hub.x + x < W - 8 && hub.y + y < H - 8 })
    if (!ok.includes(false)) return [0, 360]
    let best = [0, 0], start = 0, n = 0
    for (let i = 0; i < 720; i++) if (ok[i % 360]) { if (!n) start = i; n++; if (n > best[1] && n <= 360) best = [start, n] } else n = 0
    return [best[0] % 360, best[1]]
  }
  const buttonNames = ['w-star', 'w-chart', 'w-hsl', 'w-rgb', 'w-pick']
  function buttonPlaces() { const [s, n] = arc(200), m = n >= 359 ? 180 : s + n / 2; return buttonNames.map((name, i) => [name, ...at(172, m + (i - 2) * 25)]) }

  // MARK: 가운데 원형 도구 그리기

  const count = () => hub.mode === 'tools' ? 12 : 10, span = () => 360 / count(), middle = i => hub.mode === 'tools' ? -90 + i * 30 : -126 + i * 36
  function along(a, r, body) { const [x, y] = at(r, a); g.save(); g.translate(x, y); g.rotate(rad(a + (Math.sin(rad(a)) > 0.01 ? -90 : 90))); body(); g.restore() }
  const looks = { monoline: [2.2], pen: [3], fountainPen: [3.4], reed: [5], pencil: [4], marker: [7], crayon: [7], watercolor: [10] }
  function wave(tool, color) {
    const [w] = looks[tool]
    g.beginPath()
    for (let i = 0; i <= 20; i++) { const t = i / 20, x = -11 + t * 22, y = Math.sin(t * 7) * 5; i ? g.lineTo(x, y) : g.moveTo(x, y) }
    g.strokeStyle = css(color, tool === 'watercolor' ? 0.75 : tool === 'pencil' || tool === 'crayon' ? 0.8 : 1); g.lineWidth = w; g.lineCap = tool === 'marker' || tool === 'reed' ? 'butt' : 'round'; g.lineJoin = 'round'
    if (tool === 'pencil' || tool === 'crayon') g.setLineDash([1.6, 0.7])
    g.stroke(); g.setLineDash([])
  }
  function tool(name, color, x, y, size, front) { picture(`t-${name}-tip`, x, y, size, inks[name] ? color : [0.93, 0.55, 0.5]); picture(`t-${name}`, x, y, size, front) }
  function piece(i) {
    const a = middle(i), m = hub.mode, s = now(), t = m === 'slots' && i < 8 ? slots[i].tool : null
    if (m !== 'tools' && i >= 8) {
      const [x, y] = at(80, a)
      g.beginPath(); g.arc(x, y, 17, 0, 7); g.fillStyle = css(white, 0.9); g.fill()
      picture(i === 8 ? 'w-redo' : 'w-undo', x, y, 23, slate)
      return
    }
    const chosen = m === 'slots' ? i === current : m === 'tools' ? kinds[i] === slots[hub.slot].tool : m === 'widths' ? Math.abs(widthAt(i / 7) - s.width) < 0.06 : opacities[i] === s.opacity
    const color = t && inks[t] ? slots[i].color : [0.62, 0.72, 0.76], p = wedge(58, chosen ? 108 : 100, a - span() / 2 + 0.5, a + span() / 2 - 0.5)
    g.fillStyle = css(chosen ? color : slate); g.fill(p)
    if (chosen) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(p) }
    const front = chosen ? light(color) > 0.55 ? black : white : white, [x, y] = at(m === 'tools' ? 81 : 80, a)
    if (m === 'slots') {
      if (!t) return picture('w-plus', x, y, 24, front)
      along(a, 75, () => inks[t] ? wave(t, chosen ? front : lifted(color)) : tool(t, color, 0, 0, t === 'lasso' ? 27 : 25, front))
      if (range(t)) along(a, 92, () => text(short(slots[i].width), 0, 0, 11, front))
    } else if (m === 'tools') i < 11 ? tool(kinds[i], lifted(slots[hub.slot].color), x, y, 32, front) : picture('w-clear', x, y, 28, front)
    else if (m === 'widths') { const [u, v] = at(74, a); g.beginPath(); g.arc(u, v, (3 + 19 * i / 7) / 2, 0, 7); g.fillStyle = css(front); g.fill(); along(a, 92, () => text(short(widthAt(i / 7)), 0, 0, 11, front)) }
    else text(Math.round(opacities[i] * 100) + '%', x, y, 13, front)
  }
  function disc() {
    const s = now()
    g.beginPath(); g.arc(0, 0, 60, 0, 7); g.fillStyle = css(slateLight); g.fill()
    g.strokeStyle = 'rgb(255 255 255 / .18)'; g.lineWidth = 1
    for (const a of [205, 335, 90]) { g.beginPath(); g.moveTo(...at(26, a)); g.lineTo(...at(57, a)); g.stroke() }
    if (range(s.tool)) { picture('w-width', 0, -48, 15, white); text(short(s.width), 0, -31, 14, white) }
    if (inks[s.tool]) { picture('w-opacity', 36, 12, 15); text(Math.round(s.opacity * 100) + '%', 29, 30, 12, white) }
    if (s.tool) tool(s.tool, lifted(s.color), -31, 23, 27, white)
    g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fillStyle = css(s.color); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke()
  }
  /** 가운데 도구 아래에 깔리는 부드러운 그림자 */
  function shade(alpha) {
    const r = g.createRadialGradient(0, 4, 84, 0, 4, 116)
    r.addColorStop(0, `rgb(0 0 0 / ${0.3 * alpha})`); r.addColorStop(0.5, `rgb(0 0 0 / ${0.1 * alpha})`); r.addColorStop(1, 'rgb(0 0 0 / 0)')
    g.fillStyle = r; g.beginPath(); g.moveTo(0, 4); g.arc(0, 4, 116, rad(-146), rad(146)); g.closePath(); g.fill()
  }
  function drawHub(t) {
    const out = (t - hub.gone) / 0.17
    if (!hub.open && out >= 1) return false
    g.save(); g.translate(hub.x, hub.y); g.scale(k, k)
    if (!hub.open) { const e = easeIn(clamp(out, 0, 1)); g.globalAlpha = 1 - e; g.scale(1 - 0.55 * e, 1 - 0.55 * e) }
    const since = still.matches ? 9 : t - hub.at, whole = g.globalAlpha
    if (still.matches && hub.open) g.globalAlpha = clamp((t - hub.at) / 0.15, 0, 1)
    if (hub.open && since < 1) shade(clamp(since / 0.5, 0, 1)); else shade(1)
    for (let i = 0; i < count(); i++) {
      const u = since - 0.03 - i * 0.022
      if (hub.open && u <= 0) continue
      const p = hub.open && u < 1 ? spring(u, 300, 21) : 1
      g.save()
      if (p !== 1) { g.globalAlpha = appear(u); g.rotate(-1.3 * (1 - p)); g.scale(0.3 + 0.7 * p, 0.3 + 0.7 * p) }
      piece(i); g.restore()
    }
    const p = hub.open && since < 1 ? spring(since, 300, 20) : 1
    if (p !== 1) { g.globalAlpha = appear(since) * whole; g.scale(0.1 + 0.9 * p, 0.1 + 0.9 * p) }
    disc()
    g.restore()
    return hub.open ? t - hub.at < 1.05 : true
  }

  // MARK: 색상환 그리기

  const near = (s, a) => { const x = turn(a - s); return x > 180 ? x - 360 : x }
  function fillCell(c) { g.fillStyle = c.fill; g.fill(c.path); g.strokeStyle = 'rgb(0 0 0 / .14)'; g.lineWidth = 0.5; g.stroke(c.path) }
  function drawChart(u) {
    const first = -90 - disk.turn, bottom = first + 180, moving = u < 1.6
    g.rotate(rad(disk.turn))
    for (const l of lines) {
      const far = near(first, l.a), late = Math.abs(far) / 180
      if (moving && u < 0.05) continue
      g.save()
      if (moving) { g.globalAlpha *= appear(u - 0.05); g.rotate(rad(-far * (1 - spring(u - 0.05 - late * 0.05, 150, 20)))) }
      const [cx, cy] = at(1, l.a)
      // 안쪽에 겹쳐 있던 칸이 바깥으로 밀려 나온다.
      l.cells.forEach((c, i) => {
        const back = moving && i ? i * thick * (1 - spring(u - 0.16 - late * 0.14 - i * 0.026, 330, 21)) : 0
        if (back) g.translate(-back * cx, -back * cy)
        fillCell(c)
        if (back) g.translate(back * cx, back * cy)
      })
      g.restore()
    }
    for (const c of grays) {
      if (moving && u < 0.1) break
      g.save()
      if (moving) { g.globalAlpha *= appear(u - 0.1); g.rotate(rad(-near(bottom, c.a) * (1 - spring(u - 0.1, 140, 20)))) }
      fillCell(c); g.restore()
    }
    ;[...brights, ...own].forEach((c, i) => {
      const v = u - 0.26 - i * 0.02
      if (moving && v <= 0) return
      g.save()
      if (moving) { const s = 0.1 + 0.9 * spring(v, 380, 19), [x, y] = at(260, c.a); g.globalAlpha *= appear(v); g.translate(x, y); g.scale(s, s); g.translate(-x, -y) }
      fillCell(c)
      if (c.star !== undefined) { const [x, y] = at(260, c.a); g.translate(x, y); g.rotate(rad(c.a - 90)); g.globalAlpha *= 0.75; const f = light(c.color) > 0.42 ? black : white; c.star ? text('★', 0, 0, 13, f) : picture('w-recent', 0, 0, 17, f) }
      g.restore()
    })
    if (u > 0.62) {
      g.save(); g.globalAlpha *= clamp((u - 0.62) / 0.15, 0, 1); g.strokeStyle = '#fff'; g.lineWidth = 4; g.shadowColor = 'rgb(0 0 0 / .7)'; g.shadowBlur = 4 * d; g.lineJoin = 'round'
      for (const c of [...cells, ...own]) if (same(c.color, now().color)) g.stroke(wedge(c.r0 + 1.5, c.r1 - 1.5, c.a0 + 0.3, c.a1 - 0.3))
      g.restore()
    }
  }
  const bands = [[244, 280], [292, 328], [340, 376]]
  let hsl = [0, 0, 0]
  const barArc = () => { const [s, n] = arc(330); return n >= 359 ? [200, 320] : [s + 4, Math.max(n - 8, 40)] }
  const barColor = (i, t) => disk.panel === 'hsl' ? i === 0 ? fromHSL(t, 1, 0.5) : i === 1 ? fromHSL(hsl[0], t, hsl[2]) : fromHSL(hsl[0], hsl[1], t) : now().color.map((v, j) => j === i ? t : v)
  function drawBars(u) {
    const [s, n] = barArc(), parts = 120, values = disk.panel === 'hsl' ? hsl : now().color
    bands.forEach(([r0, r1], i) => {
      for (let j = 0; j < parts; j++) {
        const v = u - i * 0.05 - j * 0.0022
        if (v <= 0) break
        g.save(); g.globalAlpha *= appear(v); const z = 0.72 + 0.28 * (v < 1.2 ? spring(v, 300, 20) : 1); g.scale(z, z)
        g.fillStyle = css(barColor(i, (j + 0.5) / parts)); g.fill(wedge(r0, r1, s + n / parts * j, s + n / parts * (j + 1) + 0.15)); g.restore()
      }
      if (u > 0.5) { g.strokeStyle = css(slate); g.lineWidth = 1.5; g.stroke(wedge(r0, r1, s, s + n)) }
      const v = u - 0.3 - i * 0.06
      if (v <= 0) return
      const c = barColor(i, values[i]), [x, y] = at((r0 + r1) / 2, s + n * values[i])
      g.save(); g.translate(x, y); const z = v < 1.2 ? 0.01 + 0.99 * spring(v, 380, 18) : 1; g.scale(z, z)
      g.beginPath(); g.arc(0, 0, 21, 0, 7); g.fillStyle = css(c); g.shadowColor = 'rgb(0 0 0 / .5)'; g.shadowBlur = 4 * d; g.fill(); g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke()
      text((disk.panel === 'hsl' ? 'HSL' : 'RGB')[i] + Math.round(values[i] * (disk.panel === 'rgb' ? 255 : i ? 100 : 360)), 0, 0, 11, light(c) > 0.55 ? black : white); g.restore()
    })
  }
  function drawDisk(t) {
    const out = (t - disk.gone) / 0.17
    if (!disk.open && out >= 1) return false
    const e = disk.open ? 0 : easeIn(clamp(out, 0, 1)), u = still.matches || !disk.open ? 9 : t - disk.at
    g.save(); g.translate(hub.x, hub.y); g.scale(k, k)
    g.globalAlpha = still.matches && disk.open ? clamp((t - disk.at) / 0.15, 0, 1) : 1 - e
    g.save(); g.rotate(-0.5 * e); g.scale(1 - 0.55 * e, 1 - 0.55 * e)
    disk.panel === 'chart' ? drawChart(u) : drawBars(u)
    g.restore()
    const kept = favorites.some(c => same(c, now().color))
    buttonPlaces().forEach(([name, x, y], i) => {
      const v = t - disk.buttonsAt - 0.1 - i * 0.035
      if (disk.open && !still.matches && v <= 0) return
      const p = !disk.open ? 1 - e * 0.7 : still.matches || v > 0.7 ? 1 : spring(v, 412, 27.6), z = !disk.open ? 1 - 0.55 * e : 0.3 + 0.7 * p
      const on = name === 'w-' + disk.panel
      g.save(); if (disk.open && !still.matches) g.globalAlpha *= clamp(v / 0.2, 0, 1)
      g.translate(x * p, y * p); g.scale(z, z)
      g.beginPath(); g.arc(0, 0, 27, 0, 7); g.fillStyle = css(on ? slateLight : slate); g.fill()
      if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, 25.75, 0, 7); g.stroke() }
      picture(name === 'w-star' && kept ? 'w-star-on' : name, 0, 0, 32); g.restore()
    })
    g.restore()
    return disk.open ? t - Math.max(disk.at, disk.buttonsAt) < 1.65 : true
  }

  // MARK: 시범을 보이는 펜

  const ghost = { x: 0, y: 0, lift: 1, squeeze: 0, alpha: 0 }
  function drawGhost() {
    if (ghost.alpha <= 0) return
    const size = clamp(W / 1000, 0.62, 1), tilt = 38
    // 그림자. 펜이 종이에서 떨어질수록 멀어진다.
    g.save(); g.globalAlpha = ghost.alpha * 0.16; g.translate(ghost.x + 6 + ghost.lift * 26, ghost.y + 4 + ghost.lift * 20); g.rotate(rad(tilt + 14)); g.scale(size, size)
    const sh = g.createLinearGradient(-13, 0, 13, 0); sh.addColorStop(0, 'rgb(0 0 0 / 0)'); sh.addColorStop(0.5, '#000'); sh.addColorStop(1, 'rgb(0 0 0 / 0)')
    g.fillStyle = sh; g.beginPath(); g.moveTo(0, 0); g.lineTo(13, -46); g.lineTo(13, -430); g.lineTo(-13, -430); g.lineTo(-13, -46); g.fill(); g.restore()
    g.save(); g.globalAlpha = ghost.alpha; g.translate(ghost.x + ghost.lift * 3, ghost.y - ghost.lift * 12); g.rotate(rad(tilt)); g.scale(size, size)
    const q = ghost.squeeze, w = 11.5, m = w - 2.2 * q
    const body = g.createLinearGradient(-w, 0, w, 0)
    for (const [o, c] of [[0, '#c9ccce'], [0.16, '#f4f5f5'], [0.42, '#ffffff'], [0.72, '#e9ebec'], [1, '#a9aeb2']]) body.addColorStop(o, c)
    g.fillStyle = body; g.beginPath(); g.moveTo(-1.7, -1.5); g.quadraticCurveTo(0, 1.4, 1.7, -1.5); g.lineTo(w - 1, -44); g.quadraticCurveTo(w, -49, w, -56)
    g.bezierCurveTo(w, -78, m, -80, m, -104); g.bezierCurveTo(m, -128, w, -130, w, -152); g.lineTo(w, -452); g.quadraticCurveTo(w, -468, 0, -468); g.quadraticCurveTo(-w, -468, -w, -452); g.lineTo(-w, -152)
    g.bezierCurveTo(-w, -130, -m, -128, -m, -104); g.bezierCurveTo(-m, -80, -w, -78, -w, -56); g.quadraticCurveTo(-w, -49, -w + 1, -44); g.closePath(); g.fill()
    g.strokeStyle = 'rgb(60 70 78 / .35)'; g.lineWidth = 0.8; g.stroke()
    g.beginPath(); g.moveTo(-w + 1.4, -43); g.quadraticCurveTo(0, -39, w - 1.4, -43); g.stroke()
    if (q > 0.02) {
      // 양쪽에서 쥐는 표시
      g.strokeStyle = `rgb(168 46 33 / ${q})`; g.lineWidth = 3; g.lineCap = 'round'
      for (const s of [-1, 1]) for (const j of [0, 1]) { const x = s * (17 + 5 * (1 - q) + j * 8), r = 13 + j * 6; g.beginPath(); g.moveTo(x, -104 - r); g.quadraticCurveTo(x + s * -4.5, -104, x, -104 + r); g.stroke() }
    }
    g.restore()
  }

  // MARK: 그리기 묶음

  let asked = 0
  function frame() {
    asked = 0
    const t = clock()
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, top.width, top.height); g.setTransform(d, 0, 0, d, 0, 0)
    if (live && live.points.length && live.tool !== 'erase' && live.tool !== 'eraseStroke') {
      if (live.tool === 'lasso') dashed(p => live.points.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])))
      else stroke(g, live)
    }
    if (picked) { const [a, b, c, e] = box(); dashed(p => p.rect(a, b, c - a, e - b)) }
    let moving = drawDisk(t)
    moving = drawHub(t) || moving
    if (dropper) { const c = dropper.color; if (c) { g.beginPath(); g.arc(dropper.x, dropper.y - 46, 26, 0, 7); g.fillStyle = css(c); g.shadowColor = 'rgb(0 0 0 / .5)'; g.shadowBlur = 8; g.fill(); g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke() } }
    drawGhost()
    if (moving || demo) run()
  }
  function dashed(body) { g.save(); g.beginPath(); body(g); g.strokeStyle = '#a82e21'; g.lineWidth = 1.6; g.setLineDash([6, 5]); g.stroke(); g.restore() }
  const run = () => { asked ||= requestAnimationFrame(frame) }, draw = run

  // MARK: 누르기

  const part = (x, y) => {
    const [r, a] = polar(x, y)
    if (r > 110) return null
    if (r < 24) return ['color']
    if (r < 60) return [a > 205 && a < 335 ? 'width' : a >= 90 && a <= 205 ? 'name' : 'opacity']
    const i = Math.floor(turn(a - middle(0) + span() / 2) / span()) % count()
    return hub.mode === 'tools' || i < 8 ? ['slot', i] : [i === 8 ? 'redo' : 'undo']
  }
  function tap([name, i]) {
    const s = now(), m = hub.mode
    if (name === 'color') { hub.mode = 'slots'; disk.wanted = !disk.open; disk.open ? fold() : unfold() }
    else if (name === 'undo') undo()
    else if (name === 'redo') redo()
    else if (name === 'width') hub.mode = m === 'widths' || !range(s.tool) ? 'slots' : 'widths'
    else if (name === 'opacity') hub.mode = m === 'opacities' || !inks[s.tool] ? 'slots' : 'opacities'
    else if (name === 'name') { if (m === 'tools') hub.mode = 'slots'; else { hub.mode = 'tools'; hub.slot = current } }
    else if (m === 'slots') { if (slots[i].tool) current = i; else { hub.mode = 'tools'; hub.slot = i } }
    else if (m === 'widths') { s.width = Math.round(widthAt(i / 7) * 10) / 10; hub.mode = 'slots' }
    else if (m === 'opacities') { s.opacity = opacities[i]; hub.mode = 'slots' }
    else {
      const o = slots[hub.slot], t = kinds[i] ?? null
      hub.mode = 'slots'
      if (t) { if (o.tool !== t) { o.width = range(t)?.[2] ?? o.width; o.tool = t }; current = hub.slot } else { o.tool = null; if (current === hub.slot) current = Math.max(0, slots.findIndex(z => z.tool)) }
    }
    draw()
  }
  const cellAt = (r, a) => { const b = a - disk.turn; return [...own, ...cells].find(c => r >= c.r0 && r < c.r1 && turn(b - c.a0) < c.a1 - c.a0) }
  function press(name) {
    if (name === 'w-star') { const c = now().color; favorites = favorites.some(x => same(x, c)) ? favorites.filter(x => !same(x, c)) : [...favorites, c].slice(-10); recents = recents.filter(x => !favorites.some(y => same(x, y))); buildOwn(); return draw() }
    if (name === 'w-pick') { close(true); dropper = { x: 0, y: 0, color: null }; return }
    const panel = name.slice(2)
    if (disk.panel === panel) return
    disk.panel = panel; disk.at = clock(); hsl = toHSL(now().color); run()
  }
  /** 막대를 끄는 자리의 값 */
  function slide(i, a) {
    const [s, n] = barArc(), far = turn(a - s), t = far <= n ? far / n : far < n + (360 - n) / 2 ? 1 : 0
    if (disk.panel === 'hsl') { hsl[i] = i ? t : Math.min(t, 0.999); setColor(fromHSL(...hsl), true) } else setColor(barColor(i, t), true)
  }
  let spin = 0, spun = 0
  function coast(t) {
    if (Math.abs(spin) < 6) { spin = 0; return }
    const dt = Math.min(0.05, (t - spun) / 1000); spun = t
    disk.turn += spin * dt; spin *= 0.03 ** dt; draw(); requestAnimationFrame(coast)
  }

  let hold = null, dropper = null
  const place = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - stage.clientLeft, e.clientY - r.top - stage.clientTop] }
  function sample(x, y) { if (x < 0 || y < 0 || x >= W || y >= H) return null; const [r, v, b, a] = ink.getImageData(Math.floor(x * d), Math.floor(y * d), 1, 1).data; return a < 20 ? [0.99, 0.985, 0.97] : [r, v, b].map(z => (z / 255) * (a / 255) + 1 - a / 255) }

  let finger = null
  stage.addEventListener('pointerdown', e => {
    if (finger || e.button) return
    // 시범을 보는 동안 손가락으로 화면을 넘기는 것은 막지 않는다. 톡 누르거나 꾹 누르면 시범을 멈춘다.
    if (demo && e.pointerType === 'touch') {
      const [x, y] = place(e)
      finger = { id: e.pointerId, x, y, kind: 'watch', moved: false }
      hold = setTimeout(() => { hold = null; finger = null; stopDemo(); if (!hub.open) toggle(x, y) }, 380)
      return
    }
    stopDemo()
    const [x, y] = place(e), u = (x - hub.x) / k, v = (y - hub.y) / k, [r, a] = polar(u, v)
    finger = { id: e.pointerId, x, y, kind: 'pen', moved: false }
    try { stage.setPointerCapture(e.pointerId) } catch {}
    if (dropper) { finger.kind = 'drop'; Object.assign(dropper, { x, y, color: sample(x, y) }); return draw() }
    if (hub.open) {
      const p = part(u, v), b = disk.open && buttonPlaces().find(([, bx, by]) => Math.hypot(u - bx, v - by) < 29)
      if (p) {
        Object.assign(finger, { kind: 'hub', part: p, value: p[0] === 'width' ? widthPlace() : now().opacity })
        if (p[0] === 'slot' && hub.mode === 'slots') hold = setTimeout(() => { hub.mode = 'tools'; hub.slot = p[1]; finger && (finger.part = null); draw() }, 450)
        return
      }
      if (b) return Object.assign(finger, { kind: 'button', name: b[0] })
      if (disk.open && disk.panel !== 'chart' && r < 385) { const i = bands.findIndex(([r0, r1]) => r > r0 - 6 && r <= r1 + 6); Object.assign(finger, { kind: 'bar', bar: i }); if (i >= 0) slide(i, a); return }
      if (disk.open && disk.panel === 'chart' && (r < base + thick || cellAt(r, a))) { spin = 0; return Object.assign(finger, { kind: 'ring', a, turn: disk.turn, last: a, time: e.timeStamp, speed: 0 }) }
      return Object.assign(finger, { kind: 'outside' })
    }
    if (picked) { const [x0, y0, x1, y1] = box(); if (x > x0 && y > y0 && x < x1 && y < y1) return Object.assign(finger, { kind: 'carry', lx: x, ly: y }); picked = null }
    hold = setTimeout(() => { hold = null; live = null; if (finger) finger.kind = 'none'; paint(); toggle(x, y) }, 380)
    begin(x, y); draw()
  })
  stage.addEventListener('pointermove', e => {
    if (dropper && !finger) { const [x, y] = place(e); Object.assign(dropper, { x, y, color: sample(x, y) }); return draw() }
    if (!finger || e.pointerId !== finger.id) return
    const f = finger, [x, y] = place(e), u = (x - hub.x) / k, v = (y - hub.y) / k
    if (!f.moved && Math.hypot(x - f.x, y - f.y) > 6) { f.moved = true; clearTimeout(hold); hold = null }
    if (f.kind === 'watch') return
    if (f.kind === 'drop') Object.assign(dropper, { x, y, color: sample(x, y) })
    else if (f.kind === 'pen') { for (const q of e.getCoalescedEvents?.() ?? [e]) extend(...place(q)); if (!e.getCoalescedEvents?.().length) extend(x, y) }
    else if (f.kind === 'carry') { carry(x - f.lx, y - f.ly); f.lx = x; f.ly = y; f.changed = true }
    else if (!f.moved) return
    // 팔레트 밖에서 쓰기 시작하면 필기를 방해하지 않게 바로 닫는다.
    else if (f.kind === 'outside') { close(false); f.kind = 'pen'; begin(f.x, f.y); extend(x, y) }
    else if (f.kind === 'hub' && f.part) {
      // 위로 끌면 굵어지거나 진해지고, 아래로 끌면 반대가 된다.
      const change = (f.y - y) / 220 / k * 0.8
      if (f.part[0] === 'width' && range(now().tool)) now().width = Math.round(widthAt(f.value + change) * 10) / 10
      if (f.part[0] === 'opacity' && inks[now().tool]) now().opacity = Math.round(clamp(f.value + change, 0.05, 1) * 100) / 100
    } else if (f.kind === 'bar' && f.bar >= 0) slide(f.bar, polar(u, v)[1])
    else if (f.kind === 'ring') {
      const a = polar(u, v)[1], far = near(f.last, a), dt = (e.timeStamp - f.time) / 1000
      f.sum = (f.sum ?? near(f.a, f.last)) + far; disk.turn = f.turn + f.sum
      if (dt > 0) f.speed = 0.6 * far / dt + 0.4 * f.speed
      f.last = a; f.time = e.timeStamp
    }
    draw()
  })
  const end = (e, canceled) => {
    if (!finger || e.pointerId !== finger.id) return
    const f = finger
    finger = null; clearTimeout(hold); hold = null
    if (canceled) { if (live) { live = null; paint() } }
    else if (f.kind === 'watch') { if (!f.moved) stopDemo() }
    else if (f.kind === 'pen') finish()
    else if (f.kind === 'drop') { const c = dropper.color; dropper = null; if (c) setColor(c) }
    else if (f.kind === 'carry') { if (f.changed) keep() }
    else if (f.kind === 'outside') close(true)
    else if (f.kind === 'hub') { if (!f.moved && f.part) tap(f.part) }
    else if (f.kind === 'button') { if (!f.moved) press(f.name) }
    else if (f.kind === 'bar') setColor(now().color)
    else if (f.kind === 'ring') {
      if (!f.moved) { const [r, a] = polar((f.x - hub.x) / k, (f.y - hub.y) / k), c = cellAt(r, a); if (c) setColor(c.color) }
      else if (Math.abs(f.speed) > 25 && e.timeStamp - f.time < 80) { spin = clamp(f.speed, -900, 900); spun = performance.now(); requestAnimationFrame(coast) }
    }
    draw()
  }
  stage.addEventListener('pointerup', e => end(e, false))
  stage.addEventListener('pointercancel', e => end(e, true))
  stage.addEventListener('contextmenu', e => { e.preventDefault(); if (e.pointerType === 'touch' || finger) return; stopDemo(); toggle(...place(e)) })
  // 펜으로 쓸 때는 화면이 밀리지 않게 한다.
  stage.addEventListener('touchstart', e => { if ((hub.open && !demo) || e.touches[0].touchType === 'stylus') e.preventDefault() }, { passive: false })

  // MARK: 단추

  const openButton = document.querySelector('#open'), again = document.querySelector('#again')
  function tell() { openButton.setAttribute('aria-expanded', hub.open); stage.classList.toggle('open', hub.open && !demo) }
  openButton.addEventListener('click', () => { stopDemo(); hub.open ? close(true) : toggle(W / 2, H / 2) })
  again.addEventListener('click', () => { stopDemo(); play() })
  addEventListener('keydown', e => { if (e.key === 'Escape') { if (dropper) { dropper = null; draw() } else if (hub.open) { stopDemo(); close(true) } } })

  // MARK: 시범

  let demo = null
  function stopDemo() { if (!demo) return; demo.stop = true; demo = null; ghost.alpha = 0; if (live) finish(); tell(); draw() }
  /** 바라는 색에 가장 가까운 칸 */
  const closest = color => cells.reduce((best, c) => { const far = Math.hypot(...c.color.map((v, i) => v - color[i])); return far < best[1] ? [c, far] : best }, [null, 9])[0]
  const spot = (c, a = c.a) => { const [x, y] = at((c.r0 + c.r1) / 2 * k, a + disk.turn); return [hub.x + x, hub.y + y] }
  const seen = ([x, y]) => x > 20 && x < W - 20 && y > 20 && y < H - 20
  const flower = (() => {
    // 꽃 한 송이. 가운데가 (0, 0)이고 크기는 1쯤이다.
    const loop = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n))
    const petals = loop(150, t => { const a = t * 2 * Math.PI - 1.2, r = 0.68 + 0.28 * Math.cos(5 * a + 0.5) + 0.03 * Math.sin(3 * a); return [r * Math.cos(a), r * Math.sin(a) * 0.96] })
    const heart = loop(46, t => { const a = t * 13, r = 0.03 + 0.15 * t; return [r * Math.cos(a), r * Math.sin(a)] })
    const stem = loop(40, t => [0.04 + 0.16 * Math.sin(t * 2.6), 0.74 + 1.6 * t])
    const leaf = (x, y, s, dir) => loop(44, t => { const a = t * 2 * Math.PI, u = (1 - Math.cos(a)) / 2, w = Math.sin(a) * 0.17 * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.15)); return [x + dir * (u * 0.8 * s + w * 0.35), y - u * 0.42 * s + w] })
    return { petals, heart, stem, left: leaf(0.17, 1.95, 1, -1), right: leaf(0.21, 1.72, 0.86, 1) }
  })()

  async function play() {
    if (!W) return
    const me = demo = { stop: false }
    const stop = Symbol('그만'), next = () => new Promise((ok, no) => requestAnimationFrame(() => me.stop ? no(stop) : ok()))
    const over = async (seconds, body) => { const s = clock(); let t; do { await next(); t = Math.min(1, (clock() - s) / seconds); body(t) } while (t < 1) }
    const wait = seconds => over(seconds, () => {}), smooth = t => t * t * (3 - 2 * t)
    const go = (x, y, seconds, lift = 1) => { const a = { ...ghost }; return over(seconds, t => { const e = smooth(t); ghost.x = a.x + (x - a.x) * e; ghost.y = a.y + (y - a.y) * e - Math.sin(Math.PI * t) * 10; ghost.lift = a.lift + (lift - a.lift) * e }) }
    const press = async () => { await over(0.09, t => { ghost.lift = 1 - t }); await over(0.11, t => { ghost.lift = t }) }
    const squeeze = async () => { await over(0.13, t => { ghost.squeeze = t }); toggle(ghost.x, ghost.y); await over(0.3, t => { ghost.squeeze = 1 - smooth(t) }) }
    const write = async (points, seconds) => {
      const [x, y] = points[0]
      await go(x, y, 0.45, 0)
      close(false); begin(x, y)
      let i = 1
      await over(seconds, t => { const n = Math.round((points.length - 1) * t); for (; i <= n; i++) { extend(...points[i]); [ghost.x, ghost.y] = points[i] } })
      finish(); await over(0.12, t => { ghost.lift = t })
    }
    /** 색상환을 잡아 휙 돌린다. 놓으면 앱처럼 미끄러지다 멈춘다. */
    const swing = async total => {
      const from = disk.turn, drag = 0.55, coast = 1.35, slow = -Math.log(0.03), hand = total / (1 + 2 / (slow * drag)), side = ghost.y > hub.y + 60 ? 90 : -90
      const grip = a => { const [x, y] = at(342 * k, side - hand * 0.55 + a); return [clamp(hub.x + x, 10, W - 10), clamp(hub.y + y, 10, H - 10)] }
      await go(...grip(0), 0.5, 0)
      // 잡고 점점 빠르게 끈 다음, 놓는 순간의 빠르기로 이어서 돈다.
      await over(drag, t => { disk.turn = from + hand * t * t; [ghost.x, ghost.y] = grip(hand * t * t) })
      const rest = total - hand, [x, y] = [ghost.x, ghost.y], away = Math.sign(total) * (side < 0 ? 1 : -1) * 34
      await over(coast, t => { const e = 1 - Math.exp(-slow * coast * t); disk.turn = from + hand + rest * e / (1 - Math.exp(-slow * coast)); ghost.lift = Math.min(1, t * 6); ghost.x = clamp(x + away * e, 10, W - 10); ghost.y = y + 14 * e })
      disk.turn = from + total
    }
    const pick = async color => {
      const c = closest(color)
      if (!seen(spot(c))) {
        // 좁은 화면에서 색이 밖에 있으면 색상환을 돌려서 데려온다.
        const from = disk.turn, goal = [...Array(72).keys()].map(i => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 5).find(a => { disk.turn = from + a; const ok = seen(spot(c)); disk.turn = from; return ok }) ?? 0
        await swing(goal + Math.sign(goal) * 8)
      }
      await go(...spot(c), 0.55); await press(); setColor(c.color); await wait(0.45)
    }
    try {
      close(false); strokes = []; past = []; undone = []; before = []; picked = null; dropper = null; current = 0; disk.wanted = false; disk.panel = 'chart'; disk.turn = 0
      Object.assign(slots[0], { tool: 'pen', color: [0.13, 0.30, 0.60], width: 5 }); Object.assign(slots[4], slot('watercolor', [0.36, 0.66, 0.80]))
      paint(); draw()
      const size = clamp(H * 0.17, 74, 118), cx = W / 2 - size * 0.1, cy = H * 0.34, put = l => l.map(([x, y]) => [cx + x * size, cy + y * size])
      Object.assign(ghost, { x: W * 0.86, y: H * 0.86, lift: 1, squeeze: 0, alpha: 0 })
      over(0.3, t => { ghost.alpha = t }).catch(() => {})
      await go(W / 2, H / 2, 0.8)
      await wait(0.15)
      // 쥐면 펜 끝에서 펼쳐지고, 가운데 색을 누르면 색상환이 펼쳐진다.
      await squeeze(); await wait(0.55)
      await go(hub.x + 3, hub.y + 3, 0.25); await press(); tap(['color']); await wait(1.25)
      // 색상환을 돌려 분홍색을 위로 데려온다.
      const pink = [0.90, 0.30, 0.52]
      await swing(turn(-90 - closest(pink).a))
      await pick(pink)
      await write(put(flower.petals), 1.7)
      // 다음부터는 색상환까지 한 번에 펼쳐진다.
      await go(W / 2 + size * 0.5, H / 2, 0.4); await squeeze(); await wait(0.9)
      await pick([0.32, 0.62, 0.34])
      await write(put(flower.stem), 0.6); await write(put(flower.left), 0.6); await write(put(flower.right), 0.55)
      await go(W / 2, H / 2 - 4, 0.4); await squeeze(); await wait(0.6)
      const [sx, sy] = at(80 * k, middle(4)); await go(hub.x + sx, hub.y + sy, 0.35); await press(); current = 4; now().width = size * 0.42; draw(); await wait(0.3)
      await pick([1, 0.78, 0.25])
      await write(put(flower.heart), 0.8)
      // 색상환을 처음 자리로 돌려놓고, 한 번 더 쥐면 접힌다.
      await go(W * 0.62, H * 0.56, 0.45); await squeeze(); await wait(1.05); await swing(-near(0, disk.turn)); await wait(0.1); await squeeze(); await wait(0.1)
      go(W * 0.95, H * 0.95, 0.7).catch(() => {})
      await over(0.6, t => { ghost.alpha = 1 - t })
      current = 0
      demo = null; tell(); draw()
    } catch (e) { if (e !== stop) throw e }
  }
  /** 움직임을 줄여 보는 사람에게는 다 그린 꽃과 펼친 팔레트를 보여준다. */
  function poster() {
    const size = clamp(H * 0.17, 74, 118), cx = W / 2 - size * 0.1, cy = H * 0.34
    for (const [l, tool, color, width] of [[flower.petals, 'pen', [0.86, 0.33, 0.53], 5], [flower.stem, 'pen', [0.35, 0.66, 0.36], 5], [flower.left, 'pen', [0.35, 0.66, 0.36], 5], [flower.right, 'pen', [0.35, 0.66, 0.36], 5], [flower.heart, 'watercolor', [1, 0.8, 0.3], size * 0.42]]) {
      const old = slots[0]; slots[0] = { ...slot(tool, color), width }; current = 0; l.forEach(([x, y], i) => i ? extend(cx + x * size, cy + y * size) : begin(cx + x * size, cy + y * size)); finish(); slots[0] = old
    }
  }

  measure()
  new ResizeObserver(measure).observe(stage)
  let shown = false
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !shown) { shown = true; still.matches ? poster() : play() }
    // 화면 밖으로 나가면 쉬게 한다.
    if (!e.isIntersecting && demo) { stopDemo(); close(false) }
  }, { threshold: 0.35 }).observe(stage)
  // 시험할 때 상태를 볼 수 있게 한다.
  stage.state = () => ({ open: hub.open, ring: disk.open, panel: disk.panel, mode: hub.mode, current, tool: now().tool, color: now().color, width: now().width, opacity: now().opacity, strokes: strokes.length, demo: !!demo, hub: [hub.x, hub.y], k, turn: disk.turn, picked: picked?.length ?? 0, favorites: favorites.length })
}
