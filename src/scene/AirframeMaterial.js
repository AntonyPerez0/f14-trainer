import * as THREE from 'three'

/**
 * What the aeroplane is painted with.
 *
 * The model comes with one 1k texture for nineteen metres of Tomcat, two
 * centimetres to the texel, and calls all of it half metal. From forty metres
 * that is fine. From ten it is a grey blur that reflects the sky like a kettle.
 *
 * What it lacks is not colour, it is everything at the scale of a hand: panel
 * joints, rows of fasteners, streaks of hydraulic fluid behind them, squares of
 * newer paint where the corrosion people have been. Those are drawn here once,
 * at a centimetre to the texel, as a plan view and a side view of the aircraft,
 * and projected onto the skin from whichever direction faces it. The projection
 * uses each surface's position on the PARKED aeroplane, so the lines stay put
 * on a wing that is sweeping.
 *
 * Paint is not metal. The scheme is the one the fleet wore when the B was in
 * service: three flat greys, darkest on top.
 */

const PLAN = { x: 10, z0: -11.6, z: 20 }
const SIDE = { y1: 3.6, y: 6.2 }

/** Drawn at this many texels to the metre on a desktop, half on a phone. */
const TEXELS_PER_M = 102.4

/* ===================================================================== *
 *  Drawing the joints                                                   *
 * ===================================================================== */

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Red: joints. Green: fasteners. Blue: whose turn it was with the paint gun,
 * around a middle value.
 */
function drawStructure(k) {
  const W = Math.round(2 * PLAN.x * TEXELS_PER_M * k)
  const planH = Math.round(PLAN.z * TEXELS_PER_M * k)
  const sideH = W / 2
  const c = document.createElement('canvas')
  c.width = W
  c.height = planH + sideH
  const g = c.getContext('2d', { willReadFrequently: false })
  const S = TEXELS_PER_M * k
  g.fillStyle = 'rgb(0,0,110)'
  g.fillRect(0, 0, c.width, c.height)
  g.globalCompositeOperation = 'lighter'
  g.lineCap = 'butt'
  const rand = rng(204)

  const line = (pts, w = 1, a = 1) => {
    g.strokeStyle = `rgba(255,0,0,${a})`
    g.lineWidth = Math.max(0.8, w * 1.25 * k)
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)))
    g.stroke()
  }
  const rivets = (ax, ay, bx, by, gap = 0.036, a = 0.5) => {
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 0.08) return
    g.strokeStyle = `rgba(0,255,0,${a})`
    g.lineWidth = Math.max(0.9, 1.1 * k)
    g.setLineDash([1.1 * k, gap * S - 1.1 * k])
    g.beginPath()
    g.moveTo(ax * S, ay * S)
    g.lineTo(bx * S, by * S)
    g.stroke()
    g.setLineDash([])
  }
  /** A joint with a row of fasteners down each side. */
  const seam = (ax, ay, bx, by, w = 1, a = 1, both = true) => {
    line([[ax, ay], [bx, by]], w, a)
    const len = Math.hypot(bx - ax, by - ay) || 1
    const nx = (-(by - ay) / len) * 0.026
    const ny = ((bx - ax) / len) * 0.026
    rivets(ax + nx, ay + ny, bx + nx, by + ny)
    if (both) rivets(ax - nx, ay - ny, bx - nx, by - ny)
  }
  const tint = (pts, amount) => {
    g.fillStyle = `rgb(0,0,${Math.round(Math.abs(amount) * 255)})`
    if (amount < 0) g.globalCompositeOperation = 'difference'
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S)))
    g.closePath()
    if (amount > 0) g.fill()
    g.globalCompositeOperation = 'lighter'
  }
  const hatch = (x, y, w, h, r = 0.03, a = 0.85) => {
    g.strokeStyle = `rgba(255,0,0,${a})`
    g.lineWidth = Math.max(0.8, 1.1 * k)
    g.beginPath()
    g.roundRect(x * S, y * S, w * S, h * S, r * S)
    g.stroke()
    const i = 0.022
    g.strokeStyle = 'rgba(0,255,0,.55)'
    g.lineWidth = Math.max(0.9, 1.2 * k)
    g.setLineDash([1.2 * k, 0.05 * S])
    g.beginPath()
    g.roundRect((x + i) * S, (y + i) * S, (w - 2 * i) * S, (h - 2 * i) * S, r * S)
    g.stroke()
    g.setLineDash([])
    if (rand() < 0.4) tint([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], 0.05 + rand() * 0.1)
  }
  /**
   * A four-sided region cut into ribs and spars, with some of the joints left
   * out so it does not look like graph paper.
   */
  const skin = (q, ribs, spars, seed, access = 0.2) => {
    const r = rng(seed)
    const at = (u, v) => {
      const a = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u]
      const b = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u]
      return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v]
    }
    const V = [0, ...spars, 1]
    const U = [0, ...ribs, 1]
    for (let j = 0; j < V.length; j++) {
      for (let i = 0; i < U.length - 1; i++) {
        if (j && j < V.length - 1 && r() < 0.12) continue
        const a = at(U[i], V[j])
        const b = at(U[i + 1], V[j])
        seam(a[0], a[1], b[0], b[1], 1, 0.9)
      }
    }
    for (let i = 1; i < U.length - 1; i++) {
      for (let j = 0; j < V.length - 1; j++) {
        if (r() < 0.22) continue
        const a = at(U[i], V[j])
        const b = at(U[i], V[j + 1])
        seam(a[0], a[1], b[0], b[1], 1, 0.75, r() < 0.5)
      }
    }
    for (let i = 0; i < U.length - 1; i++) {
      for (let j = 0; j < V.length - 1; j++) {
        const t = r()
        if (t < 0.34) tint([at(U[i], V[j]), at(U[i + 1], V[j]), at(U[i + 1], V[j + 1]), at(U[i], V[j + 1])], 0.03 + r() * 0.12)
        if (r() < access) {
          const c0 = at((U[i] + U[i + 1]) / 2, (V[j] + V[j + 1]) / 2)
          const w = 0.14 + r() * 0.22
          const h = 0.12 + r() * 0.18
          hatch(c0[0] - w / 2, c0[1] - h / 2, w, h)
        }
      }
    }
  }
  const run = (a, b, n) => Array.from({ length: n - 1 }, (_, i) => a + ((b - a) * (i + 1)) / n)

  // ---- plan view: top in the left half, underside in the right ---------
  const z = (m) => m - PLAN.z0
  for (const under of [false, true]) {
    g.save()
    g.beginPath()
    g.rect(under ? W / 2 : 0, 0, W / 2, planH)
    g.clip()
    if (under) g.translate(W / 2, 0)
    const sd = under ? 900 : 100

    // Frames round the forebody, with the radome joint.
    for (const [zz, w] of [[-9.55, 0.52], [-9.5, 0.52], [-8.75, 0.62], [-7.9, 0.72], [-6.9, 0.76], [-5.9, 0.78], [-4.9, 0.78], [-4.0, 0.78]]) {
      seam(0, z(zz), w, z(zz), 1, 1)
    }
    line([[0.33, z(-9.5)], [0.42, z(-4)]], 1, 0.9)
    rivets(0.36, z(-9.4), 0.45, z(-4.0))
    if (under) {
      line([[0, z(-9.5)], [0, z(-3)]], 1, 1)
      for (const zz of [-9.1, -8.2, -5.4, -4.5]) hatch(0.05, z(zz), 0.22, 0.34)
    } else {
      // Spine: fairings either side of the centreline.
      line([[0.52, z(-4.2)], [0.5, z(-2)], [0.36, z(1)], [0.26, z(3.4)]], 1.4, 1)
      rivets(0.55, z(-4.2), 0.29, z(3.4))
      for (const zz of [-3.2, -2.1, -1.0, 0.2, 1.4, 2.5]) seam(0, z(zz), 0.5, z(zz), 1, 0.9)
      for (const zz of [-2.8, -0.5, 0.9]) hatch(0.08, z(zz), 0.26, 0.4)
    }

    // Glove and the box between the pivots.
    skin([[0.62, z(-4.4)], [1.5, z(-4.4)], [3.1, z(-1.0)], [0.55, z(-1.0)]], [0.35, 0.68], run(0, 1, 5), sd + 1, 0.4)
    skin([[0.5, z(-1.0)], [3.1, z(-1.0)], [2.3, z(1.5)], [0.4, z(1.5)]], [0.22, 0.45, 0.72], [0.28, 0.55, 0.8], sd + 2, 0.45)
    // Nacelles and the pancake between them.
    skin([[0, z(1.5)], [0.72, z(1.5)], [0.72, z(6.2)], [0, z(6.2)]], [0.5], run(0, 1, 7), sd + 3, 0.5)
    skin([[0.72, z(1.5)], [1.95, z(1.5)], [1.85, z(5.4)], [0.8, z(5.4)]], [0.3, 0.7], run(0, 1, 6), sd + 4, 0.5)
    skin([[0, z(6.2)], [0.6, z(6.2)], [0.25, z(7.6)], [0, z(7.6)]], [0.5], [0.5], sd + 5, 0.3)
    if (under) {
      for (const zz of run(-2.8, 5.2, 9)) seam(0.85, z(zz), 1.95, z(zz), 1, 1)
      line([[1.42, z(-2.8)], [1.42, z(5.2)]], 1.2, 1)
      for (const zz of [-1.9, -0.6, 1.1, 2.3, 3.5]) hatch(1.12, z(zz), 0.5, 0.62, 0.05)
    }

    // Wing: root chord to tip chord, slat and flap lines, ribs square to it.
    skin([[2.4, z(-1.05)], [9.5, z(1.85)], [9.6, z(2.6)], [2.3, z(2.6)]], run(0, 1, 11), [0.11, 0.34, 0.52, 0.68, 0.8], sd + 6, 0.16)
    for (let i = 0; i < 9; i++) {
      const u = 0.1 + i * 0.095
      const zz = -1.05 + u * 2.9 + 0.52
      if (under) hatch(2.45 + u * 7.1, z(zz), 0.2, 0.13, 0.06, 0.8)
    }
    // Stabilator.
    skin([[2.0, z(4.3)], [4.9, z(6.6)], [4.9, z(7.35)], [2.0, z(7.0)]], run(0, 1, 6), [0.16, 0.5, 0.78], sd + 7, 0.05)
    g.restore()
  }

  // ---- side view -------------------------------------------------------
  g.save()
  g.translate(0, planH)
  const y = (m) => SIDE.y1 - m
  for (const [zz, a, b] of [[-9.55, -0.62, 0.42], [-9.5, -0.62, 0.42], [-8.75, -0.68, 0.6], [-7.9, -0.62, 0.75], [-6.9, -0.6, 0.8], [-5.9, -0.58, 0.85], [-4.9, -0.55, 0.9], [-4.0, -0.5, 0.95], [-3.0, -0.9, 0.9]]) {
    seam(z(zz), y(a), z(zz), y(b), 1, 1)
  }
  line([[z(-9.5), y(0.16)], [z(-3), y(0.3)]], 1, 0.9)
  rivets(z(-9.5), y(0.19), z(-3), y(0.33))
  line([[z(-9.5), y(-0.22)], [z(-3), y(-0.2)]], 1, 0.9)
  rivets(z(-9.5), y(-0.25), z(-3), y(-0.23))
  line([[z(-8.4), y(0.62)], [z(-4), y(0.72)]], 1.3, 1)
  rivets(z(-8.4), y(0.585), z(-4), y(0.685), 0.03)
  for (const [zz, yy, w, h] of [[-9.2, 0.08, 0.3, 0.22], [-8.5, -0.02, 0.42, 0.2], [-8.4, -0.32, 0.3, 0.18], [-7.6, 0.1, 0.5, 0.26], [-7.5, -0.3, 0.3, 0.2], [-6.6, 0.08, 0.34, 0.3], [-6.1, -0.28, 0.42, 0.18], [-5.6, 0.14, 0.38, 0.26], [-4.7, 0.05, 0.42, 0.3], [-4.5, -0.3, 0.3, 0.16]]) {
    hatch(z(zz), y(yy), w, h)
  }
  // Intake and nacelle.
  skin([[z(-4.9), y(0.55)], [z(5.3), y(0.45)], [z(5.3), y(-1.15)], [z(-4.6), y(-0.95)]], run(0, 1, 15), [0.3, 0.55, 0.78], 1701, 0.35)
  // Fin, with the rudder hinge.
  skin([[z(3.95), y(0.45)], [z(6.35), y(2.95)], [z(6.85), y(2.95)], [z(5.75), y(0.45)]], run(0, 1, 7), [0.2, 0.55], 1801, 0.12)
  line([[z(5.8), y(0.5)], [z(6.95), y(2.75)]], 2, 1)
  line([[z(5.84), y(0.5)], [z(6.99), y(2.75)]], 1, 0.7)
  rivets(z(5.72), y(0.5), z(6.87), y(2.75))
  for (const t of [0.18, 0.42, 0.68, 0.9]) {
    seam(z(5.8 + 1.15 * t), y(0.5 + 2.25 * t), z(6.55 + 0.95 * t), y(0.5 + 2.25 * t), 1, 0.7, false)
  }
  g.restore()
  return { canvas: c, planFrac: planH / c.height }
}

/* ===================================================================== *
 *  Everything a sign-painter does                                       *
 * ===================================================================== */

/**
 * Both flanks, right above left. The aeroplane is VF-299, which never existed,
 * and wears 204 because that is what you call the ball as.
 */
function drawMarkings(k) {
  const S = TEXELS_PER_M * k
  const c = document.createElement('canvas')
  c.width = Math.round(PLAN.z * S)
  const H = Math.round(SIDE.y * S)
  c.height = H * 2
  const g = c.getContext('2d')

  const DARK = '#4e565d'
  const BLACK = '#17191c'
  const RED = '#8d1d1f'
  const PALE = '#c9ced1'

  for (const left of [false, true]) {
    g.save()
    g.beginPath()
    g.rect(0, left ? H : 0, c.width, H)
    g.clip()
    g.translate(0, left ? H : 0)
    // From starboard the nose is on the right, so that flank is drawn
    // back to front and every word turned round again.
    const X = (z) => (z - PLAN.z0) * S
    const Yy = (y) => (SIDE.y1 - y) * S
    const poly = (pts, fill) => {
      g.fillStyle = fill
      g.beginPath()
      pts.forEach(([z, y], i) => (i ? g.lineTo(X(z), Yy(y)) : g.moveTo(X(z), Yy(y))))
      g.closePath()
      g.fill()
    }
    const text = (str, z, y, h, fill, { font = 'Arial Black, Arial, sans-serif', weight = 900, stretch = 1, slant = 0, outline = null, spacing = 0 } = {}) => {
      g.save()
      g.translate(X(z), Yy(y))
      if (!left) g.scale(-1, 1)
      g.transform(stretch, 0, slant, 1, 0, 0)
      g.font = `${weight} ${h * S * 1.38}px ${font}`
      if ('letterSpacing' in g) g.letterSpacing = `${spacing * S}px`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      if (outline) {
        g.strokeStyle = outline
        g.lineWidth = 0.05 * S
        g.lineJoin = 'miter'
        g.strokeText(str, 0, 0)
      }
      g.fillStyle = fill
      g.fillText(str, 0, 0)
      g.restore()
    }
    const star = (z, y, r, fill) => {
      g.save()
      g.translate(X(z), Yy(y))
      const R = r * S
      g.fillStyle = fill
      // Bars, disc, and the star left as bare paint in the middle.
      g.beginPath()
      g.rect(-2 * R, -R * 0.25, 4 * R, R * 0.5)
      g.fill()
      g.beginPath()
      g.arc(0, 0, R, 0, Math.PI * 2)
      g.fill()
      g.globalCompositeOperation = 'destination-out'
      g.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const q = i % 2 ? R * 0.382 : R
        g.lineTo(Math.cos(a) * q, Math.sin(a) * q)
      }
      g.closePath()
      g.fill()
      for (const s of [-1, 1]) {
        g.beginPath()
        g.rect(s > 0 ? R * 1.02 : -1.92 * R, -R * 0.17, 0.9 * R, R * 0.12)
        g.rect(s > 0 ? R * 1.02 : -1.92 * R, R * 0.05, 0.9 * R, R * 0.12)
        g.fill()
      }
      g.restore()
    }

    // ---- nose ---------------------------------------------------------
    text('204', -9.12, 0.02, 0.4, DARK, { stretch: 0.86 })
    star(-4.62, 0.12, 0.25, DARK)
    text('NAVY', 3.35, -0.47, 0.24, DARK, { stretch: 0.92, spacing: 0.02 })
    text('VF-299', 3.35, -0.70, 0.11, DARK, { stretch: 0.95 })

    // ---- crew names and the things you must not stand near -------------
    text('LCDR  M. HALE  "PADDLES"', -7.35, 0.5, 0.05, DARK, { weight: 700 })
    text('LT  J. ORTEGA  "SPARKY"', -5.7, 0.56, 0.05, DARK, { weight: 700 })
    // Ejection seat warnings.
    for (const zz of [-6.72, -5.12]) {
      poly([[zz - 0.1, 0.43], [zz + 0.1, 0.43], [zz, 0.27]], RED)
      poly([[zz - 0.055, 0.41], [zz + 0.055, 0.41], [zz, 0.32]], PALE)
    }
    // Rescue arrow.
    g.fillStyle = '#b08a2c'
    poly([[-8.02, 0.34], [-7.8, 0.34], [-7.8, 0.4], [-7.66, 0.3], [-7.8, 0.2], [-7.8, 0.26], [-8.02, 0.26]], '#a8842e')
    text('RESCUE', -7.9, 0.16, 0.045, DARK, { weight: 700 })
    // Intake: do not be here when it is running.
    poly([[-4.55, 0.42], [-4.05, 0.42], [-4.3, 0.02]].map(([a, b]) => [a + 0.35, b - 0.6]), RED)
    text('DANGER', -3.95, -0.27, 0.05, PALE, { weight: 800 })
    text('JET INTAKE', -3.95, -0.35, 0.034, PALE, { weight: 800 })
    // Small print.
    const r = rng(left ? 7 : 11)
    for (let i = 0; i < 46; i++) {
      const zz = -8.9 + r() * 13.4
      const yy = zz < -4 ? -0.45 + r() * 0.8 : -0.95 + r() * 1.1
      g.fillStyle = r() < 0.12 ? RED : DARK
      const w = 0.06 + r() * 0.12
      const rows = 1 + Math.floor(r() * 3)
      for (let q = 0; q < rows; q++) g.fillRect(X(zz), Yy(yy) + q * 0.022 * S, w * S * (0.6 + r() * 0.4), Math.max(1, 0.011 * S))
    }

    // ---- formation lights: strips that glow green after dark ----------
    const strip = (z, y, w, h) => {
      g.fillStyle = DARK
      g.fillRect(X(z) - 0.012 * S, Yy(y) - 0.012 * S, (w + 0.024) * S, (h + 0.024) * S)
      g.fillStyle = '#b9bf8a'
      g.fillRect(X(z), Yy(y), w * S, h * S)
    }
    strip(-3.55, 0.36, 0.7, 0.07)
    strip(4.55, 0.02, 0.6, 0.07)

    // ---- the fin -------------------------------------------------------
    // Leading edge runs from (3.95, .45) to (6.35, 2.95). Everything on the
    // fin is laid out against that slope.
    const lean = 2.4 / 2.5
    const band = (y0, y1, fill) => poly([[3.4 + (y0 - 0.45) * lean, y0], [8.4, y0], [8.4, y1], [3.4 + (y1 - 0.45) * lean, y1]], fill)
    band(2.47, 3.3, BLACK)
    band(2.4, 2.47, PALE)
    band(2.18, 2.4, RED)
    band(2.11, 2.18, PALE)
    // A bolt, falling aft.
    poly([[5.62, 2.02], [6.42, 1.44], [6.06, 1.4], [6.62, 0.86], [5.52, 1.36], [5.88, 1.42]], BLACK)
    poly([[5.69, 1.94], [6.27, 1.49], [5.93, 1.45], [6.4, 1.0], [5.68, 1.34], [6.02, 1.39]], RED)
    text('04', 6.88, 2.68, 0.27, PALE, { stretch: 0.9 })
    text('TR', 5.36, 0.93, 0.44, BLACK, { stretch: 0.86, outline: null })
    strip(6.55, 2.05, 0.09, 0.62)
    g.restore()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.flipY = false
  t.anisotropy = 8
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}

/* ===================================================================== *
 *  Weathering, on the GPU                                               *
 * ===================================================================== */

const NOISE = /* glsl */ `
  float jHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float jNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(jHash(i), jHash(i + vec2(1, 0)), f.x), mix(jHash(i + vec2(0, 1)), jHash(i + vec2(1, 1)), f.x), f.y);
  }
  float jFbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * jNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
`

/**
 * Turns the drawing into what the skin shader wants: which way the surface
 * tips (RG), how dirty it is (B) and how light or dark the paint (A).
 */
const WEATHER_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uDraw;
  uniform vec2 uTexel;
  uniform float uPlan;
  uniform float uK;
  ${NOISE}
  float height(vec2 o) {
    vec4 d = texture2D(uDraw, vUv + o * uTexel);
    return -d.r - d.g * 0.55;
  }
  void main() {
    bool side = vUv.y > uPlan;
    // Metres, so that the dirt is the same size at every texture size.
    vec2 m = vUv / uTexel / (${TEXELS_PER_M.toFixed(1)} * uK);
    // Downstream: aft is +v on the plan and +u on the side view.
    vec2 aft = side ? vec2(1, 0) : vec2(0, 1);
    vec2 across = aft.yx;
    float along = dot(m, aft), wide = dot(m, across);

    vec2 slope = vec2(height(vec2(1, 0)) - height(vec2(-1, 0)), height(vec2(0, 1)) - height(vec2(0, -1)));

    vec4 here = texture2D(uDraw, vUv);
    // Grime collects in a joint and is then dragged out of it by the wind.
    float halo = 0.0, streak = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854;
      vec4 d = texture2D(uDraw, vUv + vec2(cos(a), sin(a)) * uTexel * 3.5 * uK);
      halo += d.r + d.g * 0.4;
    }
    for (int i = 1; i <= 16; i++) {
      float t = float(i) / 16.0;
      vec4 d = texture2D(uDraw, vUv - aft * uTexel * (t * 62.0 * uK + jHash(gl_FragCoord.xy + float(i)) * 3.0));
      streak += (d.r + d.g * 0.6) * (1.0 - t);
    }
    float lanes = jNoise(vec2(wide * 34.0, along * 0.9)) * jNoise(vec2(wide * 9.0 + 40.0, along * 0.45 + 3.0));
    float blotch = jFbm(m * 0.8 + 4.0);
    float grime = halo * 0.055 * (0.35 + blotch)
                + streak * 0.17 * smoothstep(0.16, 0.6, lanes) * smoothstep(0.3, 0.62, blotch)
                + here.r * 0.32 + here.g * 0.16;
    // Streaks with no visible cause, because there are always some.
    grime += smoothstep(0.52, 0.86, jNoise(vec2(wide * 22.0, along * 0.55 + 9.0))) * smoothstep(0.42, 0.7, jFbm(m * 0.5 + 30.0)) * 0.26;

    float tone = 0.5 + (here.b - ${(110 / 255).toFixed(4)}) * 0.75;
    tone += (jFbm(m * 1.7) - 0.47) * 0.42 + (jFbm(m * vec2(6.0) + 9.0) - 0.47) * 0.2;
    // Touch-up: small squares, brushed on, never quite the same grey.
    vec2 cell = floor(m * vec2(1.6, 2.1)), inCell = fract(m * vec2(1.6, 2.1));
    float pick = jHash(cell + 3.7);
    if (pick > 0.8) {
      vec2 lo = vec2(jHash(cell + 1.1), jHash(cell + 2.2)) * 0.45 + 0.05;
      vec2 hi = lo + 0.2 + vec2(jHash(cell + 5.1), jHash(cell + 6.2)) * 0.28;
      vec2 e = smoothstep(lo - 0.012, lo + 0.012, inCell) * (1.0 - smoothstep(hi - 0.012, hi + 0.012, inCell));
      tone += e.x * e.y * (jHash(cell + 8.0) - 0.42) * 0.34;
    }
    gl_FragColor = vec4(slope * 0.25 + 0.5, clamp(grime, 0.0, 1.0), clamp(tone, 0.0, 1.0));
  }
`

function bakeWeather(renderer, k) {
  const { canvas, planFrac } = drawStructure(k)
  const draw = new THREE.CanvasTexture(canvas)
  draw.flipY = false
  draw.generateMipmaps = false
  draw.minFilter = THREE.LinearFilter
  const target = new THREE.WebGLRenderTarget(canvas.width, canvas.height, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  })
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: WEATHER_FRAG,
    uniforms: {
      uDraw: { value: draw },
      uTexel: { value: new THREE.Vector2(1 / canvas.width, 1 / canvas.height) },
      uPlan: { value: planFrac },
      uK: { value: k },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1))
  renderer.setRenderTarget(was)
  quad.geometry.dispose()
  mat.dispose()
  draw.dispose()
  return { target, planFrac }
}

/* ===================================================================== *
 *  The skin                                                             *
 * ===================================================================== */

const srgb = (hex) => {
  const c = new THREE.Color(hex)
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
}

// The surface classes compared against jClass below are SURF in AirframeRig.js.
const SKIN_PARS = /* glsl */ `
  varying vec3 vRest;
  varying vec3 vRestN;
  varying vec2 vSurf;
  uniform sampler2D uWeather;
  uniform sampler2D uMarks;
  uniform float uPlanFrac;
  uniform vec4 uHeat;
  uniform vec3 uSunDirW;
  uniform vec3 uSunE;
  ${NOISE}
  vec4 jSkin;
  vec2 jQx, jQy;
  float jClass;
  float jBurnt;
  float jSeam;
`

/** Colour, dirt and markings. Runs once the file's own texture is in diffuseColor. */
const SKIN_COLOUR = /* glsl */ `
  if (!gl_FrontFacing && vRest.z < 3.0) discard;
  {
    jClass = floor(vSurf.y * 255.0 / 32.0 + 0.5);
    vec3 n = normalize(vRestN);
    vec3 an = abs(n);
    vec3 p = vRest;
    vec2 q;
    bool flank = an.x > max(an.y * 1.05, an.z * 0.9);
    if (flank) {
      q = vec2((p.z + 11.6) / 20.0, mix(uPlanFrac, 1.0, (3.6 - p.y) / 10.0));
    } else {
      q = vec2(min(abs(p.x) / 10.0, 0.998) * 0.5 + (n.y < 0.0 ? 0.5 : 0.0), (p.z + 11.6) / 20.0 * uPlanFrac);
    }
    // Explicit gradients from the position, which is continuous where the
    // choice of projection is not. Without them every edge between the plan and
    // the side view is a dotted line of the smallest mip.
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec2 gx = flank ? vec2(dx.z / 20.0, -dx.y / 10.0 * (1.0 - uPlanFrac)) : vec2(sign(p.x) * dx.x / 20.0, dx.z / 20.0 * uPlanFrac);
    vec2 gy = flank ? vec2(dy.z / 20.0, -dy.y / 10.0 * (1.0 - uPlanFrac)) : vec2(sign(p.x) * dy.x / 20.0, dy.z / 20.0 * uPlanFrac);
    jSkin = textureGrad(uWeather, q, gx, gy);
    // Slope of the skin along the screen, from slope along the drawing.
    float texelM = 2.0 / (${TEXELS_PER_M.toFixed(1)} * SKIN_K);
    vec2 mx = flank ? vec2(dx.z, -dx.y) : vec2(sign(p.x) * dx.x, dx.z);
    vec2 my = flank ? vec2(dy.z, -dy.y) : vec2(sign(p.x) * dy.x, dy.z);
    vec2 slope = (jSkin.rg - 0.5) * 4.0 / texelM * 0.0035;
    jQx = vec2(dot(slope, mx), dot(slope, my));

    vec3 tex = diffuseColor.rgb;
    float lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
    float sat = (max(tex.r, max(tex.g, tex.b)) - min(tex.r, min(tex.g, tex.b))) / max(max(tex.r, max(tex.g, tex.b)), 0.02);
    // The grey parts of the texture are the skin and get repainted. Anything
    // that is white, red, yellow or black was put there on purpose.
    float skin = (1.0 - smoothstep(0.22, 0.42, sat)) * (1.0 - smoothstep(0.36, 0.5, lum)) * smoothstep(0.03, 0.085, lum);
    // Two ochre bars that read as a minus sign in front of the modex.
    if (flank && p.z > -9.0 && p.z < -7.2 && p.y > -0.3 && p.y < 0.14) { skin = 1.0; lum = 0.225; }
    if (jClass > 0.5) skin = 0.0;

    float w = jFbm(p.zx * vec2(1.1, 1.6) + p.y) - 0.47;
    vec3 topside = ${srgb('#5f6b77')};
    vec3 flankC = ${srgb('#87919a')};
    vec3 belly = ${srgb('#a3a9ad')};
    float up = smoothstep(0.34, 0.62, n.y + w * 0.22);
    float down = smoothstep(0.2, 0.75, -n.y + w * 0.1);
    // The darker grey comes down off the spine on to the fins' roots only.
    vec3 paint = mix(mix(flankC, belly, down), topside, up);
    // A flat black-grey panel ahead of the windscreen, so the sun on the nose
    // stays out of your eyes.
    float glare = smoothstep(0.55, 0.62, n.y) * step(p.z, -8.35) * smoothstep(-10.4, -10.36, p.z) * step(abs(p.x), 0.3);
    paint = mix(paint, ${srgb('#4a525a')}, glare * 0.85);
    // Radome: a different material, a different batch.
    paint *= p.z < -9.52 ? vec3(0.9, 0.915, 0.93) : vec3(1.0);

    float tone = jSkin.a - 0.5;
    paint *= 1.0 + tone * 0.42;
    // Keep what the original painter knew about where this aeroplane is worn.
    // Its broad smudges are two centimetres soft, though, so only half of them.
    float worn = clamp(lum / 0.232, 0.1, 1.4);
    worn = mix(worn, 1.0, 0.55 * smoothstep(0.35, 0.62, worn));
    paint *= worn;
    vec3 col = mix(tex * (jClass > 4.5 ? 1.0 : 0.92), paint, skin);

    // ---- markings ----------------------------------------------------
    if (flank && jClass < 0.5) {
      vec2 mq = vec2(q.x, ((3.6 - p.y) / 6.2 + (n.x < 0.0 ? 1.0 : 0.0)) * 0.5);
      vec2 mgx = vec2(dx.z / 20.0, -dx.y / 12.4), mgy = vec2(dy.z / 20.0, -dy.y / 12.4);
      vec4 mk = textureGrad(uMarks, mq, mgx, mgy);
      // Only where the sign-painter could reach: the outer skin, not the gear.
      bool onFin = p.y > 0.5 && p.z > 3.7;
      bool onNose = p.z < -3.0 && abs(p.x) < 1.0;
      bool onDuct = p.z > -4.6 && p.z < 5.4 && abs(p.x) > 1.55 && abs(p.x) < 2.2 && p.y > -1.2;
      if (onFin || onNose || onDuct) {
        #ifdef BAKED_POSE
          // One squadron, but only one of them is 204.
          if (p.z < -8.55 && abs(p.y) < 0.4) mk = vec4(0.0);
          if (onFin && p.y > 2.5 && p.z > 6.35 && p.z < 7.35) mk = vec4(vec3(0.0095), 1.0);
        #endif
        float a = mk.a * (0.93 - 0.25 * smoothstep(0.45, 0.75, jSkin.b + tone));
        vec3 ink = mk.rgb / max(mk.a, 0.01) * (1.0 + tone * 0.5);
        col = mix(col, ink, a * (onFin ? 1.0 : max(skin, 0.75)));
      }
    }

    // ---- dirt --------------------------------------------------------
    float grime = jSkin.b * (jClass < 0.5 ? 1.0 : 0.0);
    // Behind and below the engines everything is a shade browner.
    float duct = smoothstep(0.55, 1.0, abs(p.x)) * (1.0 - smoothstep(2.0, 2.3, abs(p.x)));
    float oily = smoothstep(0.5, 5.6, p.z) * duct * smoothstep(0.15, -0.5, p.y) * smoothstep(0.25, 0.6, jFbm(vec2(p.x * 9.0, p.z * 0.8)));
    float walked = up * smoothstep(-4.4, -3.4, p.z) * smoothstep(3.0, 1.4, p.z) * smoothstep(2.4, 1.2, abs(p.x)) * smoothstep(0.42, 0.7, jFbm(p.xz * 2.3 + 7.0)) * 0.35;
    grime = clamp(grime + oily * 0.55 + walked, 0.0, 1.0);
    vec3 filth = mix(${srgb('#3a3a38')}, ${srgb('#4a3b2c')}, oily);
    col = mix(col, col * 0.35 + filth * 0.35, grime * 0.85);

    // ---- leading edges, scrubbed back to metal -------------------------
    float edge = smoothstep(0.62, 0.95, -n.z) * step(-4.4, p.z) * (1.0 - smoothstep(0.7, 0.95, an.y));
    // The rudder has a leading edge too, but it lives in the shadow of the fin.
    float tucked = step(0.42, p.y) * step(4.9 + 0.73 * (p.y - 0.5), p.z) * smoothstep(0.3, 0.6, -n.z);
    edge *= 1.0 - tucked;
    col *= 1.0 - 0.8 * tucked;
    float chips = smoothstep(0.42, 0.62, jFbm(p.xy * 26.0 + p.z * 21.0));
    jSeam = edge * (0.35 + chips * 0.65) * (jClass < 0.5 ? skin : 0.0);
    col = mix(col, vec3(0.42, 0.42, 0.41), jSeam * 0.75);

    // ---- hot metal -----------------------------------------------------
    vec2 ax = vec2(abs(p.x) - 1.446, p.y + 0.22);
    float r = length(ax);
    float ring = jClass < 0.5 ? smoothstep(4.75, 5.4, p.z) * (1.0 - smoothstep(0.62, 0.72, r)) * (1.0 - smoothstep(6.2, 6.3, p.z)) : 0.0;
    jBurnt = jClass > 0.5 && jClass < 1.5 ? 1.0 : ring;
    if (jBurnt > 0.0) {
      float ang = atan(ax.y, ax.x);
      float petal = jHash(vec2(floor(ang * 2.2282 + 7.0), 3.0));
      float soot = smoothstep(5.6, 6.25, p.z) * 0.5 + jFbm(vec2(ang * 5.0, p.z * 3.0)) * 0.6;
      vec3 metal = mix(vec3(0.25, 0.225, 0.205), vec3(0.155, 0.15, 0.165), petal);
      metal = mix(metal, vec3(0.3, 0.215, 0.13), smoothstep(5.1, 5.5, p.z) * (1.0 - smoothstep(5.6, 5.95, p.z)) * 0.6);
      metal *= mix(1.0, 0.42, clamp(soot, 0.0, 1.0));
      // Down inside, everything is black and white with ash.
      if (r < 0.46) metal = mix(vec3(0.05), vec3(0.2, 0.19, 0.17), jFbm(vec2(ang * 9.0, p.z * 7.0)) * 0.8);
      col = mix(col, metal, jBurnt);
    }
    if (jClass > 1.5 && jClass < 2.5) col = vec3(0.4, 0.4, 0.39) * (0.75 + jFbm(p.xz * 14.0) * 0.5);
    if (jClass > 2.5 && jClass < 3.5) {
      // The hook shank: black and white, so that the LSO can see it.
      float s = step(0.5, fract((p.z - 3.72) / 0.52));
      col = mix(vec3(0.03), vec3(0.72, 0.72, 0.69), s) * (0.8 + jFbm(p.zx * 18.0) * 0.35);
    }
    if (jClass > 3.5 && jClass < 4.5) col = vec3(0.018);
    if (!gl_FrontFacing) col *= 0.12;
    diffuseColor.rgb = max(col, vec3(0.004));
  }
`

const SKIN_ROUGH = /* glsl */ `
  float roughnessFactor;
  {
    float grime = jSkin.b;
    roughnessFactor = 0.5 + (jSkin.a - 0.5) * 0.35 + grime * 0.22;
    if (jClass > 1.5 && jClass < 2.5) roughnessFactor = 0.34;
    if (jClass > 2.5) roughnessFactor = 0.62;
    roughnessFactor = mix(roughnessFactor, 0.44, max(jSeam, jBurnt));
    roughnessFactor = clamp(roughnessFactor, 0.28, 0.95);
  }
`

const SKIN_METAL = /* glsl */ `
  float metalnessFactor = max(max(jSeam * 0.7, jBurnt * 0.78), jClass > 1.5 && jClass < 2.5 ? 0.85 : 0.0);
`

const SKIN_NORMAL = /* glsl */ `
  {
    // The added parts have no texture layout worth the name, and a tangent
    // that happens to lie along the normal turns into not-a-number.
    if (jClass > 0.5 || !(dot(normal, normal) > 0.5)) normal = nonPerturbedNormal;
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (jQx.x * r1 + jQx.y * r2);
    normal = normalize(abs(det) * normal - grad);
  }
`

/**
 * What the sky cannot reach, and what comes back up off the water. The sea is a
 * dark reflector and a very large one, and it is the only thing lighting the
 * underside of an aeroplane.
 */
const SKIN_AO = /* glsl */ `
  {
    float ao = vSurf.x;
    ao = mix(ao, 1.0, 0.06) * (1.0 - jSkin.b * 0.25);
    vec3 nW = inverseTransformDirection(normal, viewMatrix);
    vec3 seaLight = uSunE * uSunDirW.y * vec3(0.072, 0.081, 0.086) + vec3(0.037, 0.043, 0.047);
    vec3 bounce = seaLight * (0.5 - 0.5 * nW.y) * (0.5 - 0.5 * nW.y) * 1.6;
    reflectedLight.indirectDiffuse *= ao;
    reflectedLight.indirectDiffuse += bounce * BRDF_Lambert(material.diffuseColor) * ao * 3.14159;
    float dotNV = saturate(dot(geometryNormal, geometryViewDir));
    float so = saturate(pow(dotNV + ao, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + ao);
    reflectedLight.indirectSpecular *= so;
    // Deep in an intake there is no sun either, whatever the shadow map missed.
    reflectedLight.directDiffuse *= smoothstep(0.02, 0.22, vSurf.x);
    reflectedLight.directSpecular *= smoothstep(0.02, 0.3, vSurf.x);
  }
`

/** Red-hot from the inside when the burners are lit; a dull warmth when not. */
const SKIN_GLOW = /* glsl */ `
  {
    vec2 ax = vec2(abs(vRest.x) - 1.446, vRest.y + 0.22);
    float r = length(ax);
    if (r < 0.52 && vRest.z > 4.2 && vRest.z < 6.9 && jClass > 0.5) {
      float inward = smoothstep(0.1, 0.8, dot(vRestN.xy, -vec2(sign(vRest.x) * ax.x, ax.y)) / max(r, 0.01));
      float deep = 1.0 - smoothstep(4.6, 6.1, vRest.z);
      float where = max(inward, deep);
      totalEmissiveRadiance += vec3(1.0, 0.24, 0.045) * uHeat.x * where * (0.05 + deep * 1.2);
      totalEmissiveRadiance += vec3(1.0, 0.4, 0.12) * uHeat.y * where * (0.1 + deep * 2.0) * (0.45 + 0.75 * jFbm(vec2(atan(ax.y, ax.x) * 7.0, vRest.z * 2.0)));
    }
  }
`

/**
 * @param {THREE.WebGLRenderer|null} renderer  null in a test: plain paint only
 * @param {{post?:boolean}} quality
 */
export class AirframeSkin {
  constructor(renderer, quality = {}, atmosphere = null) {
    const low = quality.post === false
    // Half the texels on a phone: its screen is half the size.
    this.k = low ? 0.5 : 1
    const { target, planFrac } = bakeWeather(renderer, this.k)
    this.target = target
    // Painted by the graphics card, so it goes when the card's memory does.
    this._canvas = renderer.domElement
    this._onRestored = () => {
      this.target = bakeWeather(renderer, this.k).target
      this.uniforms.uWeather.value = this.target.texture
    }
    this._canvas?.addEventListener('webglcontextrestored', this._onRestored)
    this.marks = drawMarkings(low ? 0.6 : 1)
    this.anisotropy = Math.min(low ? 4 : 8, renderer.capabilities.getMaxAnisotropy())
    this.uniforms = {
      uWeather: { value: target.texture },
      uMarks: { value: this.marks },
      uPlanFrac: { value: planFrac },
      uHeat: { value: new THREE.Vector4() },
      uSunDirW: atmosphere?.uniforms?.uSunDir ?? { value: new THREE.Vector3(0.3, 0.56, 0.76) },
      uSunE: atmosphere?.uniforms?.uSunColor ?? { value: new THREE.Vector3(4, 3.8, 3.4) },
    }
  }

  /** @param {boolean} baked  true for parked copies, whose pose is in the vertices */
  apply(m, baked = false) {
    m.metalnessMap = null
    m.roughnessMap = null
    m.aoMap = null
    m.metalness = 0
    m.roughness = 0.5
    m.envMapIntensity = 1
    // Both sides, but the shader throws the inside away everywhere forward of
    // the tail. The rudders stand clear of the fins by a finger's width, and
    // without the far skin's inside face you see daylight through the gap.
    m.side = THREE.DoubleSide
    m.shadowSide = THREE.BackSide
    if (m.normalScale) m.normalScale.set(0.55, 0.55)
    if (baked) m.normalMap = null
    for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = this.anisotropy
    m.defines = { ...m.defines, SKIN_K: this.k.toFixed(2) }
    if (baked) m.defines.BAKED_POSE = ''
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRest;
          varying vec3 vRestN;
          varying vec2 vSurf;
          attribute vec4 aSurf;
          #ifdef BAKED_POSE
            attribute vec3 aRest;
            attribute vec3 aRestN;
          #endif`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef BAKED_POSE
            vRest = aRest; vRestN = aRestN;
          #else
            vRest = position; vRestN = normal;
          #endif
          vSurf = aSurf.xy;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SKIN_PARS}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\n${SKIN_COLOUR}`)
        .replace('#include <roughnessmap_fragment>', SKIN_ROUGH)
        .replace('#include <metalnessmap_fragment>', SKIN_METAL)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SKIN_NORMAL}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SKIN_GLOW}`)
        .replace('#include <aomap_fragment>', SKIN_AO)
    }
    m.customProgramCacheKey = () => `tomcat-skin-${this.k}-${baked ? 'parked' : 'live'}`
    m.needsUpdate = true
    return m
  }

  dispose() {
    this._canvas?.removeEventListener('webglcontextrestored', this._onRestored)
    this.target.dispose()
    this.marks.dispose()
  }
}

/* ===================================================================== *
 *  Glass                                                                *
 * ===================================================================== */

/**
 * A canopy: nearly invisible face on, a mirror of the sky at a glance.
 *
 * Ordinary alpha blending cannot do that, because it fades the reflection along
 * with the glass. So the shader works in premultiplied colour: what the glass
 * reflects is added whole, and only the tint takes light away.
 */
export function glassMaterial(from) {
  const m = new THREE.MeshStandardMaterial({
    name: from?.name ?? 'Glass',
    color: 0x05080a,
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        {
          float nv = abs(dot(normal, normalize(vViewPosition)));
          float f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
          // The pilot is inside it. From there a canopy is something you look
          // through, and only a trace of the cockpit comes back off it.
          // Distance decides as well as facing, because the windscreen is a slab
          // with an outer face you can see from either side. No highlights at
          // all in there: the cockpit's own lamps burn a white oval into the
          // glass exactly where the heading tape is read.
          float inside = max(gl_FrontFacing ? 0.0 : 1.0, 1.0 - smoothstep(3.0, 4.5, length(vViewPosition)));
          vec3 shine = reflectedLight.indirectSpecular * mix(1.6, 0.04, inside)
                     + reflectedLight.directSpecular * 1.6 * (1.0 - inside);
          float a = mix(0.2 + 0.6 * f, 0.02, inside);
          outgoingLight = shine + vec3(0.010, 0.014, 0.015) * (1.0 - inside);
          diffuseColor.a = a;
        }
        gl_FragColor = vec4(outgoingLight, diffuseColor.a);`,
      )
      .replace('#include <premultiplied_alpha_fragment>', '')
  }
  m.customProgramCacheKey = () => 'tomcat-glass'
  return m
}
