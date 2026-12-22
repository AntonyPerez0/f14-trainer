import * as THREE from 'three'

/**
 * One big sheet with every printed surface in the cockpit on it.
 *
 * Legends, dial faces, digit drums, placards. Each is drawn in millimetres, at
 * the size it really is, and the sheet decides how many pixels that is worth on
 * this machine - so a label is the right size on the panel by construction, and
 * a phone gets the same artwork, only softer.
 */

export const INK = '#dfe2dc'
export const DIM = '#9aa09c'
export const GREY = '#4a5158'
export const BLACK = '#191b1d'
export const FONT = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif'

export function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export class PanelAtlas {
  constructor(size, anisotropy = 8) {
    this.size = size
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.canvas.height = size
    this.ctx = this.canvas.getContext('2d')
    this.ctx.fillStyle = '#3a3f44'
    this.ctx.fillRect(0, 0, size, size)
    /** Pixels per millimetre at density 1. */
    this.k = (size / 2048) * 1.82
    /** The top edge of what is used so far, as level steps [x, y, width]. */
    this._sky = [[0, 0, size]]
    this._top = 0
    this.rand = seeded(20)

    // A white corner, for everything whose colour is its own.
    this.ctx.fillStyle = '#fff'
    const w = this._place(16, 16)
    this.ctx.fillRect(w.x, w.y, 16, 16)
    this.white = [(w.x + 8) / size, 1 - (w.y + 8) / size]

    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = anisotropy
  }

  /**
   * Room for a piece, as near the top of the sheet as it will go: the pieces are
   * anything from a digit to a whole instrument panel, and shelves waste half.
   */
  _place(w, h) {
    // Padding, so that a mip level does not smear one panel into the next.
    const W = Math.ceil(w) + 6
    const H = Math.ceil(h) + 6
    const sky = this._sky
    let best = null
    for (let i = 0; i < sky.length; i++) {
      const x = sky[i][0]
      if (x + W > this.size) break
      let y = 0
      for (let j = i; j < sky.length && sky[j][0] < x + W; j++) y = Math.max(y, sky[j][1])
      if (y + H <= this.size && (!best || y < best.y)) best = { x, y }
    }
    if (!best) {
      console.warn('[cockpit] panel atlas is full')
      return { x: 0, y: 0 }
    }
    const { x, y } = best
    const next = []
    for (const [a, b, c] of sky) {
      if (a < x) next.push([a, b, Math.min(c, x - a)])
      if (a <= x && a + c > x) next.push([x, y + H, W])
      if (a + c > x + W) next.push([Math.max(a, x + W), b, a + c - Math.max(a, x + W)])
    }
    this._sky = next
    this._top = Math.max(this._top, y + H)
    return { x: x + 3, y: y + 3 }
  }

  /**
   * Take a piece of the sheet and draw on it.
   *
   * @param {number} w millimetres @param {number} h
   * @param {(g: Pen) => void} art drawn with the origin in the CENTRE and y up,
   *        like the plate it will be put on
   * @returns {{uv: (x: number, y: number) => number[], rect: number[]}}
   */
  piece(w, h, art, density = 1, cx = 0, cy = 0) {
    const k = this.k * density
    const at = this._place(w * k, h * k)
    const g = this.ctx
    g.save()
    g.beginPath()
    g.rect(at.x - 2, at.y - 2, w * k + 4, h * k + 4)
    g.clip()
    g.translate(at.x + (w / 2 - cx) * k, at.y + (h / 2 + cy) * k)
    g.scale(k, k)
    art(new Pen(g, this.rand))
    g.restore()
    const S = this.size
    const uv = (x, y) => [(at.x + (x - cx + w / 2) * k) / S, 1 - (at.y + (h / 2 - (y - cy)) * k) / S]
    const [u0, v0] = uv(cx - w / 2, cy - h / 2)
    const [u1, v1] = uv(cx + w / 2, cy + h / 2)
    return { uv, rect: [u0, v0, u1, v1] }
  }

  dispose() {
    this.texture.dispose()
  }
}

/** A 2D context that thinks in millimetres with y pointing up. */
export class Pen {
  constructor(g, rand) {
    this.g = g
    this.rand = rand
    g.textBaseline = 'middle'
    g.textAlign = 'center'
    g.lineCap = 'butt'
  }

  fill(color) {
    this.g.fillStyle = color
    this.g.fillRect(-600, -600, 1200, 1200)
    return this
  }

  rect(x, y, w, h, color, r = 0) {
    const g = this.g
    g.fillStyle = color
    if (!r) {
      g.fillRect(x - w / 2, -y - h / 2, w, h)
      return this
    }
    this._rr(x, y, w, h, r)
    g.fill()
    return this
  }

  _rr(x, y, w, h, r) {
    const g = this.g
    const l = x - w / 2
    const t = -y - h / 2
    g.beginPath()
    g.moveTo(l + r, t)
    g.arcTo(l + w, t, l + w, t + h, r)
    g.arcTo(l + w, t + h, l, t + h, r)
    g.arcTo(l, t + h, l, t, r)
    g.arcTo(l, t, l + w, t, r)
    g.closePath()
  }

  frame(x, y, w, h, color, lw = 0.5, r = 0.01) {
    this._rr(x, y, w, h, r)
    this.g.strokeStyle = color
    this.g.lineWidth = lw
    this.g.stroke()
    return this
  }

  line(x0, y0, x1, y1, color = INK, lw = 0.5) {
    const g = this.g
    g.strokeStyle = color
    g.lineWidth = lw
    g.beginPath()
    g.moveTo(x0, -y0)
    g.lineTo(x1, -y1)
    g.stroke()
    return this
  }

  arc(x, y, r, a0, a1, color = INK, lw = 0.5) {
    const g = this.g
    g.strokeStyle = color
    g.lineWidth = lw
    g.beginPath()
    // Clockwise from twelve o'clock, degrees, like a dial.
    g.arc(x, -y, r, ((a0 - 90) * Math.PI) / 180, ((a1 - 90) * Math.PI) / 180)
    g.stroke()
    return this
  }

  circle(x, y, r, color) {
    const g = this.g
    g.fillStyle = color
    g.beginPath()
    g.arc(x, -y, r, 0, Math.PI * 2)
    g.fill()
    return this
  }

  path(pts, color, lw = 0) {
    const g = this.g
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y)))
    if (lw) {
      g.strokeStyle = color
      g.lineWidth = lw
      g.stroke()
    } else {
      g.closePath()
      g.fillStyle = color
      g.fill()
    }
    return this
  }

  /** Text `mm` tall in capitals. */
  text(s, x, y, mm = 3, color = INK, align = 'center', weight = 600, squeeze = 0.92, rot = 0) {
    const g = this.g
    g.save()
    g.translate(x, -y)
    if (rot) g.rotate((-rot * Math.PI) / 180)
    // Canvas type is set at whole-ish pixel sizes; draw big and shrink.
    const px = 40
    const k = mm / (px * 0.716)
    g.scale(k * squeeze, k)
    g.font = `${weight} ${px}px ${FONT}`
    g.textAlign = align
    g.fillStyle = color
    const lines = String(s).split('\n')
    lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * px * 1.0 + px * 0.05))
    g.restore()
    return this
  }

  /**
   * The same for a thing with an outline: a narrow dark edge that follows it.
   * A round shadow wide enough to reach a square case's corners runs into the
   * next instrument's, and between them they turn a light panel to soot.
   */
  halo(pts, reach, a = 0.5) {
    const g = this.g
    g.save()
    g.translate(0, reach * 0.22)
    g.lineJoin = 'round'
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y)))
    g.closePath()
    const n = 6
    g.strokeStyle = `rgba(0,0,0,${1 - (1 - a) ** (1 / n)})`
    for (let i = 1; i <= n; i++) {
      g.lineWidth = (2 * reach * i * i) / (n * n)
      g.stroke()
    }
    g.restore()
    return this
  }
  /** The dark that gathers round anything that stands up from a panel. */
  shade(x, y, r, a = 0.55, sx = 1, sy = 1) {
    const g = this.g
    g.save()
    // The light comes from above, so the shadow hangs below.
    g.translate(x, -y + r * 0.12)
    g.scale(sx, sy)
    const q = g.createRadialGradient(0, 0, r * 0.45, 0, 0, r)
    q.addColorStop(0, `rgba(0,0,0,${a})`)
    q.addColorStop(0.55, `rgba(0,0,0,${a * 0.55})`)
    q.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = q
    g.fillRect(-r, -r, r * 2, r * 2)
    g.restore()
    return this
  }

  /** Paint that has been there since 1988: grime at the edges, scuffs in the middle. */
  age(w, h, amount = 1, cx = 0, cy = 0) {
    const g = this.g
    const R = this.rand
    g.save()
    g.translate(cx, -cy)
    const n = Math.round(((w * h) / 260) * amount)
    for (let i = 0; i < n; i++) {
      const x = (R() - 0.5) * w
      const y = (R() - 0.5) * h
      const r = 2 + R() * R() * 16
      const q = g.createRadialGradient(x, y, 0, x, y, r)
      const dark = R() > 0.4
      q.addColorStop(0, dark ? `rgba(8,8,8,${0.10 * R()})` : `rgba(190,195,190,${0.045 * R()})`)
      q.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = q
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    g.lineWidth = 0.18
    for (let i = 0; i < n * 0.5; i++) {
      const x = (R() - 0.5) * w
      const y = (R() - 0.5) * h
      const a = R() * Math.PI
      const l = 1 + R() * R() * 12
      g.strokeStyle = `rgba(200,205,205,${0.05 + 0.13 * R()})`
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
      g.stroke()
    }
    // Grime collects against whatever is proud of the panel, and at its edge.
    const e = Math.min(w, h) * 0.06 + 2
    for (const [x0, y0, x1, y1] of [
      [-w / 2, 0, -w / 2 + e, 0], [w / 2, 0, w / 2 - e, 0], [0, -h / 2, 0, -h / 2 + e], [0, h / 2, 0, h / 2 - e],
    ]) {
      const q = g.createLinearGradient(x0, y0, x1, y1)
      q.addColorStop(0, 'rgba(0,0,0,0.38)')
      q.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = q
      g.fillRect(-w / 2, -h / 2, w, h)
    }
    g.restore()
    return this
  }

  /** Yellow and black: a border `w` wide round a convex outline, or all of it. */
  hazard(pts, { w = 0, pitch = 7, a = '#d9a514', b = '#131313', inner = '#17181a' } = {}) {
    const g = this.g
    const trace = (q) => {
      g.beginPath()
      q.forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y)))
      g.closePath()
    }
    g.save()
    trace(pts)
    g.clip()
    g.fillStyle = a
    g.fillRect(-300, -300, 600, 600)
    g.strokeStyle = b
    g.lineWidth = pitch * 0.42
    g.beginPath()
    const [cx, cy] = pts[0]
    for (let i = -40; i <= 40; i++) {
      g.moveTo(cx + i * pitch - 200, -cy + 200)
      g.lineTo(cx + i * pitch + 200, -cy - 200)
    }
    g.stroke()
    if (w) {
      // The middle is whatever is further than `w` inside every edge.
      const n = pts.length
      const area = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % n][1] - p[1] * pts[(i + 1) % n][0], 0)
      const k = Math.sign(area)
      const e = pts.map((p, i) => {
        const q = pts[(i + 1) % n]
        const l = Math.hypot(q[0] - p[0], q[1] - p[1])
        const nx = (-(q[1] - p[1]) / l) * k
        const ny = ((q[0] - p[0]) / l) * k
        return [nx, ny, nx * p[0] + ny * p[1] + w]
      })
      g.fillStyle = inner
      trace(e.map((f, i) => {
        const h = e[(i + n - 1) % n]
        const d = h[0] * f[1] - h[1] * f[0]
        return [(h[2] * f[1] - h[1] * f[2]) / d, (h[0] * f[2] - h[2] * f[0]) / d]
      }))
      g.fill()
    }
    g.restore()
    return this
  }

  /** Seven-segment figures, the unlit segments just visible behind them. */
  seven(str, x, y, h, on, off) {
    const w = h * 0.52
    const step = h * 0.86
    const SEG = [[0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 1, -1], [0, -1, 1, -1], [0, 0, 0, -1], [0, 1, 0, 0], [0, 0, 1, 0]]
    const LIT = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, ' ': 0 }
    const cells = [...str].filter((c) => c !== '.')
    let k = 0
    for (const c of str) {
      const x0 = x + (k - (cells.length - 1) / 2) * step - w / 2
      if (c === '.') {
        this.circle(x0 - (step - w) / 2, y - h / 2, h * 0.055, on)
        continue
      }
      k++
      SEG.forEach(([a, b, d, e], i) => {
        const q = 0.06
        const lit = LIT[c] & (1 << i)
        const px = (v) => x0 + (a === d ? v : v ? 1 - q * 1.4 : q * 1.4) * w
        const py = (v, s) => y + (v * h) / 2 + (b === e ? 0 : s * q * h * 0.6)
        this.line(px(a), py(b, -1), px(d), py(e, 1), lit ? on : off, h * 0.11)
      })
    }
    return this
  }

  /* ---- dial work ------------------------------------------------------ */

  /** Ticks round a dial; `angle(v)` is clockwise degrees from twelve. */
  ticks(cx, cy, r0, r1, values, angle, color = INK, lw = 0.6) {
    const g = this.g
    g.strokeStyle = color
    g.lineWidth = lw
    g.beginPath()
    for (const v of values) {
      const a = (angle(v) * Math.PI) / 180
      g.moveTo(cx + Math.sin(a) * r0, -cy - Math.cos(a) * r0)
      g.lineTo(cx + Math.sin(a) * r1, -cy - Math.cos(a) * r1)
    }
    g.stroke()
    return this
  }

  numbers(cx, cy, r, values, angle, mm, label = String, color = INK) {
    for (const v of values) {
      const a = (angle(v) * Math.PI) / 180
      this.text(label(v), cx + Math.sin(a) * r, cy + Math.cos(a) * r, mm, color, 'center', 700)
    }
    return this
  }
}
