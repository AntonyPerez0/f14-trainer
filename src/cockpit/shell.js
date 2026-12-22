import * as THREE from 'three'

import { KIND } from './PitGeometry.js'
import { S } from './Panel.js'
import { FRAME, OPENING, outline } from '../hud/combiner.js'
import { CAUTIONS, CREST, HOUSING, INDEXER, LIP_Z, PEDESTAL, SILL, SLOPE, STALLS, THREATS, VIEW_EYE_M, lipY, onPane } from './pitLayout.js'
import { canopyJettison } from './frontPanels.js'
import { ID } from './instruments.js'
import { LIVE } from './pitMaterial.js'

/**
 * Everything that is not an instrument: the metal, the padding, the canopy's
 * bones, the seat and the man in it.
 */

const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => t * t * (3 - 2 * t)
const E = VIEW_EYE_M
const toEye = (_t, p) => [E.x - p.x, E.y - p.y, E.z - p.z]

/* ------------------------------------------------------------------ *
 *  The canopy's cross-section                                          *
 * ------------------------------------------------------------------ */

/** Half-width and height of the glass at a station, metres. */
export function canopyAt(z) {
  // From the windscreen bow aft. Highest over the second seat, then down again.
  const peak = z < -5.9 ? lerp(1.405, 1.6, smooth(Math.min(Math.max((z + 7.4) / 1.5, 0), 1))) : lerp(1.6, 1.36, smooth(Math.min((z + 5.9) / 1.9, 1)))
  const half = z < -7 ? lerp(0.415, 0.432, (z + 7.5) / 0.5) : z < -5.6 ? 0.435 : lerp(0.435, 0.33, Math.min((z + 5.6) / 1.6, 1))
  return { peak, half }
}

/** A point on the arch at station z; `a` runs 0 (left sill) to 1 (right sill). */
export function archPoint(z, a, grow = 0) {
  const { peak, half } = canopyAt(z)
  const t = Math.PI * (1 - a)
  // A squashed superellipse: fuller at the shoulders than a circle.
  const p = 2 / 2.35
  const c = Math.cos(t)
  const s = Math.sin(t)
  const x = Math.sign(c) * Math.pow(Math.abs(c), p) * (half + grow)
  const y = SILL.y + Math.pow(Math.max(s, 0), p) * (peak - SILL.y + grow)
  return [x, y, z]
}

/** The windscreen bow, which the head of the centre pane's frame meets. */
export function bowPoint(a, grow = 0, dz = 0) {
  const p = archPoint(-7.4, a, grow)
  const up = (p[1] - SILL.y) / 0.555
  return [p[0], p[1], -7.5 - 0.03 * up + dz]
}

/**
 * The outer edge of the centre pane's frame, where a quarter pane begins, top to
 * bottom. `s` is -1 for the left leg and 1 for the right.
 */
export function postPoint(s, t) {
  const a = lerp(0.36, -0.2, t) * Math.PI
  return onPane(...outline(FRAME, s > 0 ? a : Math.PI - a), 0.99)
}

/** Inside edge of the canopy sill, seen from above. */
export function sillX(z) {
  if (z > -7.5) return SILL.halfW
  const t = Math.min((-7.5 - z) / 0.78, 1)
  return lerp(SILL.halfW, 0.262, t * t * 0.55 + t * 0.45)
}

/* ------------------------------------------------------------------ */

export function buildShell(kit) {
  const { B } = kit
  walls(B)
  glareshield(B)
  canopyFrame(B)
  frontOffice(B)
  canopyJettison(kit)
  acmHousing(kit)
  windscreenFrame(B)
  frameLights(kit)
  compass(kit)
  mirrorsAndHandles(B)
  seat(B)
  pedals(B)
  backOffice(B)
}

/** The tub: skins, stiffeners, plumbing. */
function walls(B) {
  // Floor, in two halves with the seat rails between them.
  B.with(S.frame, () => {
    B.move(0, 0.08, -7.0, () => B.box(1.04, 0.02, 2.3, 0.004))
    for (let i = 0; i < 9; i++) B.move(0, 0.093, -7.85 + i * 0.16, () => B.box(0.5, 0.006, 0.03, 0.002))
  })
  // The bulkhead behind the seat, and the shelf over it.
  B.with(S.grey, () => {
    B.move(0, 0.5, -6.06, () => B.box(1.0, 0.82, 0.03, 0.004))
    B.move(0, 0.9, -5.98, () => B.box(0.82, 0.03, 0.22, 0.006))
    for (const x of [-0.36, -0.24, 0.24, 0.36]) B.move(x, 0.66, -6.09, () => B.box(0.022, 0.46, 0.03, 0.004))
  })
  // The nose side of the footwell.
  // Its corners are cut, or they stand up outside the canopy sill.
  B.with(S.black, () => {
    const w = sillX(-8.03)
    B.poly([[-0.5, 0.05, -8.03], [0.5, 0.05, -8.03], [0.5, 0.64, -8.03], [w, 0.84, -8.03], [-w, 0.84, -8.03], [-0.5, 0.64, -8.03]], [0, 0, 1])
  })
  // The toe board: beyond it is nose, and nothing of the nose shows in here.
  const toe = [[0.08, -7.795], [0.2, -7.88], [0.35, -7.945], [0.66, -7.955]]
  B.with(S.grey, () => B.skin(6, 3, (u, v) => [lerp(-0.5, 0.5, u), ...toe[Math.round(v * 3)]]))

  for (const s of [-1, 1]) {
    // Side wall: a shallow S from the sill out to the console and down.
    const prof = [[0.425, 0.842], [0.436, 0.8], [0.462, 0.75], [0.486, 0.69], [0.497, 0.62], [0.5, 0.36], [0.5, 0.07]]
    B.with(S.grey, () =>
      B.skin(prof.length - 1, 22, (u, v) => {
        const [x, y] = prof[Math.round(u * (prof.length - 1))]
        const z = lerp(-7.98, -5.95, v)
        const pinch = z < -7.5 ? (sillX(z) - SILL.halfW) * 0.8 : 0
        return [s * (x + pinch), y, z]
      }, { flip: s < 0 }),
    )
    // Frames standing off the skin.
    for (const z of [-7.58, -7.3, -7.02, -6.74, -6.46, -6.18]) {
      B.with(S.frame, () =>
        B.sweep(
          prof.slice(0, 5).map(([x, y]) => [s * (x - 0.006), y, z]),
          [[-0.011, 0], [0.011, 0], [0.011, 0.012], [-0.011, 0.012]],
          { ups: () => [-s, 0.25, 0], wear: (e) => (e === 2 ? 0.4 : 0) },
        ),
      )
      for (const y of [0.8, 0.74, 0.69]) {
        const x = y > 0.78 ? 0.424 : y > 0.72 ? 0.453 : 0.475
        B.move(s * x, y, z, () => B.turn('y', -s * 90, () => rivet(B, 0.0032)))
      }
    }
    // Longerons and the bundles that run along them.
    B.with(S.frame, () => B.move(s * 0.448, 0.765, -6.75, () => B.turn('z', s * 24, () => B.box(0.012, 0.026, 1.55, 0.003))))
    B.with(S.rubber, () => {
      const run = (y, r, off) => {
        const pts = []
        for (let i = 0; i <= 18; i++) {
          const z = lerp(-7.52, -6.05, i / 18)
          pts.push([s * (off + Math.sin(i * 1.9 + y * 40) * 0.0025), y + Math.sin(i * 1.1) * 0.003, z])
        }
        B.sweep(pts, round(r, 6), {})
      }
      run(0.707, 0.0085, 0.468)
      run(0.688, 0.006, 0.474)
      run(0.728, 0.0055, 0.462)
    })
    for (let i = 0; i < 6; i++)
      B.with(S.metal, () => B.move(s * 0.468, 0.708, -7.4 + i * 0.25, () => B.box(0.016, 0.05, 0.012, 0.002)))

    // Console boxes under the panels.
    B.with(S.frame, () => {
      B.move(s * 0.387, 0.35, -6.95, () => B.box(0.212, 0.5, 1.16, 0.006))
      B.move(s * 0.281, 0.585, -6.95, () => B.box(0.008, 0.05, 1.16, 0.003))
    })
    // Side cheek filling the corner between instrument panel and wall.
    B.with(S.black, () => B.move(s * 0.43, 0.705, -7.74, () => B.box(0.05, 0.26, 0.1, 0.004)))
  }
}
const round = (r, n = 8) =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r])

/** A dome-headed rivet standing on local +Z. */
function rivet(B, r = 0.003) {
  B.lathe([[r, 0], [r * 0.8, r * 0.45], [0, r * 0.62]], 6)
}

/* ------------------------------------------------------------------ */

const SHIELD_X = 0.412

/**
 * The glareshield's cross-section at x, from under the lip, round it, forward
 * over the top: height, station, and how far it has drawn in by then.
 */
function shieldProfile(x) {
  const y = lipY(x)
  const drop = lipY(0) - y
  const crest = CREST.y - drop * 0.6
  const z = LIP_Z
  return [
    [y - 0.026, z - 0.05, 1],
    [y - 0.025, z - 0.012, 1],
    [y - 0.021, z - 0.003, 1],
    [y - 0.012, z + 0.002, 1],
    [y - 0.004, z - 0.002, 1],
    [y, z - 0.011, 1],
    [lerp(y, crest, 0.12), z - 0.05, 0.995],
    [lerp(y, crest, 0.35), z - 0.13, 0.97],
    [lerp(y, crest, 0.7), z - 0.25, 0.9],
    [crest, CREST.z, 0.8],
    [crest - 0.03, CREST.z - 0.12, 0.7],
    [crest - 0.075, CREST.z - 0.24, 0.62],
  ]
}

/** The projector's lens, sunk in the top of the housing. */
const LENS = { at: [0, 1.0395, -7.722], leanDeg: 12, r: 0.04, h: 0.0042 }

/** The top of the weapons panel's housing: its corners, back edge first. */
function housingTop() {
  const H = HOUSING
  const w = H.w / 2
  const lean = (Math.tan((H.leanDeg * Math.PI) / 180) * (H.yHigh - H.yLow)) / 2
  const y = 1.0305
  return {
    lean,
    aft: [[-w + 0.004, H.yHigh, H.aft - lean], [w - 0.004, H.yHigh, H.aft - lean]],
    fwd: [[-w + 0.012, y, H.fwd], [w - 0.012, y, H.fwd]],
  }
}

/** Every line across the coaming that could be the one you look over. */
let ridges = null
function coamingRidges() {
  if (ridges) return ridges
  const rows = shieldProfile(0).map((_, k) =>
    Array.from({ length: 35 }, (_, i) => {
      const x = lerp(-SHIELD_X, SHIELD_X, i / 34)
      const [y, z, draw] = shieldProfile(x)[k]
      return [x * draw, y, z]
    }),
  )
  const top = housingTop()
  // The far half of the lens ring, which is the half that shows.
  const t = (LENS.leanDeg * Math.PI) / 180
  const ring = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (1 - i / 12)
    const [u, v] = [Math.cos(a) * LENS.r, Math.sin(a) * LENS.r]
    return [LENS.at[0] + u, LENS.at[1] + v * Math.sin(t) + LENS.h * Math.cos(t), LENS.at[2] - v * Math.cos(t) + LENS.h * Math.sin(t)]
  })
  ridges = [...rows, top.aft, top.fwd, ring]
  return ridges
}

/**
 * The top edge of the coaming as it is seen from `eye`, aircraft frame: tangents
 * right and up, left to right across the windscreen. The HUD is thrown on the
 * glass beyond it, so this is as far down as any of it can be seen.
 */
export function coamingRim(eye) {
  const out = []
  for (let i = 0; i <= 60; i++) out.push([lerp(-0.3, 0.3, i / 60), -1])
  for (const row of coamingRidges()) {
    const p = row.map(([x, y, z]) => [(x - eye.x) / (eye.z - z), (y - eye.y) / (eye.z - z)])
    for (const o of out) {
      // Straight lines stay straight when you look at them, so between two
      // points of a ridge this is exact.
      const j = p.findIndex((q) => q[0] >= o[0])
      if (j < 1) continue
      const k = (o[0] - p[j - 1][0]) / (p[j][0] - p[j - 1][0] || 1)
      o[1] = Math.max(o[1], lerp(p[j - 1][1], p[j][1], k))
    }
  }
  return out
}

function glareshield(B) {
  const X = SHIELD_X
  const prof = shieldProfile
  B.with(S.crackle, () =>
    B.skin(34, 11, (u, v) => {
      const x = lerp(-X, X, u)
      const p = prof(x)[Math.round(v * 11)]
      return [x * p[2], p[0], p[1]]
    }, { wear: (_u, v) => (v > 0.3 && v < 0.5 ? 0.35 : 0) }),
  )
  // The deck under it, out to the windscreen's base. Without this there is a
  // hole either side for the sun to get in by, and it lights the footwells.
  B.with(S.black, () =>
    B.skin(6, 8, (u, v) => {
      const z = lerp(-7.745, -8.3, v)
      return [lerp(-1, 1, u) * (sillX(z) + 0.012), SILL.y - 0.012, z]
    }),
  )
  B.with(S.black, () => B.move(0, 0.8, -8.29, () => B.box(0.62, 0.1, 0.02, 0.002)))
  // The lip is padded and sewn: a leather roll over the metal, stitched just on
  // the pilot's side of its crown and piped where it meets the panel.
  const edge = (dy, dz, r, st, n = 40) => {
    const pts = []
    for (let i = 0; i <= n; i++) {
      const x = lerp(-X - 0.002, X + 0.002, i / n)
      pts.push([x, lipY(x) + dy, LIP_Z + dz])
    }
    B.with(st, () => B.sweep(pts, round(r, 8), { up: [0, 0, 1] }))
  }
  const roll = { y: -0.0125, z: -0.0055, r: 0.0112 }
  edge(roll.y, roll.z, roll.r, { c: [0.018, 0.018, 0.019], rough: 0.66, metal: 0, kind: KIND.LEATHER })
  edge(-0.0245, -0.013, 0.0035, S.rubber)
  B.with(S.thread, () => {
    for (let i = 0; i < 118; i++) {
      const x = lerp(-X + 0.004, X - 0.004, (i + 0.5) / 118)
      const y = lipY(x)
      const slope = Math.atan2(lipY(x + 0.004) - lipY(x - 0.004), 0.008)
      // From the middle of the roll out to the flat of it that faces up and back.
      // Any further forward and there is sky behind the thread and no leather.
      const out = roll.r * Math.cos(Math.PI / 8) + 0.0003
      B.move(x, y + roll.y, LIP_Z + roll.z, () =>
        B.turn('z', (slope * 180) / Math.PI, () => B.turn('x', -67.5, () => B.poly([[-0.0022, -0.0007, out], [0.0022, -0.0007, out], [0.0022, 0.0007, out], [-0.0022, 0.0007, out]], [0, 0, 1]))),
      )
    }
  })
  // Seam and vents: the shield is three pieces, and the windscreen is demisted
  // through the slot along its front.
  B.with(S.rubber, () => {
    for (const s of [-1, 1]) {
      const pts = [0.08, 0.35, 0.7, 1].map((t) => {
        const x = s * lerp(0.2, 0.165, t)
        const c = CREST.y - (lipY(0) - lipY(x)) * 0.6
        return [x, lerp(lipY(x), c, t) + 0.0004, lerp(LIP_Z - 0.02, CREST.z, t)]
      })
      B.sweep(pts, [[-0.0016, -0.001], [0.0016, -0.001], [0.0016, 0.0012], [-0.0016, 0.0012]], {})
    }
    for (let i = -7; i <= 7; i++) {
      if (Math.abs(i) < 2) continue
      const x = i * 0.036
      const c = CREST.y - (lipY(0) - lipY(x / 0.84)) * 0.6
      B.move(x, lerp(c, lipY(x), 0.08) + 0.0002, CREST.z + 0.045, () => B.turn('x', 8, () => B.box(0.026, 0.0015, 0.006, 0.0005)))
    }
  })
  for (const s of [-1, 1])
    for (const [x, t] of [[0.17, 0.14], [0.27, 0.16], [0.35, 0.18], [0.16, 0.75], [0.25, 0.78]]) {
      const c = CREST.y - (lipY(0) - lipY(x)) * 0.6
      B.move(s * x * lerp(1, 0.84, t), lerp(lipY(x), c, t) + 0.001, lerp(LIP_Z - 0.02, CREST.z, t), () =>
        B.turn('x', -82, () => B.with(S.darkMetal, () => B.lathe([[0.0036, -0.001], [0.0036, 0.0007], [0.0024, 0.0014], [0, 0.0014]], 8))),
      )
    }
}

/**
 * The white metal the front panels are let into: the sheets behind the
 * instruments, the bodies of the two vertical consoles, the pedestal between
 * the pilot's shins, and what hangs under the coaming.
 */
function frontOffice(B) {
  // Black behind the instrument panels, cut to the drape of the coaming.
  B.with(S.black, () => B.poly([[-0.41, 0.7, -7.722], [0.41, 0.7, -7.722], [0.41, 0.835, -7.745], [0.3, 0.93, -7.76], [0.2, 1.022, -7.775], [-0.2, 1.022, -7.775], [-0.3, 0.93, -7.76], [-0.41, 0.835, -7.745]], [0, 0, 1]))
  // Behind the stack, so that nobody can see past it to the shroud.
  B.with(S.black, () => {
    B.move(0, 0.875, -7.71, () => B.box(0.212, 0.17, 0.11, 0.004))
    B.move(0, 0.71, -7.64, () => B.turn('x', -14, () => B.box(0.196, 0.17, 0.1, 0.004)))
  })
  B.with(S.light, () => {
    // The pedestal: narrow, because the pilot's shins go either side of it.
    const [, y, z] = PEDESTAL.origin
    B.move(0, y - 0.29, z - 0.075, () => B.box(0.186, 0.56, 0.12, 0.006))
  })
  const rise = Math.tan((SLOPE.riseDeg * Math.PI) / 180)
  const run = Math.cos((SLOPE.riseDeg * Math.PI) / 180) * SLOPE.len
  for (const s of [-1, 1]) {
    const roll = Math.tan((SLOPE.rollDeg * Math.PI) / 180)
    // Tops of the body, a little under the panels that are screwed to it.
    const at = (dx, t) => [s * (SLOPE.x + dx), SLOPE.y - 0.004 + rise * run * t + dx * roll, SLOPE.z - run * t]
    const [ia, ib] = [at(-SLOPE.halfW, 0), at(-SLOPE.halfW, 1)]
    const [oa, ob] = [at(SLOPE.halfW, 0), at(0.052, 1)]
    B.with(S.light, () => {
      B.poly([ia, oa, ob, ib], [0, 1, 1])
      // The side by the pilot's shin, and the end he cannot see.
      B.poly([ia, ib, [ib[0], 0.1, ib[2]], [ia[0], 0.1, ia[2]]], [-s, 0, 0])
      B.poly([ib, ob, [ob[0], 0.1, ob[2]], [ib[0], 0.1, ib[2]]], [0, 0, -1])
    })
    // Circuit breakers down the inside of it, where a knee can find them.
    B.with(S.black, () => B.move(s * (SLOPE.x - SLOPE.halfW - 0.001), 0.545, -7.575, () => B.box(0.006, 0.15, 0.062, 0.002)))
    for (let i = 0; i < 10; i++) {
      const p = [s * (SLOPE.x - SLOPE.halfW - 0.004), 0.484 + (i % 5) * 0.03, i < 5 ? -7.59 : -7.561]
      B.with(S.yellow, () => B.rod(p, [p[0] - s * 0.003, p[1], p[2]], 0.0062, 0.0062, 6))
      B.with(S.rubber, () => B.rod(p, [p[0] - s * 0.011, p[1], p[2]], 0.004, 0.0036, 6))
    }
    // The floodlight clipped under the coaming: a housing, a clamp, its lead.
    B.with(S.frame, () => {
      B.move(s * 0.318, 0.895, -7.705, () => B.turn('z', s * -38, () => B.box(0.05, 0.032, 0.034, 0.004)))
      B.rod([s * 0.338, 0.878, -7.705], [s * 0.362, 0.858, -7.705], 0.0125, 0.0105, 10)
    })
    B.with({ ...S.thread, c: [0.4, 0.4, 0.38] }, () =>
      B.sweep([[s * 0.36, 0.857, -7.705], [s * 0.374, 0.835, -7.7], [s * 0.372, 0.8, -7.7], [s * 0.392, 0.775, -7.7]], round(0.0022, 5), { up: [0, 0, 1] }),
    )
  }
}

/* ------------------------------------------------------------------ */

const STEPS = 40

function canopyFrame(B) {
  const arch = (f, n = STEPS) => Array.from({ length: n + 1 }, (_, i) => f(i / n))
  const outward = (_t, p) => {
    const d = [p.x * 1.15, p.y - 0.95, 0.0]
    return d
  }
  // The windscreen bow, and right behind it the canopy's own front frame, with
  // the rubber they close on between the two.
  B.with(S.frame, () =>
    B.sweep(arch((a) => bowPoint(a, 0, -0.008)), [[-0.0125, 0.003], [-0.0095, 0], [0.0055, 0], [0.0085, 0.003], [0.0085, 0.018], [-0.0125, 0.018]], {
      ups: outward, wear: (e) => (e === 0 || e === 2 ? 0.75 : 0),
    }),
  )
  B.with(S.rubber, () =>
    B.sweep(arch((a) => bowPoint(a, 0.004, 0.0035)), round(0.0038, 6), { ups: outward }),
  )
  B.with(S.frame, () =>
    B.sweep(arch((a) => bowPoint(a, 0.004, 0.0165)), [[-0.0095, 0.003], [-0.007, 0], [0.0065, 0], [0.0095, 0.004], [0.0095, 0.016], [-0.0095, 0.016]], {
      ups: outward, wear: (e) => (e === 0 || e === 2 ? 0.75 : 0),
    }),
  )
  // Fasteners, every four centimetres, both rows.
  for (let i = 1; i < 34; i++) {
    const a = 0.02 + (i / 34) * 0.96
    for (const [g, dz] of [[-0.0002, -0.0102], [0.0036, 0.0162]]) {
      const p = bowPoint(a, g, dz)
      const d = new THREE.Vector3(-p[0] * 1.15, 0.95 - p[1], 0).normalize()
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(...p),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d),
        new THREE.Vector3(1, 1, 1),
      )
      B.at(m, () => B.with(i % 2 ? S.darkMetal : S.frame, () => rivet(B, 0.0036)))
    }
  }

  for (const s of [-1, 1]) {
    // Sill: windscreen base round to the canopy rail and all the way aft.
    const rail = []
    for (let i = 0; i <= 34; i++) {
      const z = lerp(-8.28, -4.25, i / 34)
      const x = z > -5.6 ? canopyAt(z).half - 0.012 : sillX(z)
      rail.push([s * x, SILL.y + (z < -7.9 ? 0.015 : 0), z])
    }
    B.with(S.frame, () =>
      B.sweep(rail, [[-0.022, -0.024], [0.022, -0.024], [0.022, 0.0], [0.014, 0.007], [-0.014, 0.007], [-0.022, 0.0]], {
        wear: (e) => (e === 2 || e === 4 ? 0.9 : 0),
      }),
    )
    B.with(S.rubber, () => B.sweep(rail.map(([x, y, z]) => [x + s * 0.012, y + 0.008, z]), round(0.0062, 6), {}))
    for (let i = 0; i < 20; i++)
      B.move(s * (SILL.halfW - 0.0005), SILL.y + 0.007, -7.42 + i * 0.075, () =>
        B.turn('x', -90, () => B.with(S.darkMetal, () => rivet(B, 0.0034))),
      )
    // Canopy locks.
    for (const z of [-7.24, -6.82, -6.4]) {
      B.with(S.darkMetal, () => {
        B.move(s * 0.402, 0.838, z, () => B.box(0.014, 0.03, 0.05, 0.003))
        B.rod([s * 0.398, 0.846, z - 0.016], [s * 0.398, 0.846, z + 0.016], 0.007, 0.007, 10)
      })
    }
  }

  // The bow between the two cockpits, and the one behind the second.
  for (const [z, w] of [[-5.92, 0.03], [-4.28, 0.03]])
    B.with(S.frame, () =>
      B.sweep(arch((a) => archPoint(z, a), 28), [[-w, 0.004], [-w + 0.006, 0], [w - 0.006, 0], [w, 0.004], [w, 0.02], [-w, 0.02]], {
        ups: outward, wear: (e) => (e === 0 || e === 2 ? 0.6 : 0),
      }),
    )
}

function mirrorsAndHandles(B) {
  // Mirror backs; the glass in them is a separate, reflective thing.
  for (const m of MIRRORS) {
    B.at(mirrorMatrix(m), () => {
      B.with(S.black, () => {
        B.move(0, 0, -0.008, () => B.box(m.w + 0.012, m.h + 0.012, 0.012, 0.0035))
        const loop = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [(a * m.w) / 2, (b * m.h) / 2, -0.003])
        B.sweep(loop, [[0, 0], [0.005, 0], [0.005, 0.006], [0, 0.006]], { up: [0, 0, 1], closed: true })
      })
      B.with(S.darkMetal, () => {
        B.rod([0, 0, -0.014], [0, 0.0, -0.03], 0.008, 0.008, 10)
        B.rod([0, 0, -0.03], [m.arm[0], m.arm[1], -0.03 + m.arm[2]], 0.0055, 0.0055, 8)
      })
    })
  }
  // The "towel racks" on the bow that everybody holds on to in the break.
  for (const s of [-1, 1]) {
    const a = s < 0 ? [0.135, 0.255] : [0.865, 0.745]
    const p = (t, out) => {
      const q = bowPoint(lerp(a[0], a[1], t), -out, 0.036)
      return q
    }
    const pts = [p(0, 0), p(0.02, 0.012), p(0.08, 0.02), p(0.35, 0.021), p(0.65, 0.021), p(0.92, 0.02), p(0.98, 0.012), p(1, 0)]
    B.with(S.darkMetal, () => B.sweep(pts, round(0.0054, 8), { up: [0, 0, 1] }))
    for (const t of [0, 1]) {
      const q = p(t, 0.002)
      B.move(q[0], q[1], q[2], () => B.with(S.frame, () => B.box(0.017, 0.017, 0.014, 0.003)))
    }
  }
}

/** Three mirrors on the bow. `arm` reaches from the back of one to the frame. */
export const MIRRORS = [
  { at: [-0.318, 1.255, -7.425], w: 0.1, h: 0.044, yaw: -32, pitch: 4, roll: 17, arm: [-0.012, 0.012, -0.03] },
  { at: [0, 1.403, -7.475], w: 0.15, h: 0.046, yaw: 0, pitch: 20, roll: 0, arm: [0, 0.02, -0.012] },
  { at: [0.318, 1.255, -7.425], w: 0.1, h: 0.044, yaw: 32, pitch: 4, roll: -17, arm: [0.012, 0.012, -0.03] },
]

/** Mirror frame: +Z is the way the glass faces, back at the pilot. */
export function mirrorMatrix(m) {
  const e = new THREE.Euler((m.pitch * Math.PI) / 180, (-m.yaw * Math.PI) / 180, (m.roll * Math.PI) / 180, 'YXZ')
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...m.at),
    new THREE.Quaternion().setFromEuler(e),
    new THREE.Vector3(1, 1, 1),
  )
}

/* ------------------------------------------------------------------ */

/** The face of the weapons panel's housing: origin at its middle. */
export function acmMatrix() {
  const m = new THREE.Matrix4().makeRotationX((-HOUSING.leanDeg * Math.PI) / 180)
  m.setPosition(0, (HOUSING.yLow + HOUSING.yHigh) / 2, HOUSING.aft + 0.0006)
  return m
}

function acmHousing({ B }) {
  const H = HOUSING
  const w = H.w / 2
  // A wedge: high at the back where the switches are, falling away forward so
  // that none of it stands between the pilot and the ramp.
  const { lean, aft, fwd } = housingTop()
  const a = [[-w, H.yLow, H.aft + lean], [w, H.yLow, H.aft + lean], aft[1], aft[0]]
  const f = [[-w, H.yLow, H.fwd], [w, H.yLow, H.fwd], fwd[1], fwd[0]]
  B.with(S.crackle, () => {
    B.poly(a, [0, 0, 1])
    B.poly([a[3], a[2], f[2], f[3]], [0, 1, 0])
    B.poly([a[0], a[3], f[3], f[0]], [-1, 0, 0])
    B.poly([a[1], a[2], f[2], f[1]], [1, 0, 0])
    B.poly(f, [0, 0, -1])
  })
  B.move(...LENS.at, () =>
    B.turn('x', -90 + LENS.leanDeg, () => {
      B.with(S.bezel, () => B.ring(LENS.r, 0.035, LENS.h, 0.001, 26))
      B.with({ c: [0.012, 0.02, 0.016], rough: 0.06, metal: 0, kind: KIND.FACE }, () => B.disc(0.0355, 0.002, null, 26))
    }),
  )
}

/**
 * The casting round the flat centre pane.
 *
 * Heavy, because it carries the bird-proof glass and the front of the canopy
 * sits on it, and it is the thing you look round on every approach: a tall round
 * hole a dozen degrees either side of the nose, with legs as wide as your hand.
 * The hole runs up to the bow and there is next to no metal over it.
 */
function windscreenFrame(B) {
  const N = 56
  const ang = (t) => t * Math.PI * 2
  const ring = (from, to, nv, style, wear) =>
    B.with(style, () =>
      B.skin(N, nv, (u, v) => {
        const a = ang(u)
        const p = from(a)
        const q = to(a)
        return p.map((x, i) => lerp(x, q[i], v))
      }, { wear, flip: true }),
    )
  const mix = (a, k, near) => {
    const p = outline(OPENING, a)
    const q = outline(FRAME, a)
    return onPane(lerp(p[0], q[0], k), lerp(p[1], q[1], k), near)
  }
  const glass = (a) => mix(a, 0, 1)
  const lip = (a) => mix(a, 0.13, 0.955)
  const shoulder = (a) => mix(a, 0.9, 0.95)
  // The reveal: the depth of the frame, seen slantwise, down to the seal.
  ring(glass, lip, 1, { ...S.black, rough: 0.7 }, null)
  ring(lip, shoulder, 2, { ...S.black, c: [0.042, 0.043, 0.045] }, (_u, v) => (v < 0.05 ? 0.85 : v > 0.95 ? 0.5 : 0))
  ring(shoulder, (a) => mix(a, 1, 1.0), 1, { ...S.black, rough: 0.6 }, null)
  // The bead of sealant the glass is bedded on, gone the colour of old brass.
  const loop = Array.from({ length: N }, (_, i) => mix(ang(i / N), 0.012, 0.994))
  B.with({ c: [0.16, 0.12, 0.045], rough: 0.6, metal: 0, kind: KIND.PLASTIC }, () =>
    B.sweep(loop, round(0.0018, 4), { ups: toEye, closed: true }),
  )
  // Bolts: a close row round the hole and an open one outside it.
  const bolt = (a, k, r, st) => {
    const p = new THREE.Vector3(...mix(a, k, 0.9535))
    const d = new THREE.Vector3(E.x - p.x, E.y - p.y, E.z - p.z).normalize()
    B.at(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d), new THREE.Vector3(1, 1, 1)), () =>
      B.with(st, () => rivet(B, r)),
    )
  }
  // Down both legs, from the stall lights to the coaming, the edge of the casting
  // is ribbed like the side of a coin: one low ridge every four tenths of a degree.
  const RIBS = 42
  const [high, step] = [2.6, 0.43]
  const beside = (el) => {
    const k = (el - OPENING.centreDeg) / OPENING.halfHDeg
    return Math.asin(Math.sign(k) * Math.pow(Math.abs(k), OPENING.power / 2))
  }
  const ribbed = [beside(high), beside(high - RIBS * step)]
  B.with({ ...S.black, c: [0.05, 0.051, 0.053], rough: 0.45 }, () => {
    for (const s of [-1, 1])
      for (let i = 0; i < RIBS; i++) {
        const at = (n, k, near) => {
          const a = beside(high - (i + n) * step)
          return mix(s > 0 ? a : Math.PI - a, k, near)
        }
        const crest = [at(0.5, 0.17, 0.942), at(0.5, 0.36, 0.942)]
        for (const [n, tilt] of [[0.06, 1], [0.94, -1]])
          B.poly([at(n, 0.15, 0.953), at(n, 0.38, 0.953), crest[1], crest[0]], [0, tilt, 1], 0.25)
      }
  })
  for (let i = 0; i < 34; i++) {
    const a = (-0.2 + (i / 33) * 1.4) * Math.PI
    const up = Math.asin(Math.sin(a))
    if (up > ribbed[0]) bolt(a, 0.24, 0.0028, S.darkMetal)
    if (i % 2) bolt(a, 0.8, 0.0034, S.frame)
  }
}

/** Something fixed to the frame, square to the pilot's eye, in millimetres. */
function facing({ az, el, near }, fn) {
  const r = Math.PI / 180
  const p = new THREE.Vector3(...onPane(Math.tan(az * r), Math.tan(el * r), near))
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(E.x, E.y, E.z), p, new THREE.Vector3(0, 1, 0))
  fn(m.scale(new THREE.Vector3(0.001, 0.001, 0.001)).setPosition(p), p)
}

/**
 * The lights on the windscreen frame.
 *
 * On the left leg the approach indexer, outboard, and beside it five cautions;
 * on the right leg the three threat lights and, under them, the standby compass.
 * A stall light each side above. Most of these are dark on a good day, and dark
 * is what they are here: only the ones the trainer can truthfully light are
 * wired to anything.
 */
function frameLights({ B, L, A }) {
  const box = (w, h, d) => {
    B.with(S.black, () => B.move(0, 0, -d / 2, () => B.box(w, h, d, 1.6)))
  }
  /** A legend that is read by its own light. `ink` on `bg` when lit. */
  const legend = (y, w, h, text, ink, bg, id) => {
    const dim = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`
    const art = A.piece(w + 5, h + 5, (p) => {
      p.fill(dim(bg, 0.014))
      p.text(text, 0, 0, text.includes('\n') ? 3.1 : 3.6, dim(ink, 0.05), 'center', 700, 0.86)
    }, 1.6)
    B.with(S.bezel, () => B.card(0, y, 0.6, w + 2, h + 1.6, null))
    const G = id ? L : B
    // Well inside the edge of the print, or a lit lamp picks up a hot rim from
    // whatever is next to it on the sheet.
    const [u0, v0, u1, v1] = art.rect
    const [du, dv] = [((u1 - u0) * 2.5) / (w + 5), ((v1 - v0) * 2.5) / (h + 5)]
    const put = () => G.with(S.print, () => G.card(0, y, 1, w, h, [u0 + du, v0 + dv, u1 - du, v1 - dv]))
    if (id) L.live(LIVE.LAMP, id, 110, [0, 0, 0], false, put)
    else put()
  }
  const RED = '#ff2a18'
  const GRN = '#38ff62'
  const INK = '#0c0504'

  facing(CAUTIONS, (m) => {
    B.at(m, () => box(31, 66, 46))
    L.at(m, () => B.at(m, () => {
      legend(25, 25, 9.6, 'WHEELS', INK, RED, ID.L_WHEELS)
      legend(12.6, 25, 9.6, 'BRAKES', INK, RED)
      legend(0.2, 25, 9.6, 'ACLS/AP', GRN, INK)
      legend(-12.2, 25, 9.6, 'NWS ENGA', GRN, INK)
      legend(-24.8, 25, 10.4, 'AUTO\nTHROT', GRN, INK, ID.L_ATHR)
    }))
  })
  facing(THREATS, (m) => {
    B.at(m, () => {
      box(30, 42, 40)
      legend(12.8, 24, 10.4, 'SAM', INK, RED)
      legend(0, 24, 10.4, 'AAA', INK, RED)
      legend(-12.8, 24, 10.4, 'AI', INK, RED)
    })
  })
  for (const s of [-1, 1])
    facing({ ...STALLS, az: s * STALLS.az }, (m) => {
      B.at(m, () => {
        box(48, 26, 24)
        legend(0, 40, 13, s < 0 ? 'L STALL' : 'R STALL', INK, RED)
        for (const x of [-22, 22]) B.move(x, 10.5, 0, () => B.with(S.darkMetal, () => rivet(B, 1.7)))
      })
    })

  // ---- the indexer -----------------------------------------------------------
  facing(INDEXER, (m, c) => {
    B.at(m, () => {
      B.with(S.black, () => B.move(0, 0, -13, () => B.box(33, 74, 26, 3)))
      B.with(S.bezel, () =>
        B.sweep([[-12.5, -33, -0.6], [12.5, -33, -0.6], [12.5, 33, -0.6], [-12.5, 33, -0.6]], [[0, 0], [2.6, 0], [2.6, 5], [0, 5]], {
          up: [0, 0, 1], closed: true, wear: (e) => (e === 2 ? 0.5 : 0),
        }),
      )
      B.with(S.rubber, () => B.card(0, 0, 0.3, 26, 67, null))
      B.move(11, 38, -13, () => B.with(S.darkMetal, () => B.rod([-22, 0, 0], [0, 0, 0], 2, 2, 8)))
    })
    const lamp = (id, c2, fn) =>
      L.at(m, () => L.live(LIVE.LAMP, id, 110, [0, 0, 0], false, () => L.with({ c: c2, rough: 0.3, metal: 0, kind: KIND.FACE }, fn)))
    // Two bars leaning together, not a joined chevron: a V for slow, which says
    // nose down, and the same thing stood on its head for fast.
    const bars = (y, d) => () => {
      for (const s of [-1, 1]) {
        const q = [[s * 3, y - d * 7.4], [s * 6.2, y - d * 7.4], [s * 10.4, y + d * 7.4], [s * 7.2, y + d * 7.4]]
        L.poly((s * d > 0 ? q : q.slice().reverse()).map(([x, v]) => [x, v, 0.9]), [0, 0, 1])
      }
    }
    lamp(ID.L_SLOW, [0.005, 0.048, 0.011], bars(21.5, 1))
    lamp(ID.L_ON, [0.062, 0.031, 0.003], () => {
      // The doughnut, in two halves with a gap either side.
      const n = 10
      for (const h of [0, Math.PI])
        for (let i = 0; i < n; i++) {
          const a = h + 0.2 + (i / n) * (Math.PI - 0.4)
          const b = h + 0.2 + ((i + 1) / n) * (Math.PI - 0.4)
          const at = (t, r) => [Math.cos(t) * r, Math.sin(t) * r, 0.9]
          L.poly([at(a, 6.6), at(a, 9.8), at(b, 9.8), at(b, 6.6)], [0, 0, 1])
        }
    })
    lamp(ID.L_FAST, [0.062, 0.005, 0.0035], bars(-21.5, -1))
    // The arm that holds it off the leg of the frame.
    const arm = onPane(Math.tan(-15.8 * Math.PI / 180), Math.tan(INDEXER.el * Math.PI / 180), 0.955)
    B.with(S.darkMetal, () => {
      for (const dy of [-0.02, 0.02]) B.rod([c.x, c.y + dy, c.z - 0.014], [arm[0], arm[1] + dy, arm[2]], 0.0045, 0.0045, 8)
    })
  })
}

/** The standby compass, hung off the outside of the right leg of the frame. */
export const COMPASS = { at: onPane(Math.tan(0.365), Math.tan(-0.165), 0.74), r: 0.019 }

function compass({ B, L, A }) {
  const C = COMPASS
  const c = new THREE.Vector3(...C.at)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(E.x - c.x, E.y - c.y, E.z - c.z).normalize())
  const m = new THREE.Matrix4().compose(c, q, new THREE.Vector3(0.001, 0.001, 0.001))
  // A strip of the whole horizon with a bit over at each end, so that the
  // window never runs off it. It runs BACKWARDS: the magnets hold the card still
  // and you are looking at the near side of it, where the figures have to read
  // up to the left to come out right under the line.
  const [LONG, SPAN] = [160, 480]
  const strip = A.piece(LONG, 15, (p) => {
    p.fill('#0a0b0d')
    for (let d = -60; d <= 420; d += 5) {
      const x = ((180 - d) / SPAN) * LONG
      p.line(x, -4.6, x, d % 30 ? -2.4 : -1.4, '#dfe2dc', d % 30 ? 0.4 : 0.8)
      const h = (d + 360) % 360
      if (d % 30 === 0) p.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[h] ?? h / 10, x, 1.7, 5, '#dfe2dc', 'center', 600)
    }
  }, 1.6)
  const [WIN, TALL] = [26, 15]
  B.at(m, () => {
    // A square instrument with a round clamp ring, and in that a letter-box.
    B.with(S.black, () => {
      B.move(0, 0, -13.5, () => B.box(45, 44, 26, 2))
      B.lathe([[20.5, -0.5], [20.5, 1.6], [19.6, 2.4], [0, 2.4]], 28, (k) => (k === 1 ? 0.7 : 0))
      B.move(0, -14.6, 2.4, () => B.slab(16, 6, 1.2, 0.5))
      B.move(0, 13.6, 2.4, () => B.slab(20, 4, 0.8, 0.4))
    })
    const [x, y] = [WIN / 2, TALL / 2]
    B.with(S.bezel, () =>
      B.sweep([[-x, -y, 2.4], [x, -y, 2.4], [x, y, 2.4], [-x, y, 2.4]], [[0, 0], [1.6, 0], [1.6, 1.3], [0, 1.3]], {
        up: [0, 0, 1], closed: true, wear: (e) => (e === 2 ? 0.6 : 0),
      }),
    )
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) B.move(sx * 19, sy * 18.6, -0.5, () => B.with(S.darkMetal, () => rivet(B, 2)))
    // Its hood, and the arm in to the frame.
    B.with(S.black, () => B.move(0, 23.4, -8, () => B.turn('x', -6, () => B.box(49, 2, 32, 0.8))))
  })
  const leg = onPane(Math.tan(0.275), Math.tan(-0.15), 0.96)
  B.with(S.darkMetal, () => B.rod([c.x - 0.012, c.y + 0.006, c.z - 0.022], leg, 0.0055, 0.0055, 8))
  const [u0, v0, u1, v1] = strip.rect
  const per = ((u0 - u1) * 360) / SPAN
  const zero = (u0 + u1) / 2 + ((u1 - u0) * 180) / SPAN
  const half = ((u1 - u0) * WIN) / LONG / 2
  L.at(m, () =>
    L.live(LIVE.SCROLLX, ID.COMPASS, per, [0, 0, 0], false, () =>
      L.with(S.face, () => L.card(0, 0, 2.7, WIN, TALL, [zero - half, v0, zero + half, v1])),
    ),
  )
  B.at(m, () => {
    B.with(S.needle, () => B.card(0, 0, 3, 0.5, TALL, null))
  })
}

/* ------------------------------------------------------------------ */

const CLOTH = { c: [0.062, 0.072, 0.046], rough: 0.92, metal: 0, kind: KIND.FABRIC }
const CLOTH_DARK = { c: [0.045, 0.052, 0.036], rough: 0.92, metal: 0, kind: KIND.FABRIC }
const STRAP = { c: [0.075, 0.078, 0.07], rough: 0.88, metal: 0, kind: KIND.FABRIC }
const CUSHION = { c: [0.028, 0.032, 0.028], rough: 0.9, metal: 0, kind: KIND.FABRIC }

/** An upholstered block: a box whose faces swell. */
function pillow(B, w, h, d, puff, n = 6) {
  const P = (u, v, s) => {
    const x = (u - 0.5) * 2
    const y = (v - 0.5) * 2
    const e = (1 - Math.pow(Math.abs(x), 5)) * (1 - Math.pow(Math.abs(y), 5))
    return [(x * w) / 2, (y * h) / 2, s * (d / 2 - puff + puff * e)]
  }
  B.skin(n, n, (u, v) => P(u, v, 1))
  B.box(w * 0.995, h * 0.995, (d - puff * 2) * 0.99, Math.min(w, h, d) * 0.12)
}

function seat(B) {
  // Rails up the bulkhead, bucket, back, and the headbox with the two
  // yellow-and-black loops that nobody wants to pull.
  B.with(S.darkMetal, () => {
    for (const s of [-1, 1]) B.move(s * 0.165, 0.7, -6.25, () => B.turn('x', 13, () => B.box(0.035, 1.05, 0.05, 0.005)))
  })
  B.with(S.black, () => {
    for (const s of [-1, 1]) {
      B.move(s * 0.222, 0.42, -6.62, () => B.box(0.022, 0.2, 0.46, 0.006))
      B.move(s * 0.205, 0.78, -6.38, () => B.turn('x', 13, () => B.box(0.03, 0.62, 0.11, 0.008)))
    }
    B.move(0, 0.31, -6.62, () => B.box(0.42, 0.04, 0.46, 0.006))
  })
  B.with(CUSHION, () => {
    B.move(0, 0.375, -6.63, () => B.turn('x', -90, () => pillow(B, 0.4, 0.44, 0.09, 0.022)))
    B.move(0, 0.76, -6.375, () => B.turn('x', 13, () => pillow(B, 0.36, 0.6, 0.08, 0.02)))
  })
  B.move(0, 1.2, -6.6, () => {
    // No wider than it has to be: the ship is abeam just past the edge of it.
    B.with({ ...S.black, kind: KIND.PLASTIC, rough: 0.6 }, () => {
      B.move(0, -0.01, 0.1, () => B.box(0.21, 0.2, 0.13, 0.01))
      for (const s of [-1, 1]) B.move(s * 0.098, -0.02, 0.05, () => B.box(0.012, 0.17, 0.1, 0.004))
    })
    B.with({ c: [0.03, 0.028, 0.025], rough: 0.7, metal: 0, kind: KIND.LEATHER }, () =>
      B.turn('y', 180, () => {
        for (const y of [-0.055, 0, 0.055]) B.move(0, y - 0.012, -0.022, () => pillow(B, 0.176, 0.053, 0.046, 0.018))
      }),
    )
    for (const s of [-1, 1]) {
      const loop = (t) => {
        const a = t * Math.PI
        return [s * 0.048 + Math.cos(a) * 0.03, 0.088 + Math.pow(Math.sin(a), 0.8) * 0.058, 0.05 - Math.sin(a) * 0.022]
      }
      const N = 9
      for (let i = 0; i < N; i++)
        B.with(i % 2 ? S.black : S.yellow, () =>
          B.sweep([0, 1, 2, 3].map((k) => loop((i + k / 3) / N)), round(0.0062, 8), { up: [0, 0, 1] }),
        )
    }
  })
  // Shoulder straps down the back of it.
  B.with(STRAP, () => {
    for (const s of [-1, 1])
      B.sweep([[s * 0.075, 1.1, -6.55], [s * 0.08, 1.02, -6.56], [s * 0.09, 0.9, -6.53], [s * 0.1, 0.75, -6.49]], [[-0.022, 0], [0.022, 0], [0.022, 0.003], [-0.022, 0.003]], { up: [0, 0, -1] })
  })
}

/**
 * What is behind you: the second man's office, from its front.
 *
 * He is there already, and so are his controls, but nothing stood round them:
 * past your own headrest you looked straight through at the sea. This is what
 * hides it - the back of his instrument panel, which stands right behind the
 * bulkhead with a padded roll along the top, the tub he sits in, and the seat
 * behind his shoulders. All of it is seen past a headrest or upside down in a
 * break, so all of it is plain.
 */
function backOffice(B) {
  const W = 0.412
  // The hump: level over the middle, then off the shoulders to the sill. Lower
  // than a pilot's coaming, because a RIO looks out sideways.
  const top = (x) => lerp(1.14, 0.93, smooth(Math.min(Math.max((Math.abs(x) - 0.325) / (W - 0.325), 0), 1)))
  const across = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(lerp(-W, W, i / n)))
  B.with(S.black, () =>
    B.skin(20, 4, (u, v) => {
      const x = lerp(-W, W, u)
      // Up the back of it, over, and down to the instruments on his side.
      const [k, z] = [[0, -5.965], [0.86, -5.94], [1, -5.895], [0.98, -5.8], [0.2, -5.74]][Math.round(v * 4)]
      return [x, lerp(0.8, top(x), k), z]
    }, { flip: true }),
  )
  B.with({ c: [0.018, 0.018, 0.019], rough: 0.66, metal: 0, kind: KIND.LEATHER }, () =>
    B.sweep(across(20, (x) => [x, top(x) + 0.004, -5.795]), round(0.0125, 7), { up: [0, 0, 1] }),
  )
  // The boxes on the back of the panel and the looms that go down from them.
  B.with(S.frame, () => {
    for (const [x, y, w, h] of [[-0.1, 1.0, 0.17, 0.12], [0.1, 1.01, 0.18, 0.1], [-0.27, 0.985, 0.1, 0.09], [0.27, 0.98, 0.1, 0.1]])
      B.move(x, y, -5.965, () => B.box(w, h, 0.05, 0.005))
  })
  B.with(S.rubber, () => {
    for (const x of [-0.2, -0.045, 0.21, 0.225]) B.rod([x, 0.89, -5.975], [x * 0.96, 0.99, -5.972], 0.007, 0.007, 6)
  })
  // The rail he pulls himself round by when he checks six.
  B.with(S.darkMetal, () =>
    B.sweep([[-0.13, 1.13, -5.85], [-0.13, 1.162, -5.85], [-0.115, 1.173, -5.85], [0.115, 1.173, -5.85], [0.13, 1.162, -5.85], [0.13, 1.13, -5.85]], round(0.0075, 8), { up: [0, 0, 1] }),
  )
  // The bottom rail of the canopy, standing on the sill either side of him.
  B.with(S.frame, () => {
    for (const s of [-1, 1]) {
      const rail = Array.from({ length: 13 }, (_, i) => {
        const z = lerp(-5.94, -4.28, i / 12)
        return [s * (z > -5.6 ? canopyAt(z).half : 0.43), SILL.y + 0.006, z]
      })
      B.sweep(rail, [[-0.016, 0], [0.016, 0], [0.012, 0.055], [-0.012, 0.055]], { wear: (e) => (e === 2 ? 0.6 : 0) })
    }
  })
  // The tub, and the deck behind his seat.
  const zs = [-5.96, -4.32]
  const wall = (z) => (z > -5.6 ? canopyAt(z).half : SILL.halfW) - 0.004
  B.with(S.grey, () => {
    for (const s of [-1, 1]) {
      B.skin(2, 6, (u, v) => {
        const z = lerp(...zs, v)
        return [s * (wall(z) - (u > 0.4 ? 0.02 : 0)), [0.84, 0.72, 0.42][Math.round(u * 2)], z]
      }, { flip: s < 0 })
      // The top of his side console, with the shadow line where the sill hangs over.
      B.move(s * 0.31, 0.655, -5.36, () => B.box(0.17, 0.03, 0.86, 0.004))
    }
    B.poly([[-W, 0.42, zs[0]], [W, 0.42, zs[0]], [0.33, 0.42, zs[1]], [-0.33, 0.42, zs[1]]], [0, 1, 0])
    B.poly([[-0.36, 0.42, -4.74], [0.36, 0.42, -4.74], [0.36, 0.86, -4.66], [-0.36, 0.86, -4.66]], [0, 0, 1])
    B.poly([[-0.37, 0.86, -4.86], [0.37, 0.86, -4.86], [0.33, 0.9, zs[1]], [-0.33, 0.9, zs[1]]], [0, 1, 0])
  })
  // His seat: the back of it either side of him and the headbox over the helmet.
  B.with(S.black, () => {
    B.move(0, 0.86, -5.03, () => B.turn('x', 9, () => B.box(0.42, 0.74, 0.09, 0.01)))
    B.move(0, 1.29, -4.97, () => B.box(0.23, 0.25, 0.13, 0.012))
    for (const s of [-1, 1]) B.move(s * 0.185, 0.95, -4.94, () => B.turn('x', 9, () => B.box(0.032, 0.92, 0.05, 0.005)))
  })
  for (const s of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const at = (t) => [s * 0.05 + Math.cos(t * Math.PI) * 0.03, 1.412 + Math.sin(t * Math.PI) * 0.055, -4.99]
      B.with(i % 2 ? S.black : S.yellow, () => B.sweep([at(i / 5), at((i + 0.5) / 5), at((i + 1) / 5)], round(0.0062, 5), { up: [0, 0, 1] }))
    }
}

/** A sleeve of cloth along a bone, or part of one: `r(t, a)` is its radius. */
function sleeve(B, bone, r, n = 14, m = 18, up = [0, 1, 0], [from, to] = [0, 1]) {
  const P = bone.map((p) => new THREE.Vector3(...p))
  const curve = new THREE.CatmullRomCurve3(P)
  const U = new THREE.Vector3(...up)
  B.skin(m, Math.ceil(n * 0.72) * (bone.length - 1), (u, along) => {
    const v = lerp(from, to, along)
    const p = curve.getPoint(v)
    const t = curve.getTangent(v)
    const s = new THREE.Vector3().crossVectors(t, U).normalize()
    const w = new THREE.Vector3().crossVectors(s, t).normalize()
    const a = u * Math.PI * 2
    const k = r(v, a)
    p.addScaledVector(s, Math.cos(a) * k).addScaledVector(w, Math.sin(a) * k)
    return [p.x, p.y, p.z]
  })
}

/** Webbing: a flat strap laid along a curve through a few points. */
function strap(B, pts, half, ups, n = 12) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
  B.sweep(curve.getPoints(n).map((p) => p.toArray()), [[-half, 0], [half, 0], [half, 0.003], [-half, 0.003]], { ups })
}

/** Knees: the pilot's own, in green Nomex and a g-suit. */
export function buildLegs(B) {
  const fold = (v, a, s) =>
    Math.sin(v * 34 + Math.sin(a * 2 + s) * 2.2 + s) * 0.0022 * (0.4 + Math.sin(a + 0.6) * 0.6) +
    Math.sin(v * 13 + a * 3 + s * 2) * 0.003
  // Hip to ankle in one piece, and the g-suit a second skin over the same shape.
  // They were three tubes pushed into one another, and wherever the folds of two
  // of them disagreed an edge stood out of the knee as a spike.
  const girth = [0.088, 0.083, 0.072, 0.066, 0.056, 0.036]
  const leg = (v, a, s) => {
    const k = Math.min(v * 5, 4.999)
    const i = Math.floor(k)
    return lerp(girth[i], girth[i + 1], smooth(k - i)) * (1 + 0.05 * Math.cos(a * 2)) + fold(v * 2, a, s)
  }
  for (const s of [-1, 1]) {
    const bone = [[s * 0.095, 0.5, -6.62], [s * 0.125, 0.555, -6.88], [s * 0.156, 0.566, -7.12], [s * 0.161, 0.49, -7.255], [s * 0.156, 0.34, -7.395], [s * 0.145, 0.2, -7.56]]
    B.with(CLOTH, () => sleeve(B, bone, (v, a) => leg(v, a, s), 8, 20, [0, 1, 0.3]))
    // Zipped over the thigh, darker, and turned under at both ends.
    B.with(CLOTH_DARK, () =>
      sleeve(B, bone, (v, a) => leg(v, a, s) + 0.0045 * Math.min(smooth(Math.min((v - 0.07) / 0.03, 1)), smooth(Math.min((0.37 - v) / 0.03, 1))) - 0.0015, 4, 20, [0, 1, 0.3], [0.07, 0.37]),
    )
    // Boots on the pedals.
    B.with({ c: [0.014, 0.013, 0.012], rough: 0.55, metal: 0, kind: KIND.LEATHER }, () =>
      sleeve(B, [[s * 0.145, 0.24, -7.53], [s * 0.142, 0.19, -7.6], [s * 0.135, 0.2, -7.75], [s * 0.132, 0.22, -7.82]], (v, a) => lerp(0.05, 0.036, v) * (1 - 0.12 * Math.sin(a)), 6, 14, [0, 1, 0.1]),
    )
  }
  // Lap belt and the front of the torso harness.
  B.with(CLOTH, () =>
    sleeve(B, [[0, 0.46, -6.62], [0, 0.6, -6.63], [0, 0.78, -6.6], [0, 0.93, -6.56]], (v, a) => {
      const c = Math.abs(Math.cos(a))
      return lerp(0.15, 0.17, v) * lerp(0.74, 1.05, c) * (v > 0.94 ? 0.7 : 1) + fold(v, a, 9)
    }, 7, 24, [0, 0, 1]),
  )
  B.with(STRAP, () => {
    for (const s of [-1, 1]) {
      strap(B, [[s * 0.2, 0.47, -6.63], [s * 0.165, 0.56, -6.7], [s * 0.09, 0.606, -6.76], [s * 0.02, 0.61, -6.776]], 0.022, (_t, p) => [p.x * 1.4, 0.62, -0.8])
      strap(B, [[s * 0.075, 0.96, -6.68], [s * 0.08, 0.86, -6.752], [s * 0.066, 0.74, -6.782], [s * 0.026, 0.632, -6.782]], 0.021, (_t, p) => [p.x, 0.25, -1])
    }
  })
  B.with(S.metal, () => {
    B.move(0, 0.615, -6.784, () => B.box(0.05, 0.042, 0.012, 0.004))
    for (const s of [-1, 1]) B.move(s * 0.08, 0.86, -6.757, () => B.turn('x', 18, () => B.box(0.05, 0.03, 0.007, 0.003)))
  })
}

function pedals(B) {
  // The stick's boot, laced to the floor.
  B.with(S.rubber, () =>
    B.move(0, 0.09, -7.33, () => B.turn('x', -90, () => B.lathe([[0.082, 0], [0.078, 0.012], [0.056, 0.05], [0.05, 0.062], [0.034, 0.1], [0.03, 0.112], [0.0145, 0.152]], 18))),
  )
  // Bare castings as wide as a boot, ribbed across, with two holes let
  // through the web.
  for (const s of [-1, 1])
    B.move(s * 0.142, 0.27, -7.86, () =>
      B.turn('x', -22, () => {
        B.with({ ...S.metal, c: [0.3, 0.305, 0.31], rough: 0.5 }, () => {
          B.box(0.118, 0.15, 0.008, 0.003)
          for (let i = 0; i < 9; i++) if (i < 3 || i > 5) B.move(0, -0.064 + i * 0.016, 0.0055, () => B.box(0.108, 0.005, 0.004, 0.001))
          B.move(0, 0.079, 0.008, () => B.box(0.118, 0.012, 0.02, 0.003))
        })
        B.with(S.rubber, () => {
          for (const k of [-1, 1]) B.move(k * 0.027, 0, 0.0045, () => B.slab(0.036, 0.03, 0.0006, 0.0002))
        })
        B.with(S.darkMetal, () => B.rod([0, 0.05, -0.006], [0, 0.22, -0.05], 0.009, 0.009, 8))
      }),
    )
}

/* ------------------------------------------------------------------ *
 *  Controls that move. Each is built about its own pivot.               *
 * ------------------------------------------------------------------ */

const GRIP = { c: [0.016, 0.0165, 0.018], rough: 0.52, metal: 0, kind: KIND.PLASTIC }

/**
 * The landing gear handle: a lever as long as a hand with a white knob you can
 * find without looking. Built about its pivot, behind the panel, so it swings
 * in its slot.
 */
export function buildGearHandle(B) {
  B.with(S.metal, () => {
    B.rod([0, 0, 0], [0, 0, 0.062], 0.0075, 0.0072, 10)
    B.lathe([[0.0088, 0.058], [0.0088, 0.072], [0.0072, 0.076], [0.0072, 0.108], [0, 0.108]], 12)
  })
  B.with({ c: [0.66, 0.65, 0.61], rough: 0.4, metal: 0, kind: KIND.PLASTIC }, () =>
    B.move(0, 0, 0.1, () => B.lathe([[0.007, 0], [0.0135, 0.004], [0.0165, 0.013], [0.0168, 0.028], [0.015, 0.038], [0.0095, 0.0445], [0.0034, 0.0455]], 16)),
  )
  B.with(S.rubber, () => B.move(0, 0, 0.1452, () => B.disc(0.0036, 0, null, 8)))
}

/** The hook handle: a flat bar with a drooping grip on the end, like the point of a hook. */
export function buildHookHandle(B) {
  const HOOK = { c: [0.3, 0.31, 0.32], rough: 0.46, metal: 0, kind: KIND.PAINT }
  B.with(HOOK, () => {
    B.move(0, 0, 0.055, () => B.box(0.0125, 0.017, 0.11, 0.002))
    const sec = Array.from({ length: 12 }, (_, i) => {
      const t = (i / 12) * Math.PI * 2
      return [Math.cos(t) * 0.0115, Math.sin(t) * 0.0095]
    })
    B.sweep([[0, 0.017, 0.106], [0, 0.012, 0.114], [0, -0.004, 0.119], [0, -0.024, 0.118], [0, -0.034, 0.112]], sec, {
      up: [0, 0, 1], scale: (t) => 0.62 + 0.42 * Math.sin(Math.min(t * 1.15 + 0.12, 1) * Math.PI),
    })
  })
}

/** The control stick, built up from its pivot on the floor. */
export function buildStick(B) {
  B.with(S.darkMetal, () => B.sweep([[0, 0, 0], [0, 0.12, -0.004], [0, 0.22, -0.012], [0, 0.3, -0.006]], round(0.0125, 12), { up: [0, 0, 1] }))
  B.with(S.rubber, () => B.rod([0, 0.27, -0.0085], [0, 0.3, -0.006], 0.017, 0.019, 14))
  // The grip: narrow at the heel, swelling into the palm, head tipped forward.
  B.with(GRIP, () => {
    const spine = [[0, 0.295, -0.006], [0, 0.315, -0.003], [0, 0.34, 0.001], [0, 0.365, 0], [0, 0.39, -0.006], [0, 0.41, -0.014], [0, 0.425, -0.02]]
    const w = [0.019, 0.0165, 0.0175, 0.0185, 0.021, 0.0245, 0.022]
    const sec = Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2
      return [Math.cos(a), Math.sin(a) * 1.18]
    })
    B.sweep(spine, sec, {
      up: [0, 0, 1],
      scale: (t) => {
        const f = t * (w.length - 1)
        const i = Math.min(Math.floor(f), w.length - 2)
        return lerp(w[i], w[i + 1], f - i)
      },
    })
    // Hand rest.
    B.move(0.004, 0.306, 0.0, () => B.turn('x', -90, () => B.lathe([[0.012, -0.004], [0.031, -0.003], [0.033, 0], [0.031, 0.003], [0.015, 0.006], [0, 0.006]], 20)))
    B.move(0, 0.405, -0.043, () => B.turn('x', 22, () => B.box(0.013, 0.034, 0.01, 0.003)))
  })
  // Weapon selector: a drum on the left of the head with a red button in its rim.
  B.with(GRIP, () => {
    B.rod([-0.008, 0.417, -0.014], [-0.036, 0.417, -0.014], 0.0172, 0.0172, 18)
    B.rod([-0.036, 0.417, -0.014], [-0.0375, 0.417, -0.014], 0.0172, 0.0155, 18)
  })
  B.with(S.red, () => B.move(-0.026, 0.417, 0.0025, () => B.lathe([[0.0056, 0], [0.0056, 0.003], [0.0042, 0.0062], [0, 0.0075]], 12)))
  // Trim hat: a ribbed rubber cone, with a pip you can feel for.
  B.move(0.004, 0.431, -0.013, () =>
    B.turn('x', -62, () => {
      B.with(S.rubber, () => B.lathe([[0.0125, -0.003], [0.0125, 0.002], [0.0112, 0.0035], [0.0108, 0.006], [0.0092, 0.0066], [0.0088, 0.009], [0.0068, 0.0096], [0.0062, 0.0118], [0, 0.0125]], 14))
      B.with({ c: [0.35, 0.42, 0.03], rough: 0.5 }, () => B.disc(0.0024, 0.0128, null, 8))
    }),
  )
  // Bomb button, out on the right.
  B.with(S.red, () => B.move(0.0215, 0.425, -0.006, () => B.turn('x', -40, () => B.lathe([[0.0062, 0], [0.0062, 0.007], [0.005, 0.0088], [0, 0.009]], 12))))
  // The plate under the thumb: the direct lift wheel turns in the top of it,
  // and the white button below is what engages it.
  B.move(-0.0105, 0.366, 0.0195, () =>
    B.turn('y', -14, () => {
      B.with(S.black, () => B.box(0.022, 0.04, 0.007, 0.0015))
      B.with({ c: [0.6, 0.6, 0.57], rough: 0.45, metal: 0, kind: KIND.PLASTIC }, () =>
        B.move(0, -0.006, 0.003, () => B.lathe([[0.0044, 0], [0.0044, 0.0065], [0.0036, 0.0075], [0, 0.0075]], 12)),
      )
      B.with(S.darkMetal, () => {
        for (const x of [-0.0085, 0.0085]) for (const y of [-0.0165, 0.0]) B.move(x, y, 0.0034, () => rivet(B, 0.0014))
      })
    }),
  )
  // Nosewheel steering and autopilot reference, low on the front, and the
  // paddle that throws everything automatic off.
  B.with(S.red, () => B.rod([-0.004, 0.335, 0.017], [-0.006, 0.335, 0.026], 0.0042, 0.004, 10))
  B.with(S.darkMetal, () => B.move(0, 0.328, -0.028, () => B.turn('x', 14, () => B.box(0.011, 0.034, 0.004, 0.0012))))
}
