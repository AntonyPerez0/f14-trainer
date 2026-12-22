import { MOUNTS, BLACK, DECK_DARK, GREY, WHITE } from './carrierHull.js'
import { paint, shade } from './MeshBuilder.js'
import { sign } from './shipSigns.js'

/**
 * The two escorts.
 *
 * At two miles a warship is a silhouette, and these two have very different
 * ones. The destroyer is low, all sloped faces, with a raked mast and a pair of
 * wide funnels. The cruiser is the same hull length carrying two apartment
 * blocks, one at each end, with a tall funnel group between them and lattice
 * masts standing on top. Everything here is in service of telling them apart
 * from the pattern, and of not falling to pieces when somebody goes and looks.
 *
 * Own axes, FEET: +X starboard, +Y up from the WATERLINE, +Z aft, midships at
 * the origin.
 */

const SHIP = paint(0x858d92, 0.22)
const HULL = paint(0x7d858b, 0.3)
const DARK = shade(SHIP, 0.55)
const clamp01 = (v) => Math.max(0, Math.min(1, v))

/**
 * A fine-lined hull with a flared, raked bow. `sheer(f)` is the height of the
 * weather deck; returns helpers for standing things on it.
 */
function hull(b, L, B, sheer, { rake = 34, tuck = 0.8 } = {}) {
  const h = L / 2
  const half = (u, f) => {
    const t = clamp01(u / sheer(f))
    const S = h - rake * (1 - t) ** 1.15
    const f0 = h * (0.02 + 0.34 * t)
    const x = clamp01((f - f0) / (S - f0))
    const y = clamp01((-f - h * 0.25) / (h * 0.75))
    return Math.max(0.35, (B / 2) * (0.9 + 0.1 * t) * (1 - x ** (1.6 + t * 0.7)) * (1 - (1 - tuck) * y * y))
  }
  const N = 34
  const levels = [-0.35, 0, 0.3, 0.62, 1]
  for (const side of [-1, 1]) {
    const rows = []
    for (let i = 0; i <= N; i++) {
      const t = i / N
      rows.push(
        levels.map((k) => {
          const S = h - rake * (1 - clamp01(k)) ** 1.15
          const f = -h + (S + h) * t
          const u = k * sheer(f)
          return [side * half(Math.max(u, 0), Math.min(f, S - 0.5)), u, -f]
        }),
      )
    }
    b.skin(rows, { flip: side < 0, col: () => HULL })
    // Weather deck, and the toe rail round it.
    for (let i = 0; i < N; i++) {
      const [p, q] = [rows[i][4], rows[i + 1][4]]
      b.face([[0, p[1], p[2]], [p[0], p[1], p[2]], [q[0], q[1], q[2]], [0, q[1], q[2]]], [0, -99, p[2]], DECK_DARK)
    }
  }
  const s = half(sheer(-h), -h)
  const w = half(0, -h)
  b.face([[-w, -5, h], [w, -5, h], [s, sheer(-h), h], [-s, sheer(-h), h]], [0, 0, 0], HULL)
  return { half: (f) => half(sheer(f), f), sheer }
}

function rails(fine, hl, f0, f1) {
  for (const s of [-1, 1]) {
    const pts = []
    for (let f = f0; f <= f1; f += 12) pts.push([s * (hl.half(f) - 0.6), hl.sheer(f), -f])
    fine.rail(pts, { h: 3.4, bars: 2, gap: 12, r: 0.09 })
  }
}

/** Five-inch gun, muzzle to -Z. */
function gun(b) {
  b.tube([0, 0, 0], [0, 1.2, 0], 7, 7, 14, SHIP)
  b.house([[-5, -5], [5, -5], [5, 6], [-5, 6]], 1.2, [[-3.4, -2.4], [3.4, -2.4], [4, 5.4], [-4, 5.4]], 9.5, SHIP)
  b.tube([0, 6.4, -3], [0, 9.2, -27], 0.75, 0.5, 8, SHIP)
}

function vls(b, x, y, z, w, l) {
  b.box(x, y + 0.6, z, w, 1.2, l, shade(SHIP, 0.8))
  const [nx, nz] = [Math.round(w / 4.4), Math.round(l / 4.4)]
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) b.box(x - w / 2 + ((i + 0.5) * w) / nx, y + 1.3, z - l / 2 + ((k + 0.5) * l) / nz, 3.4, 0.3, 3.4, shade(SHIP, 0.62))
}

/** Octagonal array face standing on a wall: centre, outward normal in plan, tilt back. */
function spy(b, x, y, z, nx, nz, r = 6) {
  const t = [-nz, 0, nx]
  const back = 0.16
  const P = (a, k, o) => {
    const c = Math.cos(a) * k
    const s = Math.sin(a) * k
    return [x + t[0] * c + nx * (o - s * back), y + s, z + t[2] * c + nz * (o - s * back)]
  }
  for (const [k, o, col] of [[r, 0.7, shade(SHIP, 0.5)], [r * 0.86, 0.95, paint(0xa9adab, 0.05)]]) {
    for (let i = 0; i < 8; i++) {
      const a0 = ((i + 0.5) / 8) * Math.PI * 2
      const a1 = ((i + 1.5) / 8) * Math.PI * 2
      b.face([[x + nx * o, y, z + nz * o], P(a0, k, o), P(a1, k, o)], [x - nx * 9, y, z - nz * 9], col)
    }
  }
}

function glazing(b, plan, y0, y1, sides) {
  for (const i of sides) {
    const [ax, az] = plan[i]
    const [bx, bz] = plan[(i + 1) % plan.length]
    const n = [bz - az, ax - bx]
    const l = Math.hypot(...n)
    const len = l
    const k = Math.max(1, Math.round(len / 5))
    const c = [plan.reduce((s, p) => s + p[0], 0) / plan.length, plan.reduce((s, p) => s + p[1], 0) / plan.length]
    const s = n[0] * (ax - c[0]) + n[1] * (az - c[1]) > 0 ? 1 : -1
    const [ox, oz] = [((s * n[0]) / l) * 0.25, ((s * n[1]) / l) * 0.25]
    for (let j = 0; j < k; j++) {
      const t0 = (j + 0.12) / k
      const t1 = (j + 0.88) / k
      const P = (t, y) => [ax + (bx - ax) * t + ox, y, az + (bz - az) * t + oz]
      b.face([P(t0, y0), P(t1, y0), P(t1, y1), P(t0, y1)], [c[0], y0, c[1]], BLACK)
    }
  }
}

function dish(b, x, y, z, yaw, r = 3.2) {
  b.tube([x, y, z], [x, y + 4, z], 1.4, 1.1, 8, SHIP)
  b.at(x, y + 6, z, yaw, () => {
    b.tube([0, 0, 1.4], [0, 0, -1.6], 0.8, r, 12, WHITE)
    b.box(0, 0, 1.4, 2.4, 2.4, 1.6, SHIP)
  })
}

function boat(b, x, y, z) {
  b.house([[x - 2.4, z - 9], [x, z - 12], [x + 2.4, z - 9], [x + 2.4, z + 9], [x - 2.4, z + 9]], y, [[x - 3.2, z - 10], [x, z - 14], [x + 3.2, z - 10], [x + 3.2, z + 9], [x - 3.2, z + 9]], y + 3.4, paint(0x3a3f42, 0.1), { top: BLACK })
  for (const k of [-6, 5]) b.tube([x, y + 9, z + k], [x * 0.7, y - 1, z + k], 0.5, 0.5, 6, SHIP)
}

const plan8 = (w, f0, f1, c, z = 0) => [
  [-w, -f0 + z - c], [-w, -f1 + z + c], [-w + c, -f1 + z], [w - c, -f1 + z], [w, -f1 + z + c], [w, -f0 + z - c], [w - c, -f0 + z], [-w + c, -f0 + z],
]

function number(signs, cell, hl, f, h) {
  for (const s of [-1, 1]) {
    const y0 = hl.sheer(f) * 0.42
    const at = (g, y) => {
      const lo = hl.low(g, y)
      return [s * (lo + 0.35), y, -g]
    }
    const w = h * 2.45
    const a = s > 0 ? f - w / 2 : f + w / 2
    const c = s > 0 ? f + w / 2 : f - w / 2
    sign(signs, cell, at(a, y0), at(c, y0), at(c, y0 + h), at(a, y0 + h))
  }
}

/** Arleigh Burke class. 505 feet. */
export function buildDestroyer(b, fine, signs, L, B) {
  const h = L / 2
  const sheer = (f) => 21 + 15 * clamp01((f - 60) / (h - 60)) ** 1.6 - 3 * clamp01((-f - 60) / 100)
  const hl = hull(b, L, B, sheer)
  hl.low = lowOf(b, hl, L, B, sheer)
  number(signs, 'ddg', hl, h * 0.7, 12)

  // Forward: gun, missile cells, and the breakwater ahead of them.
  b.at(0, sheer(168), -168, 0, () => gun(b))
  vls(b, 0, sheer(128), -128, 22, 24)
  for (const s of [-1, 1]) b.sheet([0, sheer(196), -200], [s * 17, sheer(186), -186], [s * 17, sheer(186) + 3.4, -186], [0, sheer(196) + 3.4, -200], SHIP)

  // The forward deckhouse: every face leans in, and the four array faces are
  // cut across its corners.
  const p0 = plan8(27, 18, 104, 17)
  const p1 = plan8(23.5, 22, 98, 15)
  const d = 21
  b.house(p0, d, p1, d + 27, SHIP)
  for (const [i, j] of [[1, 2], [3, 4], [5, 6], [7, 0]]) {
    const cx = (p0[i][0] + p0[j][0] + p1[i][0] + p1[j][0]) / 4
    const cz = (p0[i][1] + p0[j][1] + p1[i][1] + p1[j][1]) / 4
    const n = [Math.sign(cx) * 0.7071, (cz < -60 ? -1 : 1) * 0.7071]
    spy(b, cx + n[0] * 0.3, d + 15, cz + n[1] * 0.3, n[0], n[1], 6.4)
  }
  const br = [[-24, -62], [-24, -88], [-15, -99], [15, -99], [24, -88], [24, -62]]
  b.house(br, d + 27, br.map(([x, z]) => [x * 0.97, z]), d + 36, SHIP)
  glazing(b, br, d + 30, d + 34, [0, 1, 2, 3, 4])
  b.house(plan8(19, 26, 84, 8), d + 36, plan8(16, 30, 78, 8), d + 44, SHIP)
  dish(b, 0, d + 44, -74, 0)
  b.at(0, sheer(112), -112, 0, () => MOUNTS.ciws(b))
  for (const s of [-1, 1]) {
    b.ball([s * 14, d + 48, -48], 3.4, 12, WHITE)
    b.box(s * 21, d + 38, -70, 5, 4, 8, shade(SHIP, 0.85))
  }

  // Raked tripod mast: what a Burke is recognised by.
  const m0 = [0, d + 44, -44]
  const m1 = [0, 146, -24]
  b.tube(m0, m1, 2.6, 1.1, 10, SHIP)
  for (const s of [-1, 1]) b.tube([s * 9, d + 40, -24], [s * 1, 112, -31], 1.3, 0.8, 8, SHIP)
  for (const [t, w] of [[0.42, 19], [0.62, 14], [0.8, 9]]) {
    const y = m0[1] + (m1[1] - m0[1]) * t
    const z = m0[2] + (m1[2] - m0[2]) * t
    b.box(0, y, z, 9 - t * 5, 0.8, 8 - t * 4, DARK)
    b.tube([-w, y + 1, z], [w, y + 1, z], 0.45, 0.45, 6, SHIP)
    for (const s of [-1, -0.6, 0.6, 1]) fine.bar([s * w, y + 1, z], [s * w, y + 5, z], 0.16, WHITE)
  }
  b.box(0, 104, -37, 11, 1, 1, WHITE)
  fine.bar(m1, [0, 160, -23], 0.18, WHITE)

  // Two funnels, each a broad sloped block with its uptakes showing.
  funnel(b, 0, d, 8, 21, 17, 34)
  // One long 01 level ties the house, the funnels and the hangar together.
  b.house(plan8(25, -86, 22, 3), d - 1, plan8(23, -86, 20, 3), d + 8.5, SHIP)
  for (const s of [-1, 1]) for (const z of [-6, 18, 42, 66]) b.box(s * 24.2, d + 4, z, 0.8, 6.5, 3, DARK)
  funnel(b, 0, d, 58, 20, 17, 30)
  for (const s of [-1, 1]) {
    b.tube([s * 13, d + 10, 26], [s * 13, d + 10, 44], 2, 2, 8, shade(SHIP, 0.8))
    boat(b, s * 22, d + 9, 34)
  }

  // After house: illuminators, cells, twin hangar doors onto the flight deck.
  b.house(plan8(24, -160, -84, 5), d - 3, plan8(21.5, -158, -88, 5), d + 17, SHIP)
  b.house(plan8(12, -118, -92, 4), d + 17, plan8(10, -116, -94, 4), d + 24, SHIP)
  dish(b, 0, d + 24, 97, 180)
  dish(b, 0, d + 24, 111, 180, 3)
  vls(b, 0, d + 17, 134, 24, 20)
  for (const s of [-1, 1]) b.box(s * 11, d + 4.5, 159.6, 17, 14, 1, shade(SHIP, 0.45))
  b.at(0, d + 17, 152, 180, () => MOUNTS.ciws(b))
  helo(b, fine, hl, 162, 236)
  rails(fine, hl, -162, 236)
}

/** Ticonderoga class. 567 feet. */
export function buildCruiser(b, fine, signs, L, B) {
  const h = L / 2
  const sheer = (f) => 24 + 14 * clamp01((f - 110) / (h - 110)) ** 1.3 - 8 * clamp01((-f - 150) / 24)
  const hl = hull(b, L, B, sheer, { rake: 42, tuck: 0.84 })
  hl.low = lowOf(b, hl, L, B, sheer)
  number(signs, 'cg', hl, h * 0.74, 12)
  const d = 24

  // Bulwark round the forecastle, a Tico's own signature.
  for (const s of [-1, 1])
    for (let f = 176; f < h - 8; f += 12) {
      const g = Math.min(f + 12, h - 2)
      const [x0, x1] = [s * hl.half(f), s * hl.half(g)]
      b.sheet([x0, sheer(f), -f], [x1, sheer(g), -g], [x1, sheer(g) + 4.5, -g], [x0, sheer(f) + 4.5, -f], HULL)
    }
  b.at(0, sheer(196), -196, 0, () => gun(b))
  vls(b, 0, sheer(158), -158, 24, 24)

  // Forward block: slab-sided, five decks, with a face forward and one to starboard.
  b.block(-25, 25, d, d + 16, -138, -34, SHIP)
  b.house([[-22, -126], [22, -126], [22, -52], [-22, -52]], d + 16, [[-21, -122], [21, -122], [21, -54], [-21, -54]], d + 46, SHIP)
  spy(b, 0, d + 32, -124.4, 0, -1, 7)
  spy(b, 21.8, d + 32, -90, 1, 0, 7)
  const br = [[-26, -96], [-26, -122], [-20, -128], [20, -128], [26, -122], [26, -96]]
  b.house(br, d + 46, br, d + 56, SHIP)
  glazing(b, br, d + 49, d + 53.5, [0, 1, 2, 3, 4])
  b.block(-15, 15, d + 56, d + 64, -116, -66, SHIP)
  dish(b, 0, d + 64, -104, 0)
  dish(b, 0, d + 56, -60, 180, 3)
  for (const s of [-1, 1]) {
    b.ball([s * 18, d + 60, -84], 3.2, 12, WHITE)
    b.box(s * 25.5, d + 22, -76, 5, 7, 15, shade(SHIP, 0.8))
  }
  b.lattice(0, -80, d + 64, 146, 5.5, 2, 6, 0.55, SHIP)
  for (const [y, w] of [[106, 17], [124, 12], [138, 8]]) {
    b.box(0, y, -80, 9, 0.8, 9, DARK)
    b.tube([-w, y + 1, -80], [w, y + 1, -80], 0.45, 0.45, 6, SHIP)
    for (const s of [-1, 1]) fine.bar([s * w, y + 1, -80], [s * w, y + 6, -80], 0.16, WHITE)
  }
  fine.bar([0, 146, -80], [0, 160, -80], 0.2, WHITE)

  // Funnels: tall, square, close together, the after one offset.
  b.block(-23, 23, d, d + 10, -34, 74, SHIP)
  funnel(b, -4, d + 10, -14, 15, 14, 38)
  funnel(b, 4, d + 10, 40, 15, 14, 38)
  b.block(-8, 8, d + 10, d + 26, 6, 22, SHIP)
  for (const s of [-1, 1]) boat(b, s * 25.5, d + 11, 14)

  // After block, its mast with the big air-search set, hangar, cells, gun.
  b.house([[-22, 74], [22, 74], [22, 128], [-22, 128]], d, [[-21, 76], [21, 76], [21, 126], [-21, 126]], d + 40, SHIP)
  spy(b, 0, d + 28, 127.6, 0, 1, 7)
  spy(b, -21.6, d + 28, 100, -1, 0, 7)
  b.lattice(0, 84, d + 40, 118, 5, 2.4, 5, 0.5, SHIP)
  b.box(0, 118.4, 84, 11, 0.8, 11, DARK)
  b.tube([0, 118, 84], [0, 122, 84], 1.2, 1, 8, SHIP)
  for (let k = -3; k <= 3; k++) b.box(0, 125 + k * 1.05, 82 + Math.abs(k) * 0.35, 23 - Math.abs(k) * 3, 0.5, 0.5, WHITE)
  b.at(12, d + 40, 116, 90, () => MOUNTS.ciws(b))
  b.at(-12, d + 40, 116, -90, () => MOUNTS.ciws(b))
  dish(b, 0, d + 40, 114, 180)
  b.block(-21, 21, d, d + 14, 128, 146, SHIP)
  b.box(-8, d + 7, 146.3, 17, 13, 0.8, shade(SHIP, 0.45))
  helo(b, fine, hl, 148, 190)
  vls(b, 0, sheer(-212), 212, 24, 24)
  b.at(0, sheer(-246), 246, 180, () => gun(b))
  rails(fine, hl, -190, 176)
}

function funnel(b, x, y, z, w, l, h) {
  const box = (k, o) => [[x - w * k, z - l * k + o], [x + w * k, z - l * k + o], [x + w * k, z + l * k + o], [x - w * k, z + l * k + o]]
  b.house(box(1, 0), y, box(0.78, 2), y + h, SHIP)
  b.house(box(0.8, 2), y + h, box(0.8, 2), y + h + 1.6, paint(0x14161a, 0), { top: BLACK })
  for (const s of [-0.4, 0.4]) for (const t of [-0.35, 0.35]) b.tube([x + s * w, y + h, z + t * l + 2], [x + s * w, y + h + 5, z + t * l + 4], 2.2, 2.2, 9, BLACK)
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) b.box(x + s * w * 0.95, y + h * 0.32 + k * 2.4, z, 0.7, 1.3, l * 1.1, DARK)
}

function helo(b, fine, hl, z0, z1) {
  const y = hl.sheer(-z0 - 20) + 0.12
  const zc = (z0 + z1) / 2
  const r = Math.min(20, (z1 - z0) * 0.42)
  const N = 28
  const mark = paint(0xc9ccca, 0.2)
  for (let i = 0; i < N; i++) {
    const [a, c] = [(i / N) * 6.2832, ((i + 1) / N) * 6.2832]
    const P = (t, k) => [Math.cos(t) * r * k, y, zc + Math.sin(t) * r * k]
    b.face([P(a, 0.93), P(c, 0.93), P(c, 1), P(a, 1)], [0, -99, zc], mark)
  }
  b.box(0, y, zc, 0.9, 0.05, r * 2, mark)
  b.box(0, y, zc, r * 1.3, 0.05, 0.9, mark)
  for (const s of [-1, 1]) for (let z = z0 + 6; z < z1; z += 9) {
    const w = hl.half(-z)
    fine.bar([s * w, y, z], [s * (w + 5), y - 0.6, z], 0.13, GREY)
    fine.bar([s * (w + 5), y - 0.6, z], [s * (hl.half(-z - 9) + 5), y - 0.6, z + 9], 0.11, GREY)
  }
}

/** Half breadth of the hull at a height, for sticking numbers to it. */
function lowOf(b, hl, L, B, sheer) {
  const h = L / 2
  return (f, y) => {
    const t = clamp01(y / sheer(f))
    const top = hl.half(f)
    const S = h - 36
    const x = clamp01((f - h * 0.02) / (S - h * 0.02))
    const wl = (B / 2) * 0.9 * (1 - x ** 1.6)
    return Math.max(0.4, wl + (top - wl) * t ** 0.85) + 0.5
  }
}
