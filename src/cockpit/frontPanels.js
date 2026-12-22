import * as THREE from 'three'

import { Panel, S, drumStrip } from './Panel.js'
import { INK } from './PanelAtlas.js'
import { IAS_DIAL, ID, SCALE, SET, TAPE } from './instruments.js'
import { LIVE } from './pitMaterial.js'
import { HSD_FACE, KNEE, PANEL, PEDESTAL, SLOPE, VDI_FACE } from './pitLayout.js'

/**
 * Everything ahead of the pilot: the F-14B front office.
 *
 *            fuel shut off | AOA |  weapons panel  | SWEEP | fuel shut off
 *                     VVI | MACH |       VDI       | ADI | UHF, VHF/UHF
 *   LAND        RADAR ALT | ALT  |                 | BDHI | ALR-67   TAKE OFF
 *         OIL NP HYD | RPM EGT FF|       HSD       | FUEL QTY | G, clock
 *   wheels, gear handle, fuel    | cabin, brakes |     hook handle, displays
 *
 * All of it is laid out in millimetres on its own plate, x to the right and y
 * up from the plate's top edge. The left is minus.
 */

const range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s)

/** Painted sheet, instrument cases, control boxes, and the black of a dial. */
const SHEET = '#aab0ae'
const CASE = '#16181a'
const BOX = '#17191b'
const FACE = '#070808'
const AMBER = '#d9971f'
const GLASS_GREEN = '#46f08a'
const WHITE = { c: [0.6, 0.595, 0.56], rough: 0.45, metal: 0, kind: 2 }

/* ------------------------------------------------------------------ *
 *  Where the plates are                                                *
 * ------------------------------------------------------------------ */

function leaning({ origin, tiltDeg }) {
  const m = new THREE.Matrix4().makeRotationX((-tiltDeg * Math.PI) / 180)
  m.setPosition(...origin)
  return m
}

/** A vertical console: y runs up the slope from where the side console starts. */
function slope(s) {
  const m = new THREE.Matrix4().makeRotationZ((s * SLOPE.rollDeg * Math.PI) / 180)
  m.multiply(new THREE.Matrix4().makeRotationX(((SLOPE.riseDeg - 90) * Math.PI) / 180))
  m.setPosition(s * SLOPE.x, SLOPE.y, SLOPE.z)
  return m
}

/** Tube faces: size, and where their middles are on their own bezels. */
export const VDI = { x: 0, y: -79, w: 140, h: 134, face: leaning(VDI_FACE) }
export const HSD = { x: 0, y: -93, w: 146, h: 146, face: leaning(HSD_FACE) }

/** How far each side of square-on the two big handles swing. */
export const SWING_DEG = 24
/** Middles of their slots, and how far behind the plate they hinge. */
const GEAR_SLOT = [14, 172, -65]
const HOOK_SLOT = [-40, 238, -45]
const pivot = (s, [x, y, z]) => ({
  at: new THREE.Vector3(x / 1000, y / 1000, z / 1000).applyMatrix4(slope(s)),
  q: new THREE.Quaternion().setFromRotationMatrix(slope(s)),
})
export const GEAR_PIVOT = pivot(-1, GEAR_SLOT)
export const HOOK_PIVOT = pivot(1, HOOK_SLOT)

/* ------------------------------------------------------------------ *
 *  Hardware these panels share                                         *
 * ------------------------------------------------------------------ */

/** A rectangle with its corners cut, the outline of every instrument case. */
const chamfer = (w, h, c) => {
  const [a, b] = [w / 2, h / 2]
  if (!c) return [[-a, -b], [a, -b], [a, b], [-a, b]]
  return [[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c]]
}

/** A small panel screw, printed: there are two hundred of them up here. */
const screws = (p, ...at) => {
  for (const [x, y, r = 1.9, c = '#5d6264'] of at) {
    const a = ((x * 37 + y * 91) % 180) * (Math.PI / 180)
    p.circle(x, y - 0.3, r * 1.25, 'rgba(0,0,0,0.5)')
    p.circle(x, y, r, c)
    p.line(x - Math.cos(a) * r, y - Math.sin(a) * r, x + Math.cos(a) * r, y + Math.sin(a) * r, '#0c0d0e', 0.5)
  }
}

/**
 * A block standing `t` proud of its panel with its face printed from the
 * panel's own sheet. `shape` is an outline, or [width, height, corner].
 */
function block(P, x, y, shape, t, base, draw, o = {}) {
  const out = Array.isArray(shape[0]) ? shape : chamfer(...shape)
  const xs = out.map((q) => q[0])
  const ys = out.map((q) => q[1])
  const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
  P.art((p) => {
    if (o.shade !== 0) p.halo(out.map(([a, b]) => [x + a, y + b]), Math.min(7, 2 + t * 1.1), o.shade ?? 0.5)
    p.path(out.map(([a, b]) => [x + a, y + b]), base)
    if (o.age) p.age(w, h, o.age, x, y)
    draw?.(p)
  })
  P.make((B, L, uv) =>
    B.move(x, y, o.z ?? 0, () =>
      B.with({ ...S.white, rough: o.rough ?? 0.46 }, () => B.plate(out, t, o.bevel ?? Math.min(0.8, t * 0.4), (a, b) => uv(a + x, b + y), [])),
    ),
  )
  return P
}

/** Height of an instrument's face above the sheet it is bolted to. */
const T = 5

/** A round instrument in its square black case. `face` draws about the middle. */
function inst(P, x, y, w, h, r, face, o = {}) {
  const c = o.cut ?? w * 0.17
  block(P, x, y, [w, h, c], T, CASE, (p) => {
    const [a, b] = [w / 2 - c * 0.52 - 1.4, h / 2 - c * 0.52 - 1.4]
    if (r > 20) screws(p, [x - a, y - b], [x + a, y - b], [x - a, y + b], [x + a, y + b])
    p.circle(x, y, r + 1, '#000')
    p.g.save()
    p.g.translate(x, -y)
    p.circle(0, 0, r, FACE)
    face(p)
    p.g.restore()
  })
  P.make((B) => B.move(x, y, T - 0.2, () => B.with(S.bezel, () => B.ring(r + (o.lip ?? 2.6), r, 2.6, 0.7, r > 25 ? 26 : 16))))
}

/** A needle `z` above an instrument's face. */
const needle = (P, x, y, id, len, o = {}) => P.needle(x, y, id, len, { ...o, z: T + (o.z ?? 1.2) })

/** White bars that climb a scale. */
function bar(P, x, y0, w, h, id, z = T + 0.4) {
  P.make((B, L) =>
    L.live(LIVE.BAR, id, 0, [0, 0, 0], false, () => L.with(S.needle, () => L.card(x, y0 + h / 2, z, w, h, null, [0, 0, 1, 1]))),
  )
}

/** Something printed in light: it is always on, and it does not need the sun. */
function glow(P, x, y, w, h, z, draw, gain = 2.2) {
  P.make((B, L) => {
    const c = P.kit.A.piece(w, h, (p) => {
      p.fill('#030403')
      draw(p)
    }, P.o.density)
    L.live(LIVE.LAMP, ID.L_SCREEN, gain, [0, 0, 0], false, () => L.with(S.print, () => L.card(x, y, z, w, h, c.rect)))
  })
}

/** Rows of legend lights with nothing to say, which is how you want them. */
function legends(P, x, y, w, h, pitch, list, ink, { bg = '#1b1d1f', live = {} } = {}) {
  const n = list.length
  const H = n * pitch
  block(P, x, y - H / 2 + pitch / 2, [w + 4, H + 2.6, 1.2], 2.2, '#0b0c0d', (p) =>
    list.forEach((t, i) => {
      const yy = y - i * pitch
      p.rect(x, yy, w, h, bg, 0.6)
      p.frame(x, yy, w, h, '#2c2f31', 0.3, 0.6)
      if (t) p.text(t, x, yy, Math.min(2.6, h * 0.42), ink?.[i] ?? '#57221b', 'center', 700, 0.86)
    }),
  )
  // The ones with a job have a glass of their own over the print, the same to
  // look at until it lights: then the bar is bright and the letters are not.
  P.make((B, L) => {
    for (const [i, id] of Object.entries(live)) {
      const c = P.kit.A.piece(w - 1, h - 1, (p) => {
        p.fill(bg)
        p.text(list[i], 0, 0, Math.min(2.6, h * 0.42), ink?.[i] ?? '#57221b', 'center', 700, 0.86)
      }, P.o.density)
      L.live(LIVE.LAMP, id, 45, [0, 0, 0], false, () => L.with(S.print, () => L.card(x, y - i * pitch, 2.35, w - 1, h - 1, c.rect)))
    }
  })
}

/** A round push-button in a square seat. Pressed, it sits turned to a diamond. */
function mode(P, x, y, label, on, o = {}) {
  const a = o.a ?? 11
  const seat = o.seat ?? a * 0.54
  P.art((p) => {
    p.shade(x, y, a * 0.8, 0.6)
    p.text(label, x + (o.dx ?? 0), y + (o.dy ?? a * 0.9), o.mm ?? 2.7, INK, o.align ?? 'center', 700)
  })
  P.make((B) =>
    B.move(x, y, 0, () => {
      B.with(S.darkMetal, () => B.lathe([[seat, 0], [seat, 1], [seat - 0.9, 1.4], [0, 1.4]], 12))
      B.turn('z', on ? 45 : 0, () => B.with(on ? WHITE : S.greyLight, () => B.slab(a * 0.58, a * 0.58, on ? 2.6 : 4.6, 0.5)))
    }),
  )
}

/** A ball-ended knob with a white cap, as the display bezels wear. */
function capped(P, x, y, r, at = 0, cap = WHITE) {
  P.art((p) => p.shade(x, y, r * 1.8, 0.6))
  P.make((B) =>
    B.move(x, y, 0, () => {
      B.with(S.darkMetal, () => B.lathe([[r * 1.12, 0], [r * 1.12, 1.6], [r, 2.2], [0, 2.2]], 12))
      B.with(cap, () => B.lathe([[r * 0.86, 2], [r * 0.82, 8.6], [r * 0.66, 9.6], [0, 9.6]], 12, (k) => (k === 1 ? 0.5 : 0)))
      B.turn('z', -at, () => B.with({ ...S.rubber, wear: 0 }, () => B.card(0, r * 0.3, 9.7, 0.9, r * 0.9)))
    }),
  )
}

/** Mirror a list of points left to right, keeping it the same way round. */
const flip = (pts) => pts.map(([x, y]) => [-x, y]).reverse()

/* ------------------------------------------------------------------ *
 *  Counter wheels                                                      *
 * ------------------------------------------------------------------ */

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

function strips(A) {
  const boxed = (word) => (p, y) => {
    p.rect(0, y, 13, 12, '#dfe0da')
    p.rect(0, y, 11.4, 10.4, '#0b0c0d')
    p.rect(0, y, 10.4, 9.4, '#dfe0da')
    p.text(word, 0, y, 5, '#0b0c0d', 'center', 700)
  }
  // Diagonal stripes: off, unsafe, or on its way.
  const pole = (p, y) => {
    p.g.save()
    p.g.beginPath()
    p.g.rect(-6.5, -y - 6, 13, 12)
    p.g.clip()
    p.rect(0, y, 13, 12, '#0b0c0d')
    for (let i = -5; i < 6; i++) p.path([[i * 5 - 6, y + 6], [i * 5 - 3.6, y + 6], [i * 5 + 8.4, y - 6], [i * 5 + 6, y - 6]], '#dfe0da')
    p.g.restore()
  }
  const tyre = (p, y) => {
    p.rect(0, y, 13, 12, '#dfe0da')
    p.g.save()
    p.g.translate(0, -y)
    p.g.scale(0.72, 1)
    p.circle(0, 0, 5, '#0b0c0d')
    p.circle(0, 0, 4, '#dfe0da')
    p.g.restore()
    for (const x of [-1.5, 0, 1.5]) p.rect(x, y, 0.8, 5.4, '#0b0c0d')
  }
  const dots = (p, y) => {
    p.rect(0, y, 13, 12, '#dfe0da')
    for (const x of [-3.8, 0, 3.8]) for (const d of [-3.5, 0, 3.5]) p.circle(x, y + d, 1.15, '#0b0c0d')
  }
  const boards = (p, y) => {
    p.rect(0, y, 13, 12, '#dfe0da')
    p.rect(0, y, 10, 9.2, '#0b0c0d')
    p.rect(0, y - 3.6, 2.6, 2.4, '#dfe0da', 1)
  }
  // The leading edge, in and out: the wing in the picture beside it is the rest.
  const slatIn = (p, y) => {
    p.rect(0, y, 13, 12, FACE)
    p.path([[6.5, y - 2], [-4.6, y - 2], [-5.8, y - 0.9], [-4.4, y + 0.6], [0, y + 1.7], [6.5, y + 2.2]], INK)
  }
  const slatOut = (p, y) => {
    p.rect(0, y, 13, 12, FACE)
    p.path([[-5.8, y - 3.6], [-4.6, y - 4.6], [-2.8, y - 3.8], [-0.4, y - 0.4], [1, y + 1.6], [-2.6, y - 0.2], [-5, y - 2]], INK)
  }
  const dark = { bg: '#050606' }
  return {
    big: drumStrip(A, DIGITS, 6, 9, 6, dark),
    mid: drumStrip(A, DIGITS, 5, 7.6, 4.9, dark),
    light: drumStrip(A, DIGITS, 6, 9, 6, { bg: '#dcddd6', ink: '#0a0b0c' }),
    gear: drumStrip(A, [boxed('UP'), pole, tyre], 13, 12, 5),
    brake: drumStrip(A, [boxed('IN'), dots, boards], 13, 12, 5),
    slat: drumStrip(A, [slatIn, pole, slatOut], 13, 12, 5),
    spoiler: drumStrip(A, [(p, y) => p.text('DN', 0, y, 3.4, INK, 'center', 700), (p, y) => p.path([[-3, y - 2.4], [3, y - 2.4], [0, y + 2.6]], INK), (p, y) => p.path([[-3, y + 2.4], [3, y + 2.4], [0, y - 2.6]], INK)], 7.4, 7, 3.4, dark),
    ralt: drumStrip(A, [(p, y) => p.rect(0, y, 11, 5.4, FACE), (p, y) => {
      p.rect(0, y, 11, 5.4, '#d9a514')
      p.text('OFF', 0, y, 3.4, '#0b0c0d', 'center', 700)
    }], 11, 5.4, 3),
  }
}

/* ------------------------------------------------------------------ *
 *  Left instrument panel                                               *
 * ------------------------------------------------------------------ */

/** The sheet either side of the stack, cut away under the drape of the coaming. */
const LEFT_SHEET = [[-404, -292], [-126, -292], [-126, 8], [-212, 8], [-344, -83], [-404, -141]]

/** The two fire handles: a wedge each, because that is the room there is. */
function shutOff(P, s) {
  const out = [[-293, -113], [-205, -113], [-205, -60], [-224, -60]]
  const put = s < 0 ? out : flip(out)
  block(P, 0, 0, put, 9, CASE, (p) => {
    p.hazard(put, { w: 5, pitch: 8 })
    p.text('FUEL\nSHUT\nOFF', s * 217.6, -80, 3.6, INK, 'center', 700)
    p.text('PULL', s * 217.8, -100, 5, INK, 'center', 700, 0.86)
    p.line(s * 226.6, -104, s * 226.6, -76, INK, 0.5)
    p.text('FIRE EXT SW', s * 250, -103, 3.2, INK, 'center', 700, 0.86)
    // Turn it and the bottle goes off: a curved arrow, over the top and down
    // towards PULL on either side of the cockpit.
    p.arc(s * 246, -96, 9.5, s < 0 ? -20 : -80, s < 0 ? 80 : 20, INK, 1.4)
    p.path([[s * 238, -96], [s * 233.6, -92], [s * 242, -91]], INK)
  }, { bevel: 1.6 })
}

function placard(P, s, title, lines) {
  const out = [[-385, -284], [-315, -284], [-315, -186], [-343, -186], [-385, -226]]
  block(P, 0, 0, s < 0 ? out : flip(out), 1.4, '#101213', (p) => {
    p.text(title, s * 333, -192, 4.4, INK, 'center', 700)
    p.line(s * 333 - 12, -195.4, s * 333 + 12, -195.4, INK, 0.5)
    const step = 76 / lines.length
    lines.forEach((t, i) => p.text(t, s * 319, -201 - i * step, Math.min(4.2, step * 0.6), INK, s < 0 ? 'right' : 'left', 700, 0.86))
    screws(p, [s * 379, -279, 1.6], [s * 379, -231, 1.6])
  })
}

/** A flat ring, or part of one, facing out of the panel. Degrees as on a dial. */
function band(G, x, y, z, r0, r1, a0, a1, n, uv) {
  const pt = (r, deg) => [x + Math.sin((deg * Math.PI) / 180) * r, y + Math.cos((deg * Math.PI) / 180) * r]
  for (let i = 0; i < n; i++) {
    const [t0, t1] = [a0 + ((a1 - a0) * i) / n, a0 + ((a1 - a0) * (i + 1)) / n]
    const q = [pt(r0, t0), pt(r1, t0), pt(r1, t1), pt(r0, t1)]
    G.poly(q.map(([u, v]) => [u, v, z]), [0, 0, 1], 0, uv && q.map(([u, v]) => uv(u, v)))
  }
}

/**
 * Airspeed and Mach, one pointer for three scales.
 *
 * Round the rim, 80 to 200 knots: that part is fixed, and it is where the
 * aeroplane lands. The rest of the rim is the Mach ring, which turns, and
 * slides away under the fixed part. The knots from 200 up are inside both,
 * behind a mask that goes round with the pointer and has a window in it, so
 * there is never more than one stretch of them to read.
 *
 * The pointer is in two pieces with nothing between them, because what would be
 * between them is the number.
 */
function airspeed(P, x, y) {
  const r = 38
  const a = SCALE.ias
  const { mask, window: open, ring: inner, edge: [e0, e1] } = IAS_DIAL
  inst(P, x, y, 86, 86, r, (p) => {
    // Ten knots to a mark, and the long ones are the ones with a figure.
    p.ticks(0, 0, r - 3.8, r - 0.6, IAS_DIAL.low, a, INK, 0.75)
    p.ticks(0, 0, r - 5.4, r - 0.6, [80, 100, 150], a, INK, 0.95)
    for (const v of [80, 100, 120, 150]) {
      const t = (a(v) * Math.PI) / 180
      p.text(v / 10, Math.sin(t) * (r - 9.4), Math.cos(t) * (r - 9.4), 4.6, INK, 'center', 600, 0.8)
    }
    // A little right of the middle, to be clear of the Mach figure going by.
    p.text('KNOTS', 3.1, r - 8.4, 2.7, INK, 'center', 600, 0.84)
    p.text('X 10', 3.3, r - 12.4, 2.5, INK, 'center', 600, 0.84)
    // Two hundred knots, where one scale hands over to the other.
    p.ticks(0, 0, mask + 0.9, r - 1.6, [200], a, INK, 1.1)
    p.ticks(0, 0, mask - 2.8, mask - 0.3, IAS_DIAL.high, a, INK, 0.4)
    p.ticks(0, 0, mask - 4, mask - 0.3, IAS_DIAL.fifties, a, INK, 0.95)
    for (const v of IAS_DIAL.figures) {
      const t = (a(v) * Math.PI) / 180
      p.text(v / 10, Math.sin(t) * 15.2, Math.cos(t) * 15.2, 5, INK, 'center', 700, 0.68)
    }
    ;[...'MACH'].forEach((c, i) => {
      const t = 151 - i * 7.4
      p.text(c, Math.sin((t * Math.PI) / 180) * (mask + 1.5), Math.cos((t * Math.PI) / 180) * (mask + 1.5), 2.1, INK, 'center', 700, 0.86, 180 - t)
    })
  })
  const ring = P.kit.A.piece(r * 2, r * 2, (p) => {
    p.fill(FACE)
    const m = SCALE.mach
    p.ticks(0, 0, r - 4, r - 0.6, IAS_DIAL.mach, m, INK, 0.55)
    p.ticks(0, 0, r - 5.2, r - 0.6, IAS_DIAL.machFigures, m, INK, 1)
    // Read from the rim inward, so they stand upright at nine o'clock.
    for (const v of IAS_DIAL.machFigures) {
      const t = (m(v) * Math.PI) / 180
      p.text(v < 1 ? `.${Math.round(v * 10)}` : v.toFixed(1), Math.sin(t) * (r - 9.1), Math.cos(t) * (r - 9.1), 4.4, INK, 'center', 600, 0.8, 270 - m(v))
    }
  }, 1.4)
  P.make((B, L, uv) => {
    const live = (id, fn) => L.live(LIVE.SPIN, id, 1, [x, y, T], false, fn)
    live(ID.MACHR, () => L.with(S.print, () => band(L, x, y, T + 0.4, inner, r - 0.1, 0, 360, 36, (u, v) => ring.uv(u - x, v - y))))
    // The fixed part, over the top of the ring, printed with the dial's own print.
    B.with({ ...S.white, rough: 0.46 }, () => band(B, x, y, T + 0.8, inner - 0.2, r + 0.2, e0, e1, 14, uv))
    live(ID.IAS, () => {
      L.with({ c: [0.0045, 0.0048, 0.005], rough: 0.5, metal: 0, kind: 5 }, () => {
        band(L, x, y, T + 0.6, 0, 5, 0, 360, 12)
        band(L, x, y, T + 0.6, 5, mask, open, 360 - open, 20)
      })
      L.with(S.needle, () => {
        const z = T + 1.6
        const [tip, w] = [r - 3.2, 1.15]
        L.poly([[x, y + mask + 0.2, z], [x + w, y + mask + 3.6, z], [x + w * 0.8, y + tip - 4.6, z], [x, y + tip, z], [x - w * 0.8, y + tip - 4.6, z], [x - w, y + mask + 3.6, z]], [0, 0, 1])
        L.poly([[x - w, y - 1, z], [x + w, y - 1, z], [x + w, y + 7.4, z], [x, y + 10.8, z], [x - w, y + 7.4, z]], [0, 0, 1])
      })
    })
    // Bugs on the rim: one for the speed, one for the Mach.
    B.with(S.needle, () => {
      for (const v of [a(134), 262]) {
        const t = (v * Math.PI) / 180
        const at = (q, d) => [x + Math.sin(t + d) * q, y + Math.cos(t + d) * q, T + 1.4]
        B.poly([at(r + 1, -0.045), at(r + 1, 0.045), at(r - 3, 0)], [0, 0, 1])
      }
    })
  })
  P.knob(x - 37, y - 37, 5, 20, { h: 12 })
}

function leftPanel(kit, D) {
  const P = new Panel(kit, { corners: LEFT_SHEET, r: 4, base: SHEET, density: 1.3, age: 0.7, screws: false })
  P.art((p) => screws(p, [-131, -114, 2.4], [-215, -4, 2.4], [-300, -128, 2.4], [-398, -150, 2.4], [-398, -286, 2.4], [-310, -190, 2.4], [-132, -288, 2.4], [-298, -196, 2.4], [-390, -200, 2.4]))
  shutOff(P, -1)

  // Angle of attack. Fifteen is the only number anybody looks at.
  {
    const [x, y, w, h] = [-180, -57, 46, 114]
    const [y0, H] = [y - 50, 90]
    block(P, x, y, [w, h, 5], 9, CASE, (p) => {
      screws(p, [x - 18, y + 52], [x + 18, y + 52], [x - 18.6, y - 53.4, 1.6], [x + 18.6, y - 53.4, 1.6])
      p.text('AOA', x, y + 51, 4.4, INK, 'center', 700)
      p.text('UNITS', x, y + 46, 2.8)
      p.rect(x + 1, y - 5, 34, H + 6, FACE, 1)
      const at = (u) => y0 + TAPE.aoa(u) * H
      p.rect(x + 4, y0 + H / 2, 4.4, H, '#020202')
      for (let u = 0; u <= 30; u++) {
        const l = u % 5 ? 2.6 : 4.4
        p.line(x + 1, at(u), x + 1 - l, at(u), INK, u % 5 ? 0.45 : 0.8)
        p.line(x + 7, at(u), x + 7 + l, at(u), INK, u % 5 ? 0.45 : 0.8)
      }
      for (const u of [0, 10, 20, 30]) p.text(String(u), x - 9.4, at(u), 5.4, INK, 'center', 700)
      // Climb, cruise and the stall, for reference; and right across, on speed.
      p.rect(x + 14.4, at(5), 2.8, 2.8, AMBER)
      p.path([[x + 12.6, at(8.5)], [x + 16.2, at(8.5) + 1.8], [x + 16.2, at(8.5) - 1.8]], AMBER)
      for (let i = 0; i < 3; i++) p.line(x + 12.6, at(29) - 0.6 + i * 1.5, x + 16.4, at(29) + 1.4 + i * 1.5, INK, 0.7)
      p.rect(x + 4, at(15), 25, 1.5, INK)
    }, { bevel: 1.4 })
    bar(P, x + 4, y0, 3.8, H, ID.AOA, 9.5)
  }
  airspeed(P, -175, -162)
  // Vertical speed: opened out for the first thousand feet a minute.
  {
    const [x, y, r] = [-254, -160, 29]
    const a = SCALE.vvi
    inst(P, x, y, 66, 66, r, (p) => {
      p.ticks(0, 0, r - 3, r - 0.5, [...range(-1000, 1000, 100), ...range(-6000, -1500, 500), ...range(1500, 6000, 500)], a, INK, 0.45)
      p.ticks(0, 0, r - 5, r - 0.5, [-6000, -4000, -2000, -1000, -500, 0, 500, 1000, 2000, 4000, 6000], a, INK, 0.9)
      p.numbers(0, 0, r - 9, [-4000, -2000, -1000, 1000, 2000, 4000], a, 5.4, (v) => String(Math.abs(v) / 1000))
      p.numbers(0, 0, r - 8.4, [-500, 500], a, 4.2, () => '.5')
      p.text('6', r - 8, 0, 5.4, INK, 'center', 700)
      p.text('UP', -17.4, 6, 3)
      p.text('DOWN', -15.6, -6, 3)
      // Above the middle, where neither the hub nor the tail gets in front of it.
      p.text('1000 FT PER MIN', 1.4, 6.4, 1.9, INK, 'center', 600, 1)
    }, { cut: 7 })
    needle(P, x, y, ID.VVI, r - 3, { w: 1.8 })
  }
  // Radar altimeter: half the dial for the last three hundred feet.
  {
    const [x, y, r] = [-264, -249, 37]
    const a = SCALE.ralt
    inst(P, x, y, 86, 86, r, (p) => {
      p.ticks(0, 0, r - 3.6, r - 0.5, [...range(0, 400, 10), ...range(400, 1000, 50), ...range(1000, 5000, 500)], a, INK, 0.4)
      p.ticks(0, 0, r - 6, r - 0.5, [0, 50, 100, 150, 200, 250, 300, 350, 400, 500, 600, 800, 1000, 2000, 3000, 4000, 5000], a, INK, 0.9)
      p.text('0', 0, r - 10, 5.4, INK, 'center', 700)
      p.numbers(0, 0, r - 11.4, [100, 200, 300, 400], a, 5.2)
      p.numbers(0, 0, r - 11, [600, 800], a, 4)
      p.numbers(0, 0, r - 11.4, [1000, 2000, 3000, 4000, 5000], a, 3.6)
      p.text('RADAR\nALTITUDE', 0, 12.4, 3.2)
      p.text('FEET', 0, -8, 2.8)
      p.rect(0, -14.4, 12.4, 6.8, '#000')
    }, { cut: 17 })
    P.wheel(x, y - 14.4, ID.L_RALTOFF, D.ralt, 11, 5.4, T + 0.3)
    needle(P, x, y, ID.RALT, r - 3, { w: 2 })
    // The low-altitude bug, set for the last look at the ball.
    P.make((B) =>
      B.with(S.needle, () => {
        const t = (a(SET.lowAltFt) * Math.PI) / 180
        const at = (q, d) => [x + Math.sin(t + d) * q, y + Math.cos(t + d) * q, T + 2]
        B.poly([at(r + 1.4, -0.075), at(r + 1.4, 0.075), at(r - 4.6, 0)], [0, 0, 1])
      }),
    )
    // Both lights are let into the dial, under the sweep of the pointer.
    lamp(P, x - 14.6, y - 8.6, 2.6, ID.L_LOWALT, '#ff2a1a', T, 0.9)
    dead(P, x + 14.2, y + 0.8, 1.3, '#123d22', T, 0.9)
    P.knob(x - 33, y - 36, 5.4, -30, { h: 13 })
  }
  // Altimeter: one pointer for the hundreds, wheels for the thousands.
  {
    const [x, y, r] = [-175, -249, 38]
    inst(P, x, y, 86, 86, r, (p) => {
      const a = (v) => v * 36
      p.ticks(0, 0, r - 4.2, r - 0.5, range(0.5, 9.5, 1), a, INK, 0.6)
      p.ticks(0, 0, r - 6.6, r - 0.5, range(0, 9, 1), a, INK, 1.1)
      p.numbers(0, 0, r - 11.4, range(0, 9, 1), a, 7)
      p.text('ALT', 9, 15, 4)
      p.rect(-15.6, 0, 25.4, 9.6, INK, 0.6)
      p.rect(-20.6, 0, 14.4, 8.2, '#050606', 0.4)
      p.rect(-8.6, 0, 8.6, 15.4, INK, 0.6)
      p.text('1000 FT', -17.8, -6.3, 1.9)
      p.text('100 FT', -7.4, -10.2, 1.9)
      p.rect(14.4, -4.2, 15, 6.6, '#000', 0.4)
      p.frame(14.4, -4.2, 15, 6.6, '#55595a', 0.3, 0.4)
      ;[...'2992'].forEach((c, i) => p.text(c, 9.2 + i * 3.5, -4.2, 4.4, INK, 'center', 700))
      p.text('IN HG', 14.4, 1.4, 2.4)
    }, { cut: 9 })
    P.wheel(x - 24, y, ID.ALT10K, D.big, 6.4, 8, T + 0.3)
    P.wheel(x - 17, y, ID.ALT1K, D.big, 6.4, 8, T + 0.3)
    P.wheel(x - 8.6, y, ID.ALT100, D.light, 7.2, 14, T + 0.3)
    needle(P, x, y, ID.ALT, r - 5, { w: 2.2, z: 1.6, tail: 0 })
    P.knob(x - 36, y - 36, 5.4, 10, { h: 13 })
    // The lever hangs over the bottom corner of the case, with a word for each
    // way it goes: along the edge to the left of it, and down the side above.
    P.art((p) => {
      p.text('RESET', x + 26.4, y - 40.2, 2.1, INK, 'center', 700)
      ;[...'STDBY'].forEach((c, i) => p.text(c, x + 40.9, y - 17.4 - i * 2.4, 1.9, INK, 'center', 700))
    })
    P.make((B) => B.move(x + 36.4, y - 33.6, T, () => B.with(S.knob, () => {
      B.lathe([[3.1, 0], [3.1, 8.6], [2.5, 9.4], [0, 9.4]], 12)
      B.move(0, -6, 5, () => B.slab(3.8, 12, 4.4, 0.8))
    })))
  }
  placard(P, -1, 'LAND', ['ARMT', 'FUEL', 'HOOK', 'ANTI SKID', 'WINGS', 'WHEELS', 'FLAPS', 'AUTO PILOT', 'AUTO THROT', 'DLC', 'HARNESS'])
  P.finish(leaning(PANEL))
}

/** A round jewel. Unlit it is dark glass; the light is for when it matters. */
function lamp(P, x, y, r, id, color, z = 0, h = 4.6) {
  P.art((p) => p.shade(x, y, r * 2, 0.5))
  P.make((B, L) => {
    B.move(x, y, z, () => B.with(S.darkMetal, () => B.ring(r + Math.min(1.2, r * 0.3), r, h, Math.min(0.5, h * 0.3), 12)))
    const c = new THREE.Color(color)
    L.live(LIVE.LAMP, id, 60, [0, 0, 0], false, () =>
      L.with({ c: [c.r * 0.05 + 0.004, c.g * 0.05 + 0.002, c.b * 0.05 + 0.002], rough: 0.2, metal: 0, kind: 5 }, () => L.move(x, y, z + h * 0.78, () => L.disc(r, 0, null, 12))),
    )
  })
}

function dead(P, x, y, r, color, z = 0, h = 4.6) {
  P.art((p) => p.shade(x, y, r * 2, 0.5))
  const c = new THREE.Color(color)
  P.make((B) =>
    B.move(x, y, z, () => {
      B.with(S.darkMetal, () => B.ring(r + Math.min(1.2, r * 0.3), r, h, Math.min(0.5, h * 0.3), 12))
      B.with({ c: [c.r, c.g, c.b], rough: 0.2, metal: 0, kind: 5 }, () => B.disc(r, h * 0.78, null, 12))
    }),
  )
}

/* ------------------------------------------------------------------ *
 *  Right instrument panel                                              *
 * ------------------------------------------------------------------ */

function rightPanel(kit, D) {
  const P = new Panel(kit, { corners: flip(LEFT_SHEET), r: 4, base: SHEET, density: 1.3, age: 0.7, screws: false })
  P.art((p) => screws(p, [131, -114, 2.4], [215, -4, 2.4], [306, -128, 2.4], [398, -150, 2.4], [398, -286, 2.4], [131, -200, 2.4], [310, -198, 2.4], [390, -200, 2.4]))
  shutOff(P, 1)

  // Wing sweep. Both bars stand on the aft end of the scale: the outboard one
  // reaches up to where the wings are told to be, the one beside the figures to
  // where they are. The pointer is the programme, which with the handle left in
  // AUTO is the same thing as what they are told.
  {
    const [x, y, w, h] = [180, -57, 46, 114]
    const [y0, H] = [y - 49, 88]
    block(P, x, y, [w, h, 5], 9, CASE, (p) => {
      screws(p, [x - 18.6, y + 51.6], [x + 18.6, y + 51.6], [x - 18.6, y - 53.4, 1.6], [x + 18.6, y - 53.4, 1.6])
      p.text('SWEEP', x, y + 48.4, 4.6, INK, 'center', 700)
      p.rect(x, y - 5, 37, H + 6, FACE, 1)
      const at = (d) => y0 + (1 - TAPE.sweep(d)) * H
      p.rect(x - 9.6, y0 + H / 2, 3.4, H, '#020202')
      p.rect(x - 4.4, y0 + H / 2, 3.4, H, '#020202')
      for (let d = 20; d <= 68; d += 2) p.line(x - 2, at(d), x - 2 + (d % 10 ? 1.6 : 3), at(d), INK, d % 10 ? 0.4 : 0.8)
      for (const d of [20, 30, 40, 50, 60, 68]) p.text(String(d), x + 4.8, at(d), 4, INK, 'center', 700)
      // Five little windows, and a word in the one that applies.
      ;['OFF', 'AUTO', 'MAN', 'EMER', 'OVER'].forEach((t, i) => {
        const yy = y0 + H / 2 + (2 - i) * 18.4
        p.rect(x + 13.8, yy, 7.4, 16.8, '#0d0f10', 0.5)
        p.text([...t].join('\n'), x + 13.8, yy, 2.7, t === 'AUTO' ? '#e8eadf' : '#1b1e20', 'center', 700, 0.9)
      })
    }, { bevel: 1.4 })
    bar(P, x - 9.6, y0, 2.8, H, ID.SWEEP_CMD, 9.5)
    bar(P, x - 4.4, y0, 2.8, H, ID.SWEEP, 9.5)
    P.make((B, L) =>
      L.live(LIVE.SLIDE, ID.SWEEP_CMD, H / 1000, [0, 1, 0], true, () =>
        L.with(S.needle, () => L.poly([[x - 16.4, y0 + 2.6, 9.7], [x - 16.4, y0 - 2.6, 9.7], [x - 11.8, y0, 9.7]], [0, 0, 1])),
      ),
    )
  }
  block(P, 178, -125, [84, 14, 1.5], 2, CASE, (p) => {
    p.text('BUNO  161434', 174, -125, 5, INK, 'center', 600)
    screws(p, [141, -125, 1.7], [215, -125, 1.7])
  })
  // Standby attitude: its own gyro, for the day the VDI goes dark.
  {
    const [x, y, r] = [172, -170, 30]
    const PX = 0.92 // mm of ball a degree
    const H = 180
    const ball = kit.A.piece(60, H, (p) => {
      p.rect(0, H / 4, 60, H / 2 + 1, '#a9b8c1')
      p.rect(0, -H / 4, 60, H / 2 + 1, '#0c0d0e')
      p.line(-30, 0, 30, 0, INK, 1)
      for (let d = 10; d <= 80; d += 10) {
        const l = d % 30 ? 9 : 15
        p.line(-l, d * PX, l, d * PX, '#14181b', 0.6)
        p.line(-l, -d * PX, l, -d * PX, INK, 0.6)
        p.line(-4, (d - 5) * PX, 4, (d - 5) * PX, '#14181b', 0.5)
        p.line(-4, -(d - 5) * PX, 4, -(d - 5) * PX, INK, 0.5)
      }
      p.rect(0, 14 * PX, 21, 4.6, '#a9b8c1')
      p.text('CLIMB', 0, 14 * PX, 4, '#14181b', 'center', 700)
      p.rect(0, -14 * PX, 18, 4.6, '#0c0d0e')
      p.text('DIVE', 0, -14 * PX, 4, INK, 'center', 700)
    }, 1.1)
    inst(P, x, y, 70, 70, r, (p) => {
      p.ticks(0, 0, r - 3.6, r - 0.5, [-90, -60, -30, -20, -10, 10, 20, 30, 60, 90], (v) => v, INK, 0.9)
      p.path([[-2.4, r - 0.4], [2.4, r - 0.4], [0, r - 4.4]], INK)
    }, { cut: 8 })
    const q = ball.rect
    P.make((B, L) => {
      L.live(LIVE.BALL, ID.ROLL, (PX * (q[3] - q[1])) / H, [x, y, 0], false, () =>
        L.with(S.face, () =>
          L.move(x, y, T, () =>
            L.disc(r - 4.4, 0.5, (a, b) => [(q[0] + q[2]) / 2 + (a / 60) * (q[2] - q[0]), (q[1] + q[3]) / 2 + (b / H) * (q[3] - q[1])], 24),
          ),
        ),
      )
      L.live(LIVE.SPIN, ID.ROLL, 1, [x, y, T], false, () =>
        L.with(S.needle, () => L.poly([[x - 1.9, y + r - 9, T + 0.8], [x + 1.9, y + r - 9, T + 0.8], [x, y + r - 4.6, T + 0.8]], [0, 0, 1])),
      )
      B.with(S.needle, () => {
        for (const s of [-1, 1]) B.move(x + s * 11, y, T + 1.6, () => B.slab(11, 1.5, 0.6, 0.2))
        B.move(x, y, T + 1.6, () => B.slab(1.7, 1.7, 0.6, 0.2))
      })
    })
    P.knob(x + 28, y - 28, 6, 60, { h: 14 })
  }
  // What the two radios are tuned to.
  const readout = (y, title, freq, dim) => {
    const x = 262
    block(P, x, y, [86, 32, 4], 8, CASE, (p) => {
      p.rect(x, y + 5.6, 52, 13.4, '#020302', 1)
      p.text(title, x, y - 7, 4.4, INK, 'center', 600)
      p.text('TEST', x - 21, y - 12.4, 2.8)
      p.text(dim, x + 20, y - 12.4, 2.8)
      screws(p, [x - 37, y + 9], [x + 37, y + 9], [x - 37, y - 10], [x + 37, y - 11])
    }, { bevel: 1.2 })
    glow(P, x, y + 5.6, 48, 11, 8.3, (p) => p.seven(freq, 0, 0, 8, GLASS_GREEN, '#0a1a10'), 1.6)
    P.make((B) => {
      B.move(x - 25, y - 7, 8, () => B.with(S.knob, () => B.lathe([[3, 0], [3, 3], [2.4, 3.8], [0, 3.8]], 10)))
      B.move(x + 32, y - 7, 8, () => B.with(WHITE, () => B.lathe([[4.2, 0], [4, 8], [3.2, 9], [0, 9]], 12)))
    })
  }
  readout(-151, 'UHF', '264.000', 'DIM')
  readout(-186, 'VHF/UHF', '282.800', 'BRT')
  // Bearing, distance, heading: the broad pointer is always on the ship.
  {
    const [x, y, r] = [176, -249, 37]
    const card = kit.A.piece(r * 2, r * 2, (p) => {
      p.circle(0, 0, r, FACE)
      p.ticks(0, 0, r - 3.4, r - 0.6, range(0, 355, 5), (v) => v, INK, 0.45)
      p.ticks(0, 0, r - 5.6, r - 0.6, range(0, 350, 10), (v) => v, INK, 0.9)
      for (let d = 0; d < 360; d += 30) {
        const t = (d * Math.PI) / 180
        p.text(d / 10, Math.sin(t) * (r - 10), Math.cos(t) * (r - 10), 6.2, INK, 'center', 700, 0.92, -d)
      }
    }, 1.3)
    inst(P, x, y, 86, 86, r, (p) => {
      for (const d of [45, 90, 135, 180, 225, 270, 315]) {
        const t = (d * Math.PI) / 180
        p.path([[Math.sin(t) * r, Math.cos(t) * r], [Math.sin(t - 0.05) * (r + 3), Math.cos(t - 0.05) * (r + 3)], [Math.sin(t + 0.05) * (r + 3), Math.cos(t + 0.05) * (r + 3)]], INK)
      }
    }, { cut: 17, lip: 0.6 })
    P.make((B, L) => {
      L.live(LIVE.SPIN, ID.CARD, 1, [x, y, 0], false, () => L.with(S.face, () => L.move(x, y, T, () => L.disc(r - 0.4, 0.4, card.uv, 28))))
      const z = T + 1.5
      // Number two: broad, and on the TACAN.
      L.live(LIVE.SPIN, ID.SHIP, 1, [x, y, z], false, () =>
        L.with(S.needle, () => {
          L.poly([[x - 3, y + 16, z], [x + 3, y + 16, z], [x + 3, y + 23, z], [x - 3, y + 23, z]], [0, 0, 1])
          L.poly([[x - 5, y + 23, z], [x + 5, y + 23, z], [x, y + 32, z]], [0, 0, 1])
          L.poly([[x - 3, y - 16, z], [x + 3, y - 16, z], [x + 3, y - 30, z], [x - 3, y - 30, z]], [0, 0, 1])
        }),
      )
      // Number one: the UHF direction finder, with nothing to find.
      B.with(S.needle, () => {
        B.poly([[x + 16, y - 0.9, z - 0.4], [x + 16, y + 0.9, z - 0.4], [x + 31, y, z - 0.4]], [0, 0, 1])
        B.poly([[x - 16, y - 0.9, z - 0.4], [x - 16, y + 0.9, z - 0.4], [x - 30, y + 0.9, z - 0.4], [x - 30, y - 0.9, z - 0.4]], [0, 0, 1])
        B.poly([[x - 2.6, y + r + 1.4, z + 0.8], [x + 2.6, y + r + 1.4, z + 0.8], [x, y + r - 4.4, z + 0.8]], [0, 0, 1])
      })
      B.with(S.black, () => B.move(x + 6, y, T + 0.5, () => B.slab(9, 29, 0.4, 0.1)))
    })
    for (const [i, id] of [ID.DME100, ID.DME10, ID.DME1].entries()) P.wheel(x + 6, y + 8.8 - i * 8.8, id, D.big, 6.4, 8.6, T + 1.1)
  }
  // Threat warning, looking at an empty sky.
  {
    const [x, y] = [263, -249]
    block(P, x, y, [84, 86, 7], T, CASE, (p) => {
      p.circle(x, y + 2, 38, '#1f2224')
      p.circle(x, y + 2, 36.4, '#040705')
      for (const r of [8, 18, 28]) p.arc(x, y + 2, r, 0, 360, '#7d8a80', 0.5)
      p.ticks(x, y + 2, 30, 36, range(0, 330, 30), (v) => v, '#7d8a80', 0.6)
      p.text('INT', x + 28, y - 39.4, 3, INK, 'center', 600)
      screws(p, [x - 37, y + 38], [x + 37, y + 38], [x - 37, y - 38])
    }, { bevel: 1.2 })
    glow(P, x, y + 2, 9, 9, T + 0.3, (p) => p.text('N', 0, 0, 5.6, GLASS_GREEN, 'center', 700), 1.6)
    P.make((B) => B.move(x + 38, y - 37, T, () => B.with(S.knob, () => B.lathe([[3.6, 0], [3.4, 7], [2.6, 8], [0, 8]], 10))))
  }
  placard(P, 1, 'TAKE OFF', ['BRAKES', 'FUEL', 'CANOPY', 'SEAT', 'STAB AUG', 'TRIM', 'WINGS', 'FLAPS', 'CONTROLS', 'HARNESS'])
  P.finish(leaning(PANEL))
}

/**
 * Canopy jettison: a yellow grip as long as a hand outboard of the right panel,
 * with a black guard along the inside of it to get the fingers behind.
 *
 * Yellow with a few thin lines, not a barrier pole: what says what it is are the
 * words down its outer edge, and it is turned so that you can read them.
 */
export function canopyJettison({ B, A }) {
  const top = new THREE.Vector3(0.319, 0.906, -7.652)
  const foot = new THREE.Vector3(0.399, 0.786, -7.616)
  const [W, D] = [23, 13]
  const y = top.clone().sub(foot).normalize()
  const x = new THREE.Vector3(-0.35, 0, 1).cross(y).multiplyScalar(-1).normalize()
  x.applyAxisAngle(y, (-40 * Math.PI) / 180)
  const z = new THREE.Vector3().crossVectors(x, y)
  const len = top.distanceTo(foot) * 1000
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(top.clone().lerp(foot, 0.5))
  m.multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001))
  const YELLOW = '#d8a218'
  const flat = [W - 3.4, len - 3.4]
  const face = A.piece(...flat, (p) => {
    p.fill(YELLOW)
    for (let i = -2; i <= 2; i++) p.line(-W / 2, i * 30 + 16, W / 2, i * 30 - 16, '#131313', 1.3)
    p.age(...flat, 0.6)
  }, 1.1)
  const edge = A.piece(len - 3.4, D - 2.4, (p) => {
    p.fill(YELLOW)
    p.rect(0, 0, len - 18, 7.4, '#131313', 2.4)
    p.text('CANOPY  JETTISON', 0, 0, 5.4, INK, 'center', 700, 1)
  }, 1.4)
  B.at(m, () => {
    B.with({ ...S.white, c: [0.69, 0.36, 0.01], rough: 0.46 }, () => B.box(W, len, D, 1.7))
    B.with(S.print, () => {
      B.card(0, 0, D / 2 + 0.08, ...flat, face.rect)
      // On its side, reading down the handle from the top.
      B.turn('y', 90, () => B.turn('z', -90, () => B.card(0, 0, W / 2 + 0.08, len - 3.4, D - 2.4, edge.rect)))
    })
    B.with(S.black, () => {
      const rod = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * 4, Math.sin((i * Math.PI) / 4) * 5])
      B.sweep([[-9, len * 0.45, 0], [-22, len * 0.38, 0], [-25, len * 0.3, 0], [-25, -len * 0.3, 0], [-22, -len * 0.38, 0], [-9, -len * 0.45, 0]], rod, { up: [0, 0, 1] })
      B.move(-24, 12, -18, () => B.box(22, 40, 30, 5))
    })
  })
}

/* ------------------------------------------------------------------ *
 *  Knee panels                                                         *
 * ------------------------------------------------------------------ */

const KNEE_SHEET = [[-289, -152], [-112, -152], [-112, 6], [-289, 6]]

function leftKnee(kit) {
  const P = new Panel(kit, { corners: KNEE_SHEET, r: 3, base: SHEET, density: 1.15, age: 0.8, screws: false })
  P.art((p) => screws(p, [-284, -1, 2.2], [-284, -146, 2.2], [-228, -1, 2.2], [-228, -146, 2.2]))
  const mini = (x, y, f, marks, labels, title, id, side, label = String) => {
    inst(P, x, y, 28, 28, 12.4, (p) => {
      p.ticks(0, 0, 10, 12.1, marks, f, INK, 0.45)
      p.numbers(0, 0, 7.6, labels, f, 2.7, label)
      p.text(title, 0, -3.6, 1.7, INK)
      p.text(side, 0, 3, 2.4, INK, 'center', 700)
    }, { cut: 5, lip: 1.2 })
    needle(P, x, y, id, 10.8, { w: 1.3 })
  }
  for (const [x, s] of [[-272, 'L'], [-242, 'R']]) {
    mini(x, -14, SCALE.oil, range(0, 100, 10), [20, 40, 60, 80, 100], 'PSI OIL', ID[`OIL_${s}`], s)
    mini(x, -45, SCALE.noz, range(0, 100, 10), [0, 20, 40, 60, 80, 100], 'NP % X10', ID[`NOZ_${s}`], s, (v) => v / 10)
  }
  // Two hydraulic systems, needles nose to nose when both have their pressure.
  {
    const [x, y] = [-257, -88]
    block(P, x, y, [58, 48, 6], T, CASE, (p) => {
      p.rect(x, y, 48, 39, FACE, 3)
      p.text('HYD PRESS', x, y + 16.4, 2.9, INK, 'center', 700)
      for (const s of [-1, 1]) {
        const a = (v) => (s < 0 ? SCALE.hyd(v) : -SCALE.hyd(v))
        const cx = x + s * 16.4
        p.ticks(cx, y + 2, 9.6, 11.6, range(0, 4000, 500), a, INK, 0.45)
        p.numbers(cx, y + 2, 7.4, [0, 1000, 2000, 3000, 4000], a, 2.7, (v) => String(v / 1000))
        p.text(s < 0 ? 'COMB' : 'FLT', cx + s * 2, y + 9.4, 2.4)
      }
      p.text('PSI X1000', x, y - 5.4, 1.8)
      ;[['SPOIL', 'ON', -16], ['EMER FLT HI', 'OFF', 0], ['LOW', 'OFF', 16]].forEach(([t, v, dx]) => {
        p.rect(x + dx, y - 15, 9.4, 4.4, v === 'ON' ? INK : '#26292b', 0.3)
        p.text(v, x + dx, y - 15, 2.7, v === 'ON' ? '#0a0b0c' : INK, 'center', 700)
        p.text(t, x + dx, y - 11, 1.6)
      })
      screws(p, [x - 25, y + 20, 1.5], [x + 25, y + 20, 1.5], [x - 25, y - 20, 1.5], [x + 25, y - 20, 1.5])
    })
    for (const [s, id] of [[-1, ID.HYD_C], [1, ID.HYD_F]]) needle(P, x + s * 16.4, y + 2, id, 12.4, { w: 1.6 })
  }
  // The engines: L up the left of each scale, R up the right.
  const cols = [
    [-207, 'RPM', '% X10', TAPE.rpm, [...range(0, 60, 5), ...range(60, 110, 1)], [0, 60, 70, 80, 90, 100, 110], (v) => v / 10, 107.7, 'RPM'],
    [-175, 'EGT', '\u00b0C X100', TAPE.egt, [...range(0, 600, 50), ...range(600, 1100, 10)], [0, 600, 700, 800, 900, 1000, 1100], (v) => v / 100, 940, 'EGT'],
    [-143, 'FF', 'PPH X1000', TAPE.ff, [...range(0, 5, 0.2), ...range(5, 17, 1)], [0, 1, 2, 3, 4, 5, 7, 9, 11, 13, 15, 17], String, null, 'FF'],
  ]
  for (const [x, t, unit, f, marks, labels, name, limit, id] of cols) {
    const [y, H] = [-72, 106]
    const y0 = y - 60
    block(P, x, y, [30, 142, 2.4], 7, CASE, (p) => {
      p.rect(x, y - 3, 25, 124, FACE, 1)
      p.text(t, x, y + 65.6, 3.9, INK, 'center', 700)
      p.text(unit, x, y + 60.8, 2.2)
      const at = (v) => y0 + f(v) * H
      for (const s of [-1, 1]) {
        p.rect(x + s * 8.4, y0 + H / 2, 3.8, H, '#020202')
        for (const v of marks) p.line(x + s * 6.2, at(v), x + s * 5, at(v), INK, 0.22)
        for (const v of labels) p.line(x + s * 6.2, at(v), x + s * 3.9, at(v), INK, 0.6)
        // Chevrons where the limits are.
        if (limit) for (const k of [0, 2.4]) p.path([[x + s * 11.8, at(limit) + k - 1.4], [x + s * 10.6, at(limit) + k], [x + s * 11.8, at(limit) + k + 1.4]], AMBER, 0.6)
      }
      for (const v of labels) p.text(name(v), x, at(v), 3.2, INK, 'center', 700)
      p.text('L', x - 8.4, y0 - 3.4, 2.8, INK, 'center', 700)
      p.text('R', x + 8.4, y0 - 3.4, 2.8, INK, 'center', 700)
    }, { bevel: 1 })
    bar(P, x - 8.4, y0, 3.2, H, ID[`${id}_L`], 7.4)
    bar(P, x + 8.4, y0, 3.2, H, ID[`${id}_R`], 7.4)
  }
  P.finish(leaning(KNEE))
}

function rightKnee(kit, D) {
  const P = new Panel(kit, { corners: flip(KNEE_SHEET), r: 3, base: SHEET, density: 1.15, age: 0.8, screws: false })
  P.art((p) => screws(p, [284, -1, 2.2], [284, -146, 2.2], [132, -1, 2.2], [132, -146, 2.2]))
  // Fuel: the total on wheels, the two sides on bars, and the figure to go home at.
  {
    const [x, y, w, h] = [180, -72, 86, 144]
    const H = 62
    const y0 = y - 63
    const counter = (cx, cy, text, cw) => {
      P.art((p) => {
        p.rect(cx, cy, cw, 9, '#020202', 0.5)
        p.frame(cx, cy, cw, 9, '#4b5052', 0.35, 0.5)
        const n = text.length
        ;[...text].forEach((c, i) => p.text(c, cx + (i - (n - 1) / 2) * 6.2, cy, 5.6, INK, 'center', 700))
      })
    }
    block(P, x, y, [w, h, 6], 7, CASE, (p) => {
      p.rect(x, y, w - 8, h - 8, '#0c0d0e', 4)
      p.text('BINGO', x, y + 64, 3)
      p.text('TOTAL', x, y + 48, 3)
      p.text('FUEL', x - 22, y + 29, 5.6, INK, 'center', 600)
      p.text('QTY', x + 22, y + 29, 5.6, INK, 'center', 600)
      p.text('FUS & FEED', x, y + 20.6, 2.6)
      p.text('L', x - 24.6, y + 18.4, 3.4, INK, 'center', 700)
      p.text('R', x + 24.6, y + 18.4, 3.4, INK, 'center', 700)
      p.rect(x, y0 + H / 2, 34, H + 6, FACE, 1)
      for (const s of [-1, 1]) {
        p.rect(x + s * 11, y0 + H / 2, 4.6, H, '#020202')
        for (let v = 0; v <= 70; v += 2) p.line(x + s * 8.2, y0 + (v / 70) * H, x + s * (v % 10 ? 6.8 : 5), y0 + (v / 70) * H, INK, v % 10 ? 0.35 : 0.7)
      }
      for (let v = 0; v <= 7; v++) p.text(String(v), x, y0 + (v / 7) * H, 4, INK, 'center', 700)
      p.text('AFT\n&\nL', x - 20, y0 + 26, 3)
      p.text('FWD\n&\nR', x + 20, y0 + 26, 3)
      p.text('LBS X1000', x, y0 - 5.4, 2.3)
      screws(p, [x - 39, y + 67, 1.7], [x - 39, y - 67, 1.7], [x + 39, y - 67, 1.7])
    }, { bevel: 1.2 })
    counter(x, y + 56.6, String(SET.bingoLbs).padStart(5, '0'), 32)
    counter(x, y + 40.6, '   00', 32)
    counter(x - 24.6, y + 11, String(SET.feedLbs[0]), 26)
    counter(x + 24.6, y + 11, String(SET.feedLbs[1]), 26)
    ;[ID.FUEL10K, ID.FUEL1K, ID.FUEL100].forEach((id, i) => P.wheel(x + (i - 2) * 6.2, y + 40.6, id, D.mid, 5.6, 8.2, 7.3))
    bar(P, x - 11, y0, 4, H, ID.FUEL_L, 7.4)
    bar(P, x + 11, y0, 4, H, ID.FUEL_R, 7.4)
    P.knob(x + 33, y + 58, 5.6, 30, { h: 15 })
  }
  // Accelerometer: one needle for now, one for the worst each way.
  {
    const [x, y, r] = [254, -32, 23]
    inst(P, x, y, 58, 58, r, (p) => {
      p.ticks(0, 0, r - 2.8, r - 0.5, range(-5, 10, 0.5), SCALE.g, INK, 0.4)
      p.ticks(0, 0, r - 4.4, r - 0.5, range(-4, 10, 2), SCALE.g, INK, 0.9)
      p.numbers(0, 0, r - 7.6, range(-4, 10, 2), SCALE.g, 4)
      p.text('ACCELERATION\nG UNITS', 4.6, 5.4, 1.6)
    }, { cut: 7 })
    needle(P, x, y, ID.G_MIN, r - 6, { w: 1.1, z: 0.9, tail: 0, cap: 0 })
    needle(P, x, y, ID.G_MAX, r - 6, { w: 1.1, z: 1.2, tail: 0, cap: 0 })
    needle(P, x, y, ID.G, r - 3, { w: 1.7, z: 1.6 })
    P.knob(x - 25, y - 25, 4, 0, { h: 12 })
  }
  {
    const [x, y, r] = [254, -96, 23]
    inst(P, x, y, 58, 58, r, (p) => {
      p.ticks(0, 0, r - 1.7, r - 0.4, range(0, 59, 1), (v) => v * 6, INK, 0.35)
      p.ticks(0, 0, r - 2.6, r - 0.4, range(0, 11, 1), (v) => v * 30, INK, 0.9)
      p.numbers(0, 0, r - 4.6, range(5, 60, 5), (v) => v * 6, 1.9)
      p.numbers(0, 0, r - 8.6, range(1, 12, 1), (v) => v * 30, 4)
    }, { cut: 7 })
    needle(P, x, y, ID.HOUR, r - 12, { w: 2, z: 0.8 })
    needle(P, x, y, ID.MIN, r - 6, { w: 1.6, z: 1.2, cap: 0 })
    needle(P, x, y, ID.SEC, r - 3, { w: 0.7, z: 1.7, cap: 0 })
    P.knob(x - 25, y - 25, 4, 0, { h: 12 })
    P.knob(x + 25, y + 25, 3.2, 0, { h: 9 })
  }
  // Bare sheet under it, with the maker's lid screwed on.
  P.art((p) => {
    p.frame(254, -139, 56, 18, '#7c8280', 0.5, 2)
    screws(p, [231, -139, 1.7], [277, -139, 1.7])
  })
  P.finish(leaning(KNEE))
}

/* ------------------------------------------------------------------ *
 *  The stack: weapons, VDI, HSD, and the pedestal under them           *
 * ------------------------------------------------------------------ */

/** The weapons panel, in the housing under the windscreen. */
export function buildAcmPanel(kit, m) {
  const P = new Panel(kit, {
    corners: [[-118, -53], [118, -53], [130, -42], [128, 51], [-128, 51], [-130, -42]], r: 3, base: BOX, t: 1.6, density: 1.25, age: 0.6, screws: false,
  })
  P.art((p) => {
    screws(p, [-123, 46], [-46, 46], [46, 46], [123, 46], [-86, -12], [86, -20])
    p.text('ACM', -110, 47.4, 2.8, INK, 'center', 700)
  })
  // Two guards, striped so that nobody lifts one thinking of something else.
  const striped = (x, y, w, h, z = 0) => {
    const cap = kit.A.piece(w, h, (p) => {
      p.fill('#a3241b')
      for (let i = -8; i < 9; i++) p.path([[i * 9 - 14, -h / 2], [i * 9 - 10.6, -h / 2], [i * 9 + h - 10.6, h / 2], [i * 9 + h - 14, h / 2]], '#d9d6cb')
    }, 1)
    P.art((p) => p.shade(x, y, h * 0.75, 0.7, 0.8, 1))
    P.make((B) =>
      B.move(x, y, 0, () => {
        B.with(S.red, () => {
          B.move(0, 0, z, () => B.slab(w, h, 8.6 - z, 1.2))
          B.move(0, -h / 2 - 1.5, z, () => B.slab(w * 0.7, 5, 11 - z, 0.8))
        })
        B.with(S.print, () => B.card(0, 0, 8.75, w - 2.6, h - 2.6, cap.rect))
        B.with(S.darkMetal, () => B.rod([-w / 2 - 1, h / 2, 3], [w / 2 + 1, h / 2, 3], 1.8, 1.8, 8))
      }),
    )
  }
  // Lifting the left one is what puts the weapon system in ACM. The jettison
  // button is under it, so with it shut there is the name and no button.
  striped(-110, 20, 25, 44, 4)
  P.make((B) => B.move(-110, 16, 0, () => {
    B.with(S.black, () => B.lathe([[8, 0], [8, 2.6], [0, 2.6]], 12))
    B.with(S.red, () => B.lathe([[5.4, 2.6], [5.4, 3.6], [0, 3.6]], 12))
  }))
  P.text('ACM JETT', -110, -12, 3)
  legends(P, -64, 16, 27, 8.8, 9.8, ['SEAM LOCK', 'COLLISION', 'HOT TRIG'], ['#54461f', '#54461f', '#57221b'])
  for (const [x, t, a, b] of [[-31, 'GUN RATE', 'HIGH', 'LOW'], [0, 'SW COOL', 'ON', 'OFF'], [31, 'MSL PREP', 'ON', 'OFF']]) {
    P.text(t, x, 41, 3.2)
    block(P, x, 27, [22, 21, 1], 5, '#0d0e0f', (p) => {
      p.rect(x, 32, 19, 8.6, '#1f2224', 0.6)
      p.rect(x, 22, 19, 8.6, '#1f2224', 0.6)
      p.text(a, x, 32, 3, '#4c5250', 'center', 700)
      p.text(b, x, 22, 3, '#8b918c', 'center', 700)
    })
  }
  P.button(0, 3, 38, 11, 'MASTER CAUTION', { lamp: ID.L_MASTER, ink: AMBER, mm: 3, gain: 14 })
  // Turn needle and slip ball.
  {
    const [x, y] = [0, -29]
    block(P, x, y, [62, 33, 4], 3.6, '#0d0f11', (p) => {
      p.rect(x, y + 4, 44, 18, '#141a22', 2)
      p.rect(x, y + 13, 4.6, 4.2, INK)
      for (const s of [-1, 1]) p.path([[x + s * 12 - 2.4, y + 14.4], [x + s * 12 + 2.4, y + 14.4], [x + s * 12 + 2.4, y + 10.6], [x + s * 12, y + 8.4], [x + s * 12 - 2.4, y + 10.6]], INK)
      p.rect(x, y - 9.6, 44, 6.6, '#cfd2c4', 3.2)
      p.line(x - 4, y - 6.4, x - 4, y - 12.8, '#0a0b0c', 0.8)
      p.line(x + 4, y - 6.4, x + 4, y - 12.8, '#0a0b0c', 0.8)
      screws(p, [x - 27, y + 12.6, 1.7], [x + 27, y + 12.6, 1.7], [x - 27, y - 12.6, 1.7], [x + 27, y - 12.6, 1.7])
    })
    P.make((B, L) => {
      L.live(LIVE.SPIN, ID.TURN, 1, [x, y - 22, 4.4], false, () =>
        L.with(S.needle, () => L.poly([[x - 1.5, y - 4, 4.4], [x + 1.5, y - 4, 4.4], [x + 1.9, y + 10, 4.4], [x - 1.9, y + 10, 4.4]], [0, 0, 1])),
      )
      L.live(LIVE.SLIDE, ID.SLIP, 0.016, [1, 0, 0], true, () => L.with(S.rubber, () => L.move(x, y - 9.6, 4, () => L.disc(2.9, 0, null, 12))))
    })
  }
  P.text('MODE/STP', 66, 0.6, 3)
  block(P, 66, -9, [15, 13, 1], 5, '#0d0e0f', (p) => {
    p.rect(66, -9, 12.4, 10.4, '#1f2224', 0.6)
    p.text('NORM', 66, -6.6, 2.6, '#8b918c', 'center', 700)
    p.text('BRSIT', 66, -11.4, 2.6, '#4c5250', 'center', 700)
  })
  P.art((p) => {
    p.text('MASTER ARM', 100, 46.6, 3.2)
    p.text('ON', 88, 38, 3.2)
    p.text('OFF', 88, 24, 3.2)
    p.text('TNG', 88, 10, 3.2)
  })
  striped(110, 21, 22, 40)
  // Eight stores stations. Nothing hung, nothing selected: every flag black.
  ;[['1A', -106], ['1B', -86], ['3', -66], ['4', -46], ['5', 46], ['6', 66], ['8B', 86], ['8A', 106]].forEach(([t, x]) => {
    block(P, x, -29.4, [14, 13, 1], 4, '#0d0e0f', (p) => {
      p.rect(x, -29.4, 11, 10, '#050606', 0.5)
      p.frame(x, -29.4, 11, 10, '#3a3e40', 0.4, 0.5)
    })
    P.text(t, x, -39.4, 3)
  })
  for (const [x, t] of [[-98, 'L  FIRE'], [98, 'R  FIRE']])
    block(P, x, -47.4, [35, 8.6, 1.2], 4.4, '#0c0d0e', (p) => {
      p.rect(x, -47.4, 32, 6.6, '#1d1110', 0.6)
      p.text(t, x, -47.4, 3.6, '#521d18', 'center', 700)
    })
  P.finish(m)
}

function vdiBezel(kit) {
  const o = VDI
  const P = new Panel(kit, {
    corners: [[-104, -165], [104, -165], [111, -157], [111, -2], [-111, -2], [-111, -157]], r: 3, base: '#15181b', t: 5, density: 1.15, age: 0.7, screws: false,
  })
  P.art((p) => {
    p.rect(o.x, o.y, o.w + 4, o.h + 4, '#020303', 6)
    screws(p, [-106, -6.5, 1.7], [-78, -6.5, 1.7], [78, -6.5, 1.7], [106, -6.5, 1.7], [-106, -160, 1.7], [106, -160, 1.7])
  })
  P.frame(o.x, o.y, o.w, o.h, { w: 5, h: 7, r: 7 })
  legends(P, -93, -21, 28, 7.4, 8.2, [
    'ADJ A/C', 'LANDING CHK', 'ACL READY', 'A/P CPLR', 'CMD CONTROL', '10 SECONDS', 'TILT', 'VOICE', '', 'AUTO THRO', 'A/P REF',
  ], ['#54461f', '#2a4733', '#2a4733', '#2a4733', '#2a4733', '#2a4733', '#57221b', '#2a4733', '', '#54461f', '#2a4733'])
  legends(P, 93, -21, 28, 7.4, 8.2, ['WAVE OFF', 'WING SWEEP', 'REDUCE SPD', '', 'ALT LOW'], Array(5).fill('#0a0303'), { bg: '#3a0d09', live: { 2: ID.L_REDUCE } })
  const label = (t, x, y) => P.text(t, x, y, 2.6)
  label('HUD\nBRT', -101, -122)
  capped(P, -88, -122, 5.4, 20)
  label('VDI\nBRT', -101, -138)
  capped(P, -88, -138, 5.4, -30)
  label('VDI CONT', -94, -156)
  capped(P, -76, -156, 5.4, 40)
  // The filter for looking into the sun with: a white lever, up out of the way.
  P.art((p) => {
    p.shade(97, -82, 22, 0.5, 0.6, 1)
    p.text('F\nI\nL\nT\nE\nR', 86, -82, 2.8, INK, 'center', 700)
  })
  P.make((B) => B.move(97, -82, 0, () => B.with(WHITE, () => B.slab(8, 34, 7, 1.6))))
  label('HUD\nTRIM', 101, -116)
  capped(P, 88, -116, 5.4, 0)
  label('VDI\nTRIM', 101, -137)
  capped(P, 88, -137, 5.4, 0, { ...S.red, kind: 2 })
  P.make((B) => B.move(0, -159, 0, () => B.with(S.darkMetal, () => {
    B.slab(30, 7, 3, 0.8)
    B.move(0, 0.4, 3, () => B.slab(16, 3.6, 2, 0.6))
  })))
  P.finish(o.face)
}

function hsdBezel(kit) {
  const o = HSD
  const P = new Panel(kit, {
    corners: [[-96, -203], [96, -203], [109, -16], [98, -3], [-98, -3], [-109, -16]], r: 4, base: '#171b20', t: 5, density: 1.1, age: 0.8, screws: false,
  })
  P.art((p) => {
    p.rect(o.x, o.y, o.w + 4, o.h + 4, '#020303', 8)
    screws(p, [-92, -10], [92, -10], [-91, -150], [91, -150], [-90, -196], [90, -196], [0, -8], [0, -195], [-45, -195], [45, -195])
    const tag = (x, y, a, b) => {
      p.rect(x, y, 15, 12, '#0c0e10', 1)
      p.frame(x, y, 15, 12, '#8d9390', 0.4, 1)
      p.text(a, x, y + 2.8, 3, INK, 'center', 700)
      p.text(b, x, y - 2.8, 3, INK, 'center', 700)
    }
    tag(-94, -52, 'HDG', 'BRT')
    tag(94, -52, 'CRS', 'TEST')
    p.text('BIT', 91, -101, 2.4)
    p.circle(91, -92, 4, '#040505')
    p.path([[91, -92], [94.6, -90], [94.6, -94]], INK)
    p.path([[91, -92], [87.4, -90], [87.4, -94]], INK)
  })
  P.frame(o.x, o.y, o.w, o.h, { w: 5, h: 7, r: 9 })
  const blue = { c: [0.2, 0.3, 0.4], rough: 0.4, metal: 0.2, kind: 2 }
  capped(P, -95, -34, 5.8, 30, blue)
  capped(P, -93, -70, 5.8, -20, S.metal)
  capped(P, 95, -34, 5.8, 10, S.metal)
  P.make((B) => B.move(93, -70, 0, () => {
    B.with(S.metal, () => B.lathe([[5.6, 0], [5.6, 2.4], [4.8, 3], [0, 3]], 12))
    B.with(WHITE, () => B.lathe([[4, 2.6], [4, 5], [3.2, 5.8], [0, 5.8]], 12))
  }))
  P.finish(o.face)
}

/** Between the shins: how high the cabin thinks it is, and what is left in the brakes. */
function pedestal(kit) {
  const P = new Panel(kit, { corners: [[-93, -84], [93, -84], [93, 0], [-93, 0]], r: 3, base: SHEET, density: 0.95, age: 0.9, screws: false })
  P.art((p) => screws(p, [-88, -5, 2.2], [88, -5, 2.2], [-88, -79, 2.2], [88, -79, 2.2], [0, -5, 2.2]))
  {
    const [x, y, r] = [-46, -42, 25]
    inst(P, x, y, 62, 62, r, (p) => {
      p.ticks(0, 0, r - 3, r - 0.5, range(0, 50, 1), SCALE.cabin, INK, 0.4)
      p.ticks(0, 0, r - 5, r - 0.5, range(0, 50, 5), SCALE.cabin, INK, 0.9)
      p.numbers(0, 0, r - 9, range(0, 50, 10), SCALE.cabin, 4.4)
      p.text('CABIN', 0, 6, 2.6)
      p.text('PRESS ALT\nX1000 FT', 0, -5.4, 2)
    }, { cut: 8 })
    needle(P, x, y, ID.CABIN, r - 4, { w: 1.8 })
  }
  {
    const [x, y, r] = [46, -42, 25]
    inst(P, x, y, 62, 62, r, (p) => {
      // Two half scales, reading up: the middle of the green is full bottles.
      for (const s of [-1, 1]) {
        p.arc(0, 0, r - 5, s < 0 ? 248 : 100, s < 0 ? 260 : 112, '#b32a20', 5)
        p.arc(0, 0, r - 5, s < 0 ? 262 : 58, s < 0 ? 302 : 98, '#2f9a4a', 5)
        p.path([[s * 1.6, -1], [s * 17.4, 5.2], [s * 1.6, 1.6]], INK)
      }
      p.text('PARK', -8.6, -8, 2.8, INK, 'center', 700)
      p.text('AUX', 8.6, -8, 2.8, INK, 'center', 700)
      p.text('EMERG BRAKE\nPRESSURE', 0, 14, 2.1)
    }, { cut: 8 })
    P.make((B) => B.move(x, y, T, () => B.with(S.black, () => B.lathe([[3, 0], [3, 1.4], [2, 2], [0, 2]], 10))))
  }
  P.finish(leaning(PEDESTAL))
}

/* ------------------------------------------------------------------ *
 *  Left vertical console: wheels, and fuel                             *
 * ------------------------------------------------------------------ */

/** Outboard edge of a vertical console at `y` up it: the wall leans in. */
const edge = (y) => 101 - (49 * y) / 287

function slopeSheet(kit) {
  const { len, halfW } = SLOPE
  const [L, W] = [len * 1000, halfW * 1000]
  return (s, fn) => {
    const out = [[-W, 1], [edge(0), 1], [edge(L), L], [-W, L]]
    const P = new Panel(kit, { corners: s > 0 ? out : flip(out), r: 2, t: 2, base: SHEET, density: 1.05, age: 0.9, screws: false })
    fn(P)
    P.finish(slope(s))
  }
}

/** A toggle with a white paddle on it, standing on a black box `z` high. */
const paddle = (P, x, y, up, o = {}) => P.toggle(x, y, up, { ...o, tip: WHITE })

function leftSlope(P, D) {
  const box = (y0, y1, draw) => {
    const [i0, i1] = [94, 94]
    const out = [[-edge(y0) + 8, y0], [i0, y0], [i1, y1], [-edge(y1) + 7, y1]]
    block(P, 0, 0, out, 0.6, BOX, draw, { shade: 0.3, age: 0.7, bevel: 0.2 })
  }
  const [gx, gy] = GEAR_SLOT
  box(139, 284, (p) => {
    // The slot, its label, and the black of what is behind it.
    p.shade(gx, gy, 38, 0.6, 0.6, 1.2)
    p.rect(gx, gy, 13, 62, '#010101', 6.5)
    p.frame(gx, gy, 16, 65, '#2f3335', 0.7, 8)
    p.text('UP', gx + 13, gy + 25, 3.6, INK, 'center', 700)
    p.text('DN', gx + 13, gy - 25, 3.6, INK, 'center', 700)
    p.hazard([[41, 171], [80, 171], [80, 196], [41, 196]], { w: 2.4, pitch: 6, inner: BOX })
    p.text('EMERG DOWN', 60.5, 191, 2.9, INK, 'center', 700, 0.86)
    p.text('PUSH', 49.6, 176, 2.4)
    p.text('TURN', 60.5, 176, 2.4)
    p.text('PULL', 71.4, 176, 2.4)
    p.arc(60.5, 181, 4, -70, 70, INK, 0.8)
    p.circle(49.6, 183, 3.2, '#050505')
    p.path([[69, 181], [73.8, 181], [71.4, 187]], INK)
    p.text('HYD ISOL', 64, 166.4, 3, INK, 'center', 700)
    p.text('FLT', 78, 160, 2.8)
    p.text('T.O./\nLDG', 79, 147.6, 2.6)
    p.hazard([[-55, 217], [-10, 217], [-10, 280], [-46, 280]], { w: 2.6, pitch: 6, inner: BOX })
    p.text('EMERG\nSTORES JETT', -29, 268, 3, INK, 'center', 700, 0.86)
    p.text('NOSE STRUT', -36, 211, 3, INK, 'center', 700)
    p.text('EXTD', -23, 203, 2.4)
    p.text('OFF', -23.6, 197, 2.4)
    p.text('KNEEL', -22.4, 191, 2.4)
    p.text('EJECT CMD', -56, 180, 2.7, INK, 'center', 700)
    p.text('DOWN LOCK\nORIDE', -10, 146.6, 2.3, INK, 'center', 600, 0.86)
    screws(p, [-43, 281, 1.8], [90, 280, 1.8], [90, 143, 1.8], [90, 205, 1.8], [-66, 190, 1.8])
  })
  // Where the wheels, slats, flaps and boards really are.
  {
    const [x, y, w, h] = [42, 250, 88, 62]
    block(P, x, y, [w, h, 9], T, '#1d2023', (p) => {
      p.path(chamfer(w - 9, h - 9, 7).map(([a, b]) => [x + a, y + b]), '#060707')
      p.text('SLATS', x - 28, y + 23, 2.8, INK, 'center', 700)
      p.text('FLAPS', x + 24, y + 23, 2.8, INK, 'center', 700)
      // The wing: its nose is in the window on the left, its tail is the pointer.
      p.path([[x - 21.5, y + 11], [x - 21.5, y + 15.2], [x - 10, y + 17.6], [x + 6, y + 17.4], [x + 17, y + 14.6], [x + 17, y + 11.8]], INK)
      p.text('UP', x + 34.4, y + 13.4, 2.8, INK, 'center', 700)
      p.text('DN', x + 30.4, y - 1.2, 2.8, INK, 'center', 700)
      p.arc(x + 17, y + 13, 14.6, 90, 128, INK, 0.6)
      p.ticks(x + 17, y + 13, 12.6, 14.6, [90, 104, 128], (v) => v, INK, 0.7)
      p.text('N', x + 9.4, y + 2.6, 2.8)
      p.text('L', x - 33.6, y - 3.4, 2.8)
      p.text('R', x + 33.6, y - 8, 2.8)
      p.text('LDG GEAR', x, y - 6.6, 2.6, INK, 'center', 700)
      p.line(x - 17, y - 6.6, x - 9, y - 6.6, INK, 0.5)
      p.line(x + 17, y - 6.6, x + 9, y - 6.6, INK, 0.5)
      p.text('SPD\nBRK', x - 12.6, y - 19, 2.6, INK, 'center', 700)
      screws(p, [x - 38, y + 25, 1.6], [x + 38, y + 25, 1.6], [x - 38, y - 25, 1.6], [x + 38, y - 25, 1.6])
    }, { bevel: 1.2 })
    for (const [dx, dy, id, strip] of [[-28, 13.2, ID.SLAT, D.slat], [0, 3, ID.GEAR_N, D.gear], [-25, -9.4, ID.GEAR_M, D.gear], [25, -14, ID.GEAR_M, D.gear], [0, -18.6, ID.BRAKE, D.brake]])
      P.wheel(x + dx, y + dy, id, strip, 13, 12, T + 0.3)
    P.make((B, L) => {
      const z = T + 0.5
      L.live(LIVE.SPIN, ID.FLAP, (38 * Math.PI) / 180, [x + 17, y + 13.2, z], false, () =>
        L.with(S.needle, () => L.poly([[x + 16.6, y + 14.8, z], [x + 16.6, y + 11.6, z], [x + 29, y + 13.2, z]], [0, 0, 1])),
      )
    })
  }
  lamp(P, 67, 208, 4, ID.L_GEAR, '#ff2418')
  P.text('LDG GEAR', gx + 20, gy + 38, 4.4, INK, 'center', 700)
  P.toggle(63, 154, 1, { live: ID.SW_ISOL })
  // Emergency stores jettison: a red button at the bottom of a well.
  P.make((B) => B.move(-31, 238, 0, () => {
    B.with(S.black, () => B.ring(13, 9.4, 9, 1, 18))
    B.with(S.red, () => B.lathe([[8.6, 0], [8.6, 4.4], [7.6, 5.4], [0, 5.4]], 16))
  }))
  paddle(P, -40, 197, 1)
  P.make((B) => B.move(-10, 160, 0, () => B.with(S.metal, () => {
    B.slab(5, 15, 3, 0.8)
    B.move(0, 4, 3, () => B.slab(9, 4, 2.4, 0.8))
  })))
  // The command-eject flag reads PILOT, in stripes.
  block(P, -56, 169, [14, 13, 1], 2.6, '#0d0e0f', (p) => p.hazard([[-61, 164.6], [-51, 164.6], [-51, 173.4], [-61, 173.4]], { pitch: 3.4, a: INK }))
  brakeHandle(P)
  P.text('BRAKE - PULL', -62, 142.6, 2.6, INK, 'center', 700)

  // The launch bar has a sliver of black to itself outboard, and its guard
  // hangs over the edge of it.
  block(P, 0, 0, [[-edge(38) + 12, 38], [-60, 38], [-60, 104], [-edge(104) + 7, 104]], 0.6, BOX, (p) => {
    p.text('LAUNCH\nBAR', -69.4, 93, 2.7, INK, 'center', 700, 0.84)
    p.text('ABORT', -65.4, 72, 2.3, INK, 'center', 700, 0.8)
    p.text('NORM', -65.4, 58, 2.3, INK, 'center', 700, 0.8)
    screws(p, [-64.4, 82, 1.7], [-69, 43, 1.7])
  }, { shade: 0.3, age: 0.7, bevel: 0.2 })
  // Shut over NORM, with the end of the switch showing below it.
  P.guard(-77, 67)
  P.make((B) => B.move(-77, 57, 0, () => B.with(S.chrome, () => B.rod([0, 2, 1], [0, -8, 6], 1.7, 2.3, 8))))

  block(P, 0, 0, [[-58, 4], [94, 4], [94, 134], [-58, 134]], 0.6, BOX, (p) => {
    p.text('FUEL', 54, 128, 4.6, INK, 'center', 700)
    p.text('FEED', 35, 122, 3, INK, 'center', 700)
    p.text('FWD', 34, 112, 2.7)
    p.text('NORM', 35, 101, 2.7)
    p.text('AFT', 34, 90, 2.7)
    p.line(43, 86, 43, 123, INK, 0.5)
    p.text('WING/EXT\nTRANS', 65, 116, 3, INK, 'center', 700)
    p.text('ORIDE', 84, 106, 2.6)
    p.text('AUTO', 83, 97, 2.6)
    p.text('OFF', 82, 88, 2.6)
    p.text('QTY SEL', -27, 63, 3, INK, 'center', 700)
    p.text('WING', -32, 55, 2.6, INK, 'left')
    p.text('FEED', -32, 46, 2.6, INK, 'left')
    p.text('EXT', -32, 37, 2.6, INK, 'left')
    p.text('REFUEL', 0, 67, 3, INK, 'center', 700)
    p.text('PROBE', 32, 67, 3, INK, 'center', 700)
    p.path([[4, 61], [4, 63.4], [28, 63.4], [28, 61]], INK, 0.45)
    p.text('ALL', 4, 57.4, 2.5)
    p.text('FUS', 4, 50, 2.5)
    p.text('EXTD', 30, 54, 2.5)
    p.path([[26, 58.4], [29.6, 58.4], [29.6, 56.8]], INK, 0.4)
    p.path([[26, 49.6], [29.6, 49.6], [29.6, 51.2]], INK, 0.4)
    p.text('RET', 29, 44, 2.5)
    p.text('OFF', 82, 64, 2.6)
    p.text('DUMP', 81, 44, 2.6)
    // Fuel above the line, and what the wheels do on the deck below it.
    p.path([[-7, 34], [-3.6, 37.4], [90, 37.4]], INK, 0.6)
    p.text('ANTI SKID\nSPOILER BK', 16, 30, 2.9, INK, 'center', 700, 0.86)
    p.text('BOTH', 27, 22, 2.5, INK, 'left')
    p.text('OFF', 27, 15.4, 2.5, INK, 'left')
    p.text('SPOILER\nBK', 27, 8.4, 2.4, INK, 'left')
    p.text('MASTER\nRESET', 64, 30, 2.9, INK, 'center', 700, 0.86)
    screws(p, [-53, 129, 1.8], [89, 129, 1.8], [-26, 26, 1.8], [89, 9, 1.8], [-53, 9, 1.8])
  }, { shade: 0.3, age: 0.7, bevel: 0.2 })
  surfaces(P, D, -21, 101, 0.84)
  P.guard(20, 101)
  paddle(P, 65, 96, 0)
  P.make((B) => B.move(-43, 45, 0, () => B.turn('x', 8, () => B.with(WHITE, () => B.slab(13, 23, 6, 1.4)))))
  dead(P, 34, 78, 3.4, '#5a120d')
  paddle(P, 16, 50, -1)
  P.make((B) => B.move(66, 53, 0, () => {
    B.with(S.darkMetal, () => B.slab(12, 14, 1.6, 0.5))
    B.turn('x', -12, () => B.with(WHITE, () => B.slab(19, 9, 11, 1.4)))
  }))
  // Off. There is no anti-skid for the wire: brakes that let go of a wheel that
  // has stopped turning are no use to anybody on a flight deck.
  paddle(P, 16, 15.4, 0)
  P.make((B) => B.move(64, 16, 0, () => {
    B.with(S.darkMetal, () => B.lathe([[6, 0], [6, 1.4], [5.4, 2], [0, 2]], 12))
    B.with(WHITE, () => B.lathe([[4.6, 1.6], [4.6, 8], [3.8, 9], [0, 9]], 12))
  }))
}

/** Parking brake: a tee on the end of a rod, pushed home for flying. */
function brakeHandle(P) {
  const w = 30
  const cap = P.kit.A.piece(w, 9, (p) => p.hazard([[-w / 2, -4.5], [w / 2, -4.5], [w / 2, 4.5], [-w / 2, 4.5]], { pitch: 6 }))
  P.art((p) => p.shade(-61, 153, 20, 0.6, 1, 0.6))
  P.make((B) =>
    B.move(-61, 153, 0, () => {
      B.with(S.metal, () => B.rod([0, 0, 0], [0, 0, 15], 3, 3, 8))
      B.move(0, 0, 13, () => {
        B.with({ ...S.yellow, wear: 0 }, () => B.slab(w, 9, 8, 1.8))
        B.with(S.print, () => B.card(0, 0, 8.1, w - 3.4, 5.6, cap.rect))
      })
    }),
  )
}

/** Where the tail and the spoilers are. Drawn 80 by 62, and fitted `k` of that. */
function surfaces(P, D, x, y, k) {
  const [w, h] = [80, 62]
  block(P, x, y, [w * k, h * k, 5 * k], T, CASE, (p) => {
    p.g.save()
    p.g.translate(x, -y)
    p.g.scale(k, k)
    p.g.translate(-x, y)
    p.rect(x, y, w - 8, h - 8, FACE, 3)
    p.text('SPOILER', x, y + 23.6, 2.8, INK, 'center', 700)
    p.text('L', x - 29, y + 15.6, 3, INK, 'center', 700)
    p.text('R', x + 29, y + 15.6, 3, INK, 'center', 700)
    // Stabilizer to the left, rudders to the right.
    const [a, b] = [x - 23, y - 8]
    const at = SCALE.stab
    p.ticks(a, b, 14, 16.4, range(-15, 35, 5), at, INK, 0.5)
    p.ticks(a, b, 13, 16.4, [-10, 0, 10, 20, 30], at, INK, 0.8)
    p.numbers(a, b, 20, [35, 20, 10, 0], at, 2.8, (v) => String(v))
    p.numbers(a, b, 20, [-15], at, 2.8, () => '15')
    p.text('UP', a + 1, b + 16.6, 2.4)
    p.text('DN', a + 7, b - 16, 2.4)
    p.text('HORIZ\nTAIL', a - 5, b + 7, 2.2)
    const [c, d] = [x + 22, y + 4]
    p.text('RUDDER', c, d + 5, 2.6, INK, 'center', 700)
    const rud = (v) => 180 - v * 1.6
    p.ticks(c, d, 17, 19.4, range(-30, 30, 10), rud, INK, 0.6)
    p.numbers(c, d, 23, [-30, 0, 30], rud, 2.8, (v) => String(Math.abs(v)))
    p.text('L', c - 12, d - 5, 2.6)
    p.text('R', c + 12, d - 5, 2.6)
    screws(p, [x - 36, y + 27, 1.5], [x + 36, y + 27, 1.5], [x - 36, y - 27, 1.5], [x + 36, y - 27, 1.5])
    p.g.restore()
  }, { bevel: 1 })
  ;[[-19, ID.SPLR_LO], [-9, ID.SPLR_LI], [9, ID.SPLR_RI], [19, ID.SPLR_RO]].forEach(([dx, id]) => P.wheel(x + dx * k, y + 15.6 * k, id, D.spoiler, 7.4 * k, 7 * k, T + 0.3))
  needle(P, x - 23 * k, y - 8 * k, ID.STAB_L, 14.6 * k, { w: 1.6, z: 0.9 })
  needle(P, x - 23 * k, y - 8 * k, ID.STAB_R, 11 * k, { w: 1.6, z: 1.3, cap: 0 })
  // One each for the left and the right rudder. They hang from one hub and here
  // they always agree, so the one behind is the broader or it would never show.
  needle(P, x + 22 * k, y + 4 * k, ID.RUDDER, 14 * k, { w: 2.5, z: 0.9, tail: 0, cap: 0 })
  needle(P, x + 22 * k, y + 4 * k, ID.RUDDER, 17 * k, { w: 1.5, z: 1.4, tail: 0 })
}

/* ------------------------------------------------------------------ *
 *  Right vertical console: hook, and what the displays show            *
 * ------------------------------------------------------------------ */

function rightSlope(P) {
  const box = (y0, y1, draw) =>
    block(P, 0, 0, [[-94, y0], [edge(y0) - 8, y0], [edge(y1) - 7, y1], [-94, y1]], 0.6, BOX, draw, { shade: 0.3, age: 0.7, bevel: 0.2 })
  const [hx, hy] = HOOK_SLOT
  box(192, 284, (p) => {
    p.shade(hx, hy, 36, 0.6, 0.6, 1.2)
    p.rect(hx, hy, 14, 60, '#010101', 6)
    p.frame(hx, hy, 17, 63, '#2f3335', 0.7, 7)
    p.text('UP', hx - 16, hy + 33, 3.4, INK, 'center', 700)
    p.text('DN', hx - 16, hy - 33, 3.4, INK, 'center', 700)
    // The other way of getting it down is written beside the handle, inboard,
    // and its stripes run up to the slot because it is the same handle.
    p.hazard([[-80, 217], [-46, 217], [-46, 261], [-80, 261]], { w: 2.8, pitch: 7, inner: BOX })
    p.rect(-48, 239, 5, 38.4, BOX)
    for (const [t, y] of [['EMERG', 254], ['DOWN', 248.4], ['PULL', 242.4], ['TURN', 236.8]]) p.text(t, -74.4, y, 3.4, INK, 'left', 700)
    p.arc(-65, 224.6, 6.4, -72, 72, INK, 0.9)
    p.path([[-73.4, 224], [-68.6, 225.4], [-72, 229]], INK)
    p.rect(hx, hy, 14, 60, '#010101', 6)
    p.text('HOOK', -10, 276, 5, INK, 'center', 700)
    p.text('ROUNDS', 6, 254, 3.4, INK, 'center', 700)
    p.rect(6, 243, 26, 11, '#020202', 0.8)
    p.frame(6, 243, 26, 11, '#6a6f71', 0.4, 0.8)
    ;[...'676'].forEach((c, i) => p.text(c, -0.6 + i * 6.6, 243, 5.6, INK, 'center', 700))
    screws(p, [-88, 262, 1.8], [-88, 210, 1.8], [30, 272, 1.8], [54, 200, 1.8], [-6, 233, 1.4], [18, 233, 1.4])
  })
  lamp(P, 6, 268, 4, ID.L_HOOK, '#ff2418')
  // The counter is set by hand, with a plain knob on a bare plate beside it.
  block(P, 32, 243, [20, 27, 1.4], 1.2, '#b4bab8', (p) => screws(p, [39, 254, 1.4], [39, 232, 1.4]))
  P.make((B) => B.move(30, 243, 1.2, () => B.with(S.metal, () => B.lathe([[4, 0], [4, 8.6], [3.2, 9.6], [0, 9.6]], 12, (k) => (k === 1 ? 0.6 : 0)))))

  box(4, 187, (p) => {
    // Each title sits on a bracket over the switches that belong to it.
    const head = (t, x, y, w) => {
      p.text(t, x, y, 3.1, INK, 'center', 700)
      if (!w) return
      const k = t.length * 1.25 + 2.4
      for (const e of [-1, 1]) p.path([[x + e * k, y], [x + (e * w) / 2, y], [x + (e * w) / 2, y - 2.6]], INK, 0.45)
    }
    const sw = (x, y, t, marks) => {
      p.text(t, x, y + 9.6, 2.5, INK, 'center', 700, 0.86)
      const n = marks.length
      marks.forEach((m, i) => p.text(m, x - 9.6, y + (n < 3 ? 3.6 - i * 7.2 : 5.4 - i * 5.4), 2.4, INK, 'right'))
    }
    p.text('DISPLAYS', -30, 181.6, 3.6, INK, 'center', 700)
    p.text('MODE', -60, 173.6, 3.1, INK, 'center', 700)
    head('HUD', -4, 176.6, 52)
    sw(-20, 161, 'DECLUTTER', ['ON', 'OFF'])
    sw(18, 161, 'AWL', ['ILS', 'ACL'])
    head('VDI', -4, 149.6, 52)
    sw(-20, 134, 'MODE', ['TV', 'NORM'])
    sw(18, 134, 'AWL', ['ILS', 'ACL'])
    head('HSD', -4, 122.6, 52)
    sw(-20, 107, 'MODE', ['NAV', 'TID', 'ECM'])
    sw(18, 107, 'ECM', ['ORIDE', 'OFF'])
    head('POWER', -20, 92, 92)
    for (const [t, x] of [['VDI', -58], ['HUD', -20], ['HSD/ECM', 18]]) sw(x, 76, t, ['ON', 'OFF'])
    head('STEER CMD', -31, 64, 96)
    p.text('PITCH LAD', 56, 66, 3.1, INK, 'center', 700)
    p.arc(56, 51, 11.4, -50, 44, INK, 0.5)
    p.path([[62.4, 59.4], [66.6, 58], [64, 62.2]], INK)
    p.text('BRT', 70, 58.4, 2.5)
    p.text('ELEV LEAD', -52, 27, 3.1, INK, 'center', 700)
    p.rect(-52, 17, 20, 9, '#020202', 0.6)
    p.frame(-52, 17, 20, 9, '#6a6f71', 0.4, 0.6)
    ;[...'000'].forEach((c, i) => p.text(c, -58.2 + i * 6.2, 17, 5.4, INK, 'center', 700))
    p.text('MILS', -35, 17, 2.6)
    p.line(-88, 34, 86, 34, '#3a3f41', 0.5)
    screws(p, [-89, 9, 1.8], [87, 9, 1.8], [54, 180, 1.8], [-89, 182, 1.8], [44, 128, 1.8], [76, 80, 1.8])
  })
  ;[['T.O.', 164], ['CRUISE', 149], ['A/A', 134], ['A/G', 119], ['LDG', 104]].forEach(([t, y]) => mode(P, -58, y, t, t === 'LDG', { a: 18, seat: 6, dx: -10.4, dy: 0, align: 'right', mm: 3 }))
  ;[['TACAN', -73], ['DEST', -52], ['AWL/PCD', -31], ['VEC', -10], ['MAN', 11]].forEach(([t, x]) => mode(P, x, 46, t, t === 'TACAN', { a: 18, seat: 6, dy: 11.6, mm: 2.6 }))
  for (const [x, y, up] of [[-20, 161, -1], [18, 161, 1], [-20, 134, -1], [18, 134, 1], [-20, 107, 1], [18, 107, -1], [-58, 76, 1], [-20, 76, 1], [18, 76, 1]]) paddle(P, x, y, up)
  P.knob(56, 47, 8, 30, { h: 11 })
  P.knob(-10, 17, 6, -20, { h: 9 })
}

export function buildFrontPanels(kit) {
  const D = strips(kit.A)
  leftPanel(kit, D)
  rightPanel(kit, D)
  leftKnee(kit)
  rightKnee(kit, D)
  vdiBezel(kit)
  hsdBezel(kit)
  pedestal(kit)
  const sheet = slopeSheet(kit)
  sheet(-1, (P) => leftSlope(P, D))
  sheet(1, (P) => rightSlope(P))
}
