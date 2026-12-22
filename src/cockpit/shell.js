import * as THREE from 'three'

import { KIND } from './PitGeometry.js'
import { S } from './Panel.js'
import { CREST, HUD_GLASS, INDEXER, LIP_Z, SILL, VIEW_EYE_M, lipY, onHudGlass } from './pitLayout.js'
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

/** The windscreen bow leans forward at its feet. */
export function bowPoint(a, grow = 0, dz = 0) {
  const p = archPoint(-7.4, a, grow)
  const up = (p[1] - SILL.y) / 0.555
  return [p[0], p[1], -7.5 + 0.115 * up + dz]
}

/** Where the two windscreen posts run, top to bottom. `s` is -1 or 1. */
export function postPoint(s, t) {
  const bend = Math.sin(t * Math.PI) * 0.012
  return [s * (lerp(0.176, 0.285, t) + bend), lerp(1.402, 0.9, t) + bend, lerp(-7.428, -8.12, t)]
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
  hudMount(kit)
  indexer(kit)
  compass(kit)
  mirrorsAndHandles(B)
  seat(B)
  pedals(B)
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
  B.with(S.black, () => B.move(0, 0.45, -8.04, () => B.box(1.0, 0.8, 0.03, 0.004)))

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
    // Side cheek joining console to instrument panel.
    B.with(S.black, () => B.move(s * 0.46, 0.72, -7.64, () => B.box(0.09, 0.3, 0.12, 0.004)))
  }
  // Yellow and black: the canopy jettison handle, up by the right-hand bow.
  B.move(0.418, 0.79, -7.36, () => {
    B.with(S.black, () => B.box(0.02, 0.05, 0.09, 0.003))
    for (let i = 0; i < 6; i++)
      B.with(i % 2 ? S.black : S.yellow, () => B.rod([-0.024, 0.0, -0.04 + i * 0.0135], [-0.024, 0.0, -0.0265 + i * 0.0135], 0.0065, 0.0065, 8, i === 0 || i === 5))
  })
}

const round = (r, n = 8) =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r])

/** A dome-headed rivet standing on local +Z. */
function rivet(B, r = 0.003) {
  B.lathe([[r, 0], [r * 0.8, r * 0.45], [0, r * 0.62]], 6)
}

/* ------------------------------------------------------------------ */

function glareshield(B) {
  const X = 0.412
  // Cross-section from under the lip, round it, forward over the top.
  const prof = (x) => {
    const y = lipY(x)
    const drop = lipY(0) - y
    const crest = CREST.y - drop * 0.75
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
      const z = lerp(-7.64, -8.3, v)
      return [lerp(-1, 1, u) * (sillX(z) + 0.012), SILL.y - 0.012, z]
    }),
  )
  B.with(S.black, () => B.move(0, 0.8, -8.29, () => B.box(0.62, 0.1, 0.02, 0.002)))
  // The lip is padded and sewn: a leather roll over the metal, stitched along
  // its top edge and piped where it meets the panel.
  const edge = (dy, dz, r, st, n = 40) => {
    const pts = []
    for (let i = 0; i <= n; i++) {
      const x = lerp(-X - 0.002, X + 0.002, i / n)
      pts.push([x, lipY(x) + dy, LIP_Z + dz])
    }
    B.with(st, () => B.sweep(pts, round(r, 8), { up: [0, 0, 1] }))
  }
  edge(-0.0125, -0.0055, 0.0112, { c: [0.018, 0.018, 0.019], rough: 0.66, metal: 0, kind: KIND.LEATHER })
  edge(-0.0245, -0.013, 0.0035, S.rubber)
  B.with(S.thread, () => {
    for (let i = 0; i < 118; i++) {
      const x = lerp(-X + 0.004, X - 0.004, (i + 0.5) / 118)
      const y = lipY(x)
      const slope = Math.atan2(lipY(x + 0.004) - lipY(x - 0.004), 0.008)
      B.move(x, y - 0.0006, LIP_Z - 0.0165, () =>
        B.turn('z', (slope * 180) / Math.PI, () => B.turn('x', -80, () => B.poly([[-0.0022, -0.0007, 0.0004], [0.0022, -0.0007, 0.0004], [0.0022, 0.0007, 0.0004], [-0.0022, 0.0007, 0.0004]], [0, 0, 1]))),
      )
    }
  })
  // Seam and vents: the shield is three pieces, and the windscreen is demisted
  // through the slot along its front.
  B.with(S.rubber, () => {
    for (const s of [-1, 1]) {
      const pts = [0.08, 0.35, 0.7, 1].map((t) => {
        const x = s * lerp(0.2, 0.165, t)
        const c = CREST.y - (lipY(0) - lipY(x)) * 0.75
        return [x, lerp(lipY(x), c, t) + 0.0004, lerp(LIP_Z - 0.02, CREST.z, t)]
      })
      B.sweep(pts, [[-0.0016, -0.001], [0.0016, -0.001], [0.0016, 0.0012], [-0.0016, 0.0012]], {})
    }
    for (let i = -7; i <= 7; i++) {
      if (Math.abs(i) < 2) continue
      const x = i * 0.036
      const c = CREST.y - (lipY(0) - lipY(x / 0.84)) * 0.75
      B.move(x, lerp(c, lipY(x), 0.08) + 0.0002, CREST.z + 0.045, () => B.turn('x', 8, () => B.box(0.026, 0.0015, 0.006, 0.0005)))
    }
  })
  for (const s of [-1, 1])
    for (const [x, t] of [[0.225, 0.14], [0.315, 0.16], [0.385, 0.18], [0.2, 0.75], [0.27, 0.78]]) {
      const c = CREST.y - (lipY(0) - lipY(x)) * 0.75
      B.move(s * x * lerp(1, 0.84, t), lerp(lipY(x), c, t) + 0.001, lerp(LIP_Z - 0.02, CREST.z, t), () =>
        B.turn('x', -82, () => B.with(S.darkMetal, () => B.lathe([[0.0036, -0.001], [0.0036, 0.0007], [0.0024, 0.0014], [0, 0.0014]], 8))),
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
    // The two windscreen posts. Slim, because they are edge-on to the pilot:
    // that is the whole trick of a windscreen you can see a carrier through.
    const post = Array.from({ length: 15 }, (_, i) => postPoint(s, i / 14))
    B.with(S.frame, () =>
      B.sweep(post, [[-0.0115, -0.02], [0.0115, -0.02], [0.0115, 0.012], [0.007, 0.019], [-0.007, 0.019], [-0.0115, 0.012]], {
        ups: toEye, wear: (e) => (e === 2 || e === 4 ? 0.7 : 0),
      }),
    )
    // The sealant either side of it, where the glass is bedded.
    for (const k of [-1, 1])
      B.with(S.rubber, () =>
        B.sweep(post, [[k * 0.0135 - 0.003, -0.02], [k * 0.0135 + 0.003, -0.02], [k * 0.0135 + 0.002, -0.006], [k * 0.0135 - 0.002, -0.006]], { ups: toEye }),
      )
    for (let i = 1; i < 16; i++) {
      const p = postPoint(s, i / 16)
      const d = new THREE.Vector3(E.x - p[0], E.y - p[1], E.z - p[2]).normalize()
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(...p).addScaledVector(d, 0.0188),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d),
        new THREE.Vector3(1, 1, 1),
      )
      B.at(m, () => B.with(S.darkMetal, () => rivet(B, 0.0031)))
    }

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
  { at: [-0.303, 1.243, -7.36], w: 0.1, h: 0.044, yaw: -30, pitch: 4, roll: 17, arm: [-0.004, 0.012, -0.012] },
  { at: [0, 1.403, -7.338], w: 0.15, h: 0.046, yaw: 0, pitch: 16, roll: 0, arm: [0, 0.02, -0.012] },
  { at: [0.303, 1.243, -7.36], w: 0.1, h: 0.044, yaw: 30, pitch: 4, roll: -17, arm: [0.004, 0.012, -0.012] },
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

/** The combiner's outline from the eye: [u, v] tangents, counter-clockwise. */
export function glassOutline(grow = 0, steps = 6) {
  const g = HUD_GLASS
  const r = g.halfV * g.corner
  const out = []
  const hu = g.halfU
  const hv = g.halfV
  for (const [sx, sy, a0] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]])
    for (let i = 0; i <= steps; i++) {
      const a = ((a0 + (i / steps) * 90) * Math.PI) / 180
      out.push([sx * (hu - r) + Math.cos(a) * (r + grow), g.centreV + sy * (hv - r) + Math.sin(a) * (r + grow)])
    }
  return out
}

/** The housing under the combiner, whose aft face carries the ACM panel. */
export const HOUSING = { w: 0.212, aft: -7.603, fwd: -7.735, yLow: 1.028, yHigh: 1.0735 }

export function acmMatrix() {
  const m = new THREE.Matrix4().makeRotationX((-11 * Math.PI) / 180)
  m.setPosition(0, (HOUSING.yLow + HOUSING.yHigh) / 2 - 0.0008, HOUSING.aft + 0.0008)
  return m
}

function hudMount({ B }) {
  const H = HOUSING
  const w = H.w / 2
  // A wedge: high at the back where the switches are, falling away forward so
  // that none of it stands between the pilot and the ramp.
  const lean = 0.0045
  const a = [[-w, H.yLow, H.aft + lean], [w, H.yLow, H.aft + lean], [w - 0.004, H.yHigh, H.aft - lean], [-w + 0.004, H.yHigh, H.aft - lean]]
  const f = [[-w, H.yLow, H.fwd], [w, H.yLow, H.fwd], [w - 0.012, 1.05, H.fwd], [-w + 0.012, 1.05, H.fwd]]
  B.with(S.crackle, () => {
    B.poly(a, [0, 0, 1])
    B.poly([a[3], a[2], f[2], f[3]], [0, 1, 0])
    B.poly([a[0], a[3], f[3], f[0]], [-1, 0, 0])
    B.poly([a[1], a[2], f[2], f[1]], [1, 0, 0])
    B.poly(f, [0, 0, -1])
  })
  // The projector's lens, sunk in the top.
  B.move(0, 1.0572, -7.657, () =>
    B.turn('x', -90 + 10.6, () => {
      B.with(S.bezel, () => B.ring(0.04, 0.035, 0.0042, 0.001, 26))
      B.with({ c: [0.012, 0.02, 0.016], rough: 0.06, metal: 0, kind: KIND.FACE }, () => B.disc(0.0355, 0.002, null, 26))
    }),
  )
  // The frame round the glass: a hand's breadth across and three millimetres of
  // metal, because the pilot is looking past it at the ship.
  const loop = glassOutline(0.0025).map(([u, v]) => onHudGlass(u, v))
  const n = new THREE.Vector3(0, Math.sin((HUD_GLASS.leanDeg * Math.PI) / 180), Math.cos((HUD_GLASS.leanDeg * Math.PI) / 180))
  B.with(S.bezel, () =>
    B.sweep(loop, [[0, -0.0035], [0.0022, -0.0035], [0.0022, 0.0035], [0, 0.0035]], {
      up: [n.x, -n.y, n.z], closed: true, wear: (e) => (e === 2 ? 0.55 : 0),
    }),
  )
  // Its two legs down to the housing.
  for (const s of [-1, 1]) {
    const g = HUD_GLASS
    const top = onHudGlass(s * (g.halfU + 0.0075), g.centreV + g.halfV * 0.1)
    const low = onHudGlass(s * (g.halfU + 0.0075), g.centreV - g.halfV * 0.9)
    const foot = [s * 0.1035, 1.05, -7.69]
    B.with(S.bezel, () =>
      B.sweep([top, low, foot], [[-0.0016, -0.008], [0.0016, -0.008], [0.0016, 0.008], [-0.0016, 0.008]], {
        ups: () => [0, 0.35, 1], wear: (e) => (e === 1 || e === 3 ? 0 : 0.5),
      }),
    )
    for (const t of [0.15, 0.55, 0.9]) {
      const p = top.map((v, i) => lerp(v, low[i], t))
      B.move(p[0] + s * 0.0014, p[1], p[2], () => B.turn('y', s * 90, () => B.with(S.darkMetal, () => rivet(B, 0.0026))))
    }
  }
}

/** The approach indexer. HUD.js draws the same three shapes over it. */
function indexer({ B, L }) {
  const t = 0.6
  const k = INDEXER.unit * t
  const c = new THREE.Vector3(E.x + INDEXER.u * t, E.y + INDEXER.v * t, E.z - t)
  // Square to the pilot's eye, or its lamps would not sit under the symbology.
  const face = new THREE.Matrix4().compose(c, new THREE.Quaternion(), new THREE.Vector3(k, k, k))
  B.at(face, () => {
    B.with(S.black, () => B.move(0, 0, -17, () => B.box(34, 82, 32, 3)))
    B.with(S.bezel, () =>
      B.sweep([[-13, -37, -0.6], [13, -37, -0.6], [13, 37, -0.6], [-13, 37, -0.6]], [[0, 0], [3.4, 0], [3.4, 7], [0, 7]], {
        up: [0, 0, 1], closed: true, wear: (e) => (e === 2 ? 0.5 : 0),
      }),
    )
    B.with(S.rubber, () => B.card(0, 0, -0.7, 27, 75, null))
  })
  // Green, amber, red, as HUD.js and the trainer have them.
  const lamp = (id, c2, fn) =>
    L.at(face, () => L.live(LIVE.LAMP, id, 110, [0, 0, 0], false, () => L.with({ c: c2, rough: 0.3, metal: 0, kind: KIND.FACE }, fn)))
  const chev = (y, d) => () => {
    for (const s of [-1, 1])
      L.poly([[0, y - d * 5, 0], [s * 9, y + d * 5, 0], [s * 9, y + d * 8.4, 0], [0, y - d * 1.4, 0]], [0, 0, 1])
  }
  lamp(ID.L_SLOW, [0.005, 0.048, 0.011], chev(25, 1))
  lamp(ID.L_ON, [0.062, 0.027, 0.003], () => {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      const b = ((i + 1) / 20) * Math.PI * 2
      L.poly([[Math.cos(a) * 7.6, Math.sin(a) * 7.6, 0], [Math.cos(a) * 10.6, Math.sin(a) * 10.6, 0], [Math.cos(b) * 10.6, Math.sin(b) * 10.6, 0], [Math.cos(b) * 7.6, Math.sin(b) * 7.6, 0]], [0, 0, 1])
    }
  })
  lamp(ID.L_FAST, [0.062, 0.005, 0.0035], chev(-25, -1))
  // Bracketed off the windscreen post.
  const at = postPoint(-1, 0.46)
  B.with(S.darkMetal, () => B.rod([c.x - 0.008, c.y, c.z - 0.012], [at[0], at[1] - 0.004, at[2] + 0.008], 0.0045, 0.0045, 8))
}

/** The whiskey compass, up in the corner where the post meets the bow. */
export const COMPASS = { at: [0.214, 1.345, -7.43], r: 0.019 }

function compass({ B, L, A }) {
  const C = COMPASS
  const c = new THREE.Vector3(...C.at)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(E.x - c.x, E.y - c.y, E.z - c.z).normalize())
  const m = new THREE.Matrix4().compose(c, q, new THREE.Vector3(0.001, 0.001, 0.001))
  // A strip of the whole horizon with a bit over at each end, so that the
  // window never runs off it.
  const strip = A.piece(260, 11, (p) => {
    p.fill('#0a0b0b')
    for (let d = -60; d <= 420; d += 10) {
      const x = ((d - 180) / 480) * 260
      p.line(x, -5.5, x, d % 30 ? -2.8 : -1.2, '#dfe2dc', 0.6)
      const h = (d + 360) % 360
      if (d % 30 === 0) p.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[h] ?? h / 10, x, 2.2, 4.8, '#dfe2dc', 'center', 700)
    }
  }, 1)
  B.at(m, () => {
    B.with(S.black, () => {
      B.move(0, 0, -13.5, () => B.box(44, 40, 24, 5))
      B.lathe([[21, 0], [21, 4], [18.4, 6], [17, 6], [16, 1]], 24, (k) => (k === 2 ? 0.8 : 0))
      B.move(0, -23, -2, () => B.box(26, 7, 12, 1.5))
    })
    B.with(S.darkMetal, () => B.rod([0, 18, -12], [6, 34, -16], 4, 4, 8))
  })
  const [u0, v0, u1, v1] = strip.rect
  const per = ((u1 - u0) * 360) / 480
  const zero = u0 + ((u1 - u0) * 60) / 480
  const half = ((u1 - u0) * 28) / 260 / 2
  L.at(m, () =>
    L.live(LIVE.SCROLLX, ID.COMPASS, per, [0, 0, 0], false, () =>
      L.with(S.face, () => L.card(0, 0, 1.4, 27, 11.5, [zero - half, v0, zero + half, v1])),
    ),
  )
  B.at(m, () => {
    B.with(S.needle, () => B.card(0, 0, 2.4, 0.7, 12, null))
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

/** A sleeve of cloth along a bone: `r(t, a)` is its radius. */
function sleeve(B, bone, r, n = 14, m = 18, up = [0, 1, 0]) {
  const P = bone.map((p) => new THREE.Vector3(...p))
  const curve = new THREE.CatmullRomCurve3(P)
  const U = new THREE.Vector3(...up)
  B.skin(m, Math.ceil(n * 0.72) * (bone.length - 1), (u, v) => {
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
  for (const s of [-1, 1]) {
    const hip = [s * 0.095, 0.5, -6.62]
    const mid = [s * 0.125, 0.555, -6.88]
    const knee = [s * 0.158, 0.57, -7.14]
    B.with(CLOTH, () =>
      sleeve(B, [hip, mid, knee, [s * 0.162, 0.5, -7.235]], (v, a) => lerp(0.088, 0.064, smooth(Math.min(v * 1.25, 1))) * (1 + 0.05 * Math.cos(a * 2)) + fold(v, a, s) * 1.1, 11, 20, [0, 1, 0.3]),
    )
    B.with(CLOTH, () =>
      sleeve(B, [[s * 0.162, 0.53, -7.2], [s * 0.158, 0.38, -7.34], [s * 0.145, 0.2, -7.56]], (v, a) => lerp(0.06, 0.046, v) + fold(v, a, s + 2), 9, 16, [0, 0.4, 1]),
    )
    // The g-suit: zipped over the thigh, darker, with its lacing.
    B.with(CLOTH_DARK, () =>
      sleeve(B, [[s * 0.106, 0.522, -6.7], [s * 0.13, 0.557, -6.9], [s * 0.15, 0.569, -7.06]], (v, a) => lerp(0.091, 0.075, v) + fold(v, a, s + 5) * 0.6 + 0.0015, 8, 20, [0, 1, 0.3]),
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
  for (const s of [-1, 1]) {
    B.with(S.darkMetal, () => {
      B.move(s * 0.13, 0.23, -7.87, () => B.turn('x', -24, () => B.box(0.11, 0.1, 0.012, 0.003)))
      for (let i = 0; i < 4; i++) B.move(s * 0.13, 0.2 + i * 0.022, -7.862 - i * 0.009, () => B.box(0.1, 0.005, 0.01, 0.001))
      B.rod([s * 0.13, 0.12, -7.9], [s * 0.13, 0.42, -7.98], 0.009, 0.009, 8)
    })
  }
  // The bellows the stick comes out of.
  B.move(0, 0.1, -6.98, () =>
    B.turn('x', -90, () =>
      B.with(S.rubber, () => B.lathe([[0.085, 0], [0.085, 0.02], [0.07, 0.035], [0.074, 0.05], [0.058, 0.065], [0.062, 0.08], [0.045, 0.095], [0.048, 0.108], [0.03, 0.12], [0, 0.12]], 20)),
    ),
  )
}

/* ------------------------------------------------------------------ *
 *  Controls that move. Each is built about its own pivot.               *
 * ------------------------------------------------------------------ */

const GRIP = { c: [0.016, 0.0165, 0.018], rough: 0.52, metal: 0, kind: KIND.PLASTIC }

/** One throttle: `s` is -1 for the left engine, 1 for the right. */
export function buildThrottle(B, s) {
  B.with(S.metal, () => B.sweep([[0, 0, 0], [0, 0.05, -0.002], [0, 0.092, -0.004]], [[-0.004, -0.012], [0.004, -0.012], [0.004, 0.012], [-0.004, 0.012]], { up: [0, 0, 1] }))
  // The grip is a fist-sized casting; the two halves nest against each other.
  B.with(GRIP, () => {
    const pts = [[0, 0.082, 0.004], [0, 0.1, 0], [0, 0.12, -0.006], [0, 0.142, -0.012], [0, 0.156, -0.018]]
    const sec = Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2
      const x = Math.cos(a)
      const y = Math.sin(a)
      return [Math.sign(x) * Math.pow(Math.abs(x), 0.6) * 0.0215, Math.sign(y) * Math.pow(Math.abs(y), 0.75) * 0.034]
    })
    B.sweep(pts, sec, { up: [0, 0, 1], scale: (t) => 0.8 + 0.22 * Math.sin(Math.min(t * 1.25, 1) * Math.PI * 0.62) })
    if (s > 0) {
      // Speedbrake, mic and exterior-lights switches live on the right one.
      B.move(-0.012, 0.139, -0.047, () => B.box(0.02, 0.026, 0.014, 0.003))
    } else {
      B.move(0.0, 0.16, 0.0, () => B.box(0.018, 0.012, 0.03, 0.004))
    }
  })
  B.with(S.darkMetal, () => {
    if (s < 0) {
      B.rod([-0.022, 0.128, 0.004], [-0.028, 0.128, 0.004], 0.006, 0.006, 10)
      B.rod([-0.022, 0.112, -0.012], [-0.027, 0.112, -0.012], 0.005, 0.005, 10)
      B.rod([-0.022, 0.136, -0.018], [-0.03, 0.138, -0.018], 0.004, 0.0052, 10)
    } else {
      B.rod([0, 0.158, 0.004], [0, 0.163, 0.006], 0.0075, 0.006, 10)
    }
  })
}

/** The wheel-shaped knob that is the shape it is so you can find it by feel. */
export function buildGearHandle(B) {
  B.with(S.metal, () => B.rod([0, 0, -0.01], [0, 0, 0.05], 0.0065, 0.0055, 10))
  B.move(0, 0, 0.056, () =>
    B.turn('y', 90, () => {
      B.with(S.rubber, () =>
        B.move(0, 0, -0.0095, () =>
          B.lathe([[0.012, 0], [0.0195, 0], [0.0235, 0.0035], [0.0245, 0.0095], [0.0235, 0.0155], [0.0195, 0.019], [0.012, 0.019]], 24),
        ),
      )
      // A clear hub with a red lamp in it: lit while the wheels are on their way.
      B.live(LIVE.LAMP, ID.L_GEAR, 9, [0, 0, 0], false, () =>
        B.with({ c: [0.42, 0.03, 0.02], rough: 0.2, metal: 0, kind: KIND.FACE }, () =>
          B.move(0, 0, -0.011, () => B.lathe([[0, 0], [0.0125, 0], [0.0125, 0.022], [0, 0.022]], 18)),
        ),
      )
    }),
  )
}

/** The hook handle: a stick with a hook-shaped grip, yellow and black. */
export function buildHookHandle(B) {
  B.with(S.metal, () => B.rod([0, 0, -0.01], [0, 0, 0.045], 0.0065, 0.0055, 10))
  const pts = Array.from({ length: 12 }, (_, i) => {
    const t = i / 11
    const a = lerp(-0.4, 3.6, t)
    return [Math.sin(a) * 0.016, -Math.cos(a) * 0.016 + 0.004, 0.052]
  })
  for (let i = 0; i < 11; i++)
    B.with((i >> 1) % 2 ? S.black : S.yellow, () => B.sweep([pts[i], pts[i + 1]], round(0.0068, 8), { up: [0, 0, 1] }))
  B.with(S.yellow, () => B.rod([0, 0.004, 0.03], [0, 0.004, 0.055], 0.0085, 0.0085, 10))
}

/** The flap lever, with the airfoil-shaped knob. */
export function buildFlapLever(B) {
  B.with(S.metal, () => B.rod([0, -0.02, 0], [0, 0.056, 0], 0.0048, 0.0045, 8))
  B.with(GRIP, () => {
    const sec = Array.from({ length: 14 }, (_, i) => {
      const t = (i / 14) * Math.PI * 2
      const x = Math.cos(t)
      return [Math.sin(t) * 0.0075 * (0.55 + 0.45 * x), x * 0.021]
    })
    B.sweep([[-0.017, 0.064, 0], [0.017, 0.064, 0]], sec.map(([a, b]) => [b, a]), { up: [0, 1, 0] })
  })
  B.with(S.print, () => B.with({ c: [0.7, 0.7, 0.66] }, () => B.move(0, 0.0718, -0.005, () => B.turn('x', -90, () => B.card(0, 0, 0, 0.022, 0.0025, null)))))
}

/** The emergency wing-sweep handle: a T-bar under a clear guard. */
export function buildSweepLever(B) {
  B.with(S.metal, () => B.rod([0, -0.02, 0], [0, 0.04, 0], 0.005, 0.0045, 8))
  B.with(S.red, () => B.rod([-0.016, 0.046, 0], [0.016, 0.046, 0], 0.0075, 0.0075, 12))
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
  // Trim hat, bomb button, nosewheel steering, weapon selector.
  B.with(S.darkMetal, () => {
    B.move(0.0, 0.4315, -0.012, () => B.turn('x', -72, () => B.lathe([[0.0062, 0], [0.0062, 0.004], [0.0085, 0.006], [0.0085, 0.009], [0.006, 0.011], [0, 0.0105]], 12)))
    B.move(-0.021, 0.405, 0.004, () => B.turn('y', -50, () => B.lathe([[0.0052, 0], [0.0052, 0.006], [0, 0.007]], 10)))
  })
  B.with(S.red, () => B.move(0.0165, 0.424, 0.0, () => B.turn('x', -40, () => B.lathe([[0.0055, 0], [0.0055, 0.006], [0.004, 0.0075], [0, 0.0078]], 12))))
}
