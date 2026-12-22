import { ISLAND_BLOCKS, ISLAND_MAST, TOWER_VANTAGES } from '../../world/carrierLayout.js'
import { BLACK, DECK_DARK, GREY, WHITE } from './carrierHull.js'
import { paint, shade } from './MeshBuilder.js'

/**
 * The island.
 *
 * Seven decks of deckhouse in a footprint thirty feet wide, which is why every
 * level hangs a gallery over the one below. Reading up: flight deck control,
 * squadron and flag spaces, the flag bridge, the navigation bridge with its
 * canted glass, and primary flight control hung out over the deck on the after
 * inboard corner, where the Air Boss can see the whole of it.
 *
 * ISLAND_BLOCKS in world/carrierLayout.js is the solid part of all this. The
 * tower camera is checked against it, so nothing opaque may be added in front
 * of the vantages without being added there too.
 */

const ISLE = paint(0x8a9195, 0.32)
const TRIM = shade(ISLE, 0.72)

export function buildIsland(b, fine, glass, lampAt) {
  const [base, mid, , , , pilotTop, stack] = ISLAND_BLOCKS
  const wall = ([p, s, lo, hi, aft, fwd], col = ISLE, opts) => b.block(p, s, lo, hi, -fwd, -aft, col, opts)

  // ---- 01 to 05 levels ---------------------------------------------------
  // The outboard side stands on a shelf over the deck edge.
  wall(base, ISLE, { bottom: false })
  b.house([[70, 214], [80, 214], [80, 94], [70, 94]], -14, [[70, 216], [84, 216], [84, 92], [70, 92]], 0.05, shade(ISLE, 0.75))
  wall(mid)
  // String courses at each deck.
  for (const u of [9, 18, 27, 36, 44.5, 53]) {
    const o = u > 27 ? mid : base
    b.block(o[0] - 0.35, o[1] + 0.35, u - 0.3, u + 0.3, -o[5] - 0.35, -o[4] + 0.35, shade(ISLE, 0.84))
  }

  // ---- flag bridge and navigation bridge ----------------------------------
  // Both have a faceted front: three panes ahead, wings swept back.
  const front = (p, s, aft, fwd, cut, grow = 0) => [
    [p - grow, -aft],
    [p - grow, -fwd + cut - grow],
    [p + cut * 0.8, -fwd - grow],
    [s - cut * 0.8, -fwd - grow],
    [s + grow, -fwd + cut - grow],
    [s + grow, -aft],
  ]
  const flag = front(47, 87, -170, -88, 9)
  b.house(flag, 53, flag, 56.4, ISLE)
  band(b, glass, flag, 56.4, flag, 60.2, [1, 2, 3, 4, 0], 5.2)
  b.house(flag, 60.2, front(46, 88, -160, -86, 9, 1.2), 64.2, ISLE)
  const nav0 = front(46, 88, -160, -86, 10)
  const nav1 = front(46, 88, -160, -86, 10, 1.7)
  b.house(nav0, 64.2, nav0, 67.6, ISLE, { bottom: false })
  // Canted outward so that a lamp inside never comes back at the helmsman.
  band(b, glass, nav0, 67.6, nav1, 72.2, [0, 1, 2, 3, 4], 4.4)
  b.house(nav1, 72.2, front(46, 88, -160, -86, 10, 2.6), 73, TRIM)
  b.house(front(46, 88, -160, -86, 10, 2.6), 73, front(46, 88, -160, -86, 10, 1.4), 76, ISLE)

  // ---- primary flight control ----------------------------------------------
  const pf = [[44, 204], [44, 164], [48, 160], [82, 160], [82, 204]]
  const pfo = [[42.6, 205], [42.6, 163.4], [47.4, 158.6], [82, 158.6], [82, 205]]
  b.house(pf, 53, pf, 65.4, ISLE)
  band(b, glass, pf, 65.4, pfo, 72.6, [0, 1, 4], 5)
  b.house(pfo, 72.6, pfo, 76.4, ISLE)
  // Diagonal struts carrying it off the island's side.
  for (const z of [168, 180, 192, 202]) b.tube([52.5, 43, z], [45, 53, z], 0.7, 0.7, 6, TRIM, false)
  for (const z of [94, 108, 122, 136, 150]) b.tube([53, 44, z], [47.6, 53, z], 0.6, 0.6, 6, TRIM, false)

  // ---- upper works ----------------------------------------------------------
  wall(pilotTop)
  wall(stack)
  b.block(60, 78, 76, 84, 112, 172, ISLE)
  for (const [p, s, lo, hi, z0, z1] of [[62, 70, 92, 97, 116, 126], [74, 80, 76, 82, 98, 108], [54, 58, 76, 81, 128, 140], [56, 60, 76, 80, 178, 190], [84, 87, 53, 62, 176, 190]]) b.block(p, s, lo, hi, z0, z1, shade(ISLE, 0.9))

  // Diesel uptakes. The ship is nuclear, but the emergency generators are not,
  // and this is what they do to the paint.
  const soot = paint(0x17181a, 0)
  for (const [x, z] of [[65, 186], [70, 186], [75, 186], [70, 197]]) {
    b.tube([x, 98, z], [x, 106, z], 1.7, 1.7, 10, shade(ISLE, 0.45))
    b.tube([x, 106, z], [x, 109, z + 2.6], 1.75, 1.6, 10, soot)
  }
  b.block(60.1, 79.9, 100, 101.6, 176.2, 203.8, soot)
  for (let k = 0; k < 9; k++) {
    b.box(59.9, 95, 178.4 + k * 2.9, 0.5, 6, 2, shade(ISLE, 0.35))
    b.box(80.1, 95, 178.4 + k * 2.9, 0.5, 6, 2, shade(ISLE, 0.35))
  }

  galleries(b, fine)
  fittings(b, fine, lampAt)
  mast(b, fine, lampAt)
}

/** A run of windows between two outlines: glass set back behind its mullions. */
function band(b, glass, lo, y0, hi, y1, sides, pane) {
  for (const i of sides) {
    const j = (i + 1) % lo.length
    const at = (t, v) => {
      const x0 = lo[i][0] + (lo[j][0] - lo[i][0]) * t
      const z0 = lo[i][1] + (lo[j][1] - lo[i][1]) * t
      const x1 = hi[i][0] + (hi[j][0] - hi[i][0]) * t
      const z1 = hi[i][1] + (hi[j][1] - hi[i][1]) * t
      return [x0 + (x1 - x0) * v, y0 + (y1 - y0) * v, z0 + (z1 - z0) * v]
    }
    const len = Math.hypot(lo[j][0] - lo[i][0], lo[j][1] - lo[i][1])
    const n = Math.max(1, Math.round(len / pane))
    const c = [67, (y0 + y1) / 2, 130]
    glass.face([at(0, 0), at(1, 0), at(1, 1), at(0, 1)], c, [1, 1, 1, 0])
    for (let k = 0; k <= n; k++) b.tube(at(k / n, 0), at(k / n, 1), 0.28, 0.28, 4, TRIM, false)
    b.tube(at(0, 0), at(1, 0), 0.32, 0.32, 4, TRIM, false)
    b.tube(at(0, 1), at(1, 1), 0.32, 0.32, 4, TRIM, false)
  }
  // Sides that were not glazed are plain plate.
  for (let i = 0; i < lo.length; i++) {
    if (sides.includes(i)) continue
    const j = (i + 1) % lo.length
    b.face([[lo[i][0], y0, lo[i][1]], [lo[j][0], y0, lo[j][1]], [hi[j][0], y1, hi[j][1]], [hi[i][0], y1, hi[i][1]]], [67, y0, 130], ISLE)
  }
}

/** Walkways, with railings. The inboard ones are vulture's row. */
function galleries(b, fine) {
  const walk = (x0, x1, y, z0, z1, open) => {
    b.block(x0, x1, y - 0.5, y, z0, z1, DECK_DARK, { bottom: shade(GREY, 0.4) })
    const c = { w: [x0, z0, x0, z1], e: [x1, z1, x1, z0], n: [x0, z0, x1, z0], s: [x1, z1, x0, z1] }
    for (const k of open) {
      const [ax, az, bx, bz] = c[k]
      fine.rail([[ax, y, az], [bx, y, bz]], { h: 3.6, bars: 3, gap: 5 })
    }
  }
  walk(47, 53, 27, 100, 206, 'w' + 'ns')
  walk(47.5, 53, 44.5, 98, 158, 'w' + 'n')
  walk(82, 87, 27, 96, 210, 'e' + 'ns')
  walk(82, 87, 44.5, 100, 200, 'e' + 'ns')
  walk(53, 82, 27, 210, 216, 's')
  walk(53, 83, 53, 204, 212, 'ews')
  // Air Boss's own gallery, round the after corner. Its rail is below the
  // tower camera's sightline to the wires.
  const g = TOWER_VANTAGES.gallery
  walk(38, 53, g.up - 6.2, 204, 211.5, 'ews')
  walk(38, 42.4, g.up - 6.2, 166, 204, 'wn')
  // Bridge wings.
  walk(39, 46, 64.2, 100, 118, 'wns')
  walk(88, 95, 64.2, 100, 118, 'ens')
  for (const s of [-1, 1]) for (const z of [102, 116]) b.tube([67 + s * 27, 63.6, z], [67 + s * 20, 55, z], 0.4, 0.4, 5, TRIM, false)
  // Roof edges.
  fine.rail([[46, 76, 104], [46, 76, 160], [58, 76, 160]], { gap: 6 })
  fine.rail([[88, 76, 160], [88, 76, 98], [80, 76, 86.5], [54, 76, 86.5], [46, 76, 98]], { gap: 6 })
  fine.rail([[43, 76.4, 160], [43, 76.4, 204.6], [60, 76.4, 204.6]], { gap: 6 })
  fine.rail([[58, 92, 112], [80, 92, 112], [80, 92, 152], [58, 92, 152], [58, 92, 112]], { gap: 6 })
}

function fittings(b, fine, lampAt) {
  let seed = 77
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const dark = shade(ISLE, 0.5)
  const [, , , , baseAft] = ISLAND_BLOCKS[0]
  // Inboard and outboard faces: doors, trunking, junction boxes, hose reels.
  for (const [x, s] of [[52, -1], [83, 1]]) {
    for (let k = 0; k < 7; k++) {
      const z = 100 + k * 17
      if (k % 2 === 0) {
        b.box(x + s * 0.12, 4.1, z, 0.5, 7, 3, dark)
        b.box(x + s * 0.4, 8.6, z, 1.4, 0.3, 4, TRIM)
      } else {
        b.box(x + s * 0.7, 3 + rnd() * 2, z + rnd() * 4, 1.6, 3 + rnd() * 2, 3 + rnd() * 2, shade(ISLE, 0.8))
      }
      b.tube([x + s * 0.5, 0, z + 6], [x + s * 0.5, 26, z + 6], 0.35, 0.35, 5, TRIM, false)
      b.box(x + s * 0.5, 14 + (k % 3), z + 2, 1, 2.6, 3.4, shade(ISLE, 0.7))
      if (k % 3 === 1) b.box(x + s * 0.25, 21, z - 4, 0.6, 3, 5, BLACK)
    }
  }
  for (const [x, s] of [[53, -1], [82, 1]])
    for (const u of [31, 40, 49])
      for (let z = 102; z < 206; z += 11.5) {
        if (rnd() < 0.3) continue
        // Scuttles: a brass rim round a black hole.
        b.tube([x, u + 1, z], [x + s * 0.35, u + 1, z], 0.95, 0.9, 9, TRIM)
        b.tube([x + s * 0.3, u + 1, z], [x + s * 0.42, u + 1, z], 0.65, 0.65, 9, BLACK)
      }
  // After face.
  b.box(67.5, 4, -baseAft + 0.2, 8, 8, 0.6, dark)
  b.box(60, 38, 210.4, 3, 7, 0.6, dark)
  b.box(75, 38, 210.4, 6, 5, 1.6, shade(ISLE, 0.8))
  fine.ladder(72, 0, 53, 216, 0, 1, TRIM)
  fine.ladder(80, 76, 100, 204, 0, 1, TRIM)
  fine.ladder(52, 0, 27, 120, -1, 0, TRIM)

  // Floodlights on the inboard side, angled at the deck.
  for (const z of [98, 128, 158, 188, 208]) {
    b.box(50.4, 52, z, 2, 1.6, 2.2, BLACK)
    lampAt([49.2, 51.4, z], [1.6, 1.45, 1.15], { r: 0.12, min: 0.0003, dim: 1.6 })
  }
  // SATCOM and link radomes.
  for (const [x, y, z, r] of [[90, 58, 190, 4.6], [44, 80.5, 114, 3.4], [84, 80, 150, 3], [64, 105, 176 - 2, 2.6], [90, 37, 206, 3.4]]) {
    b.tube([x, y - r - 3, z], [x, y - r * 0.5, z], r * 0.5, r * 0.62, 10, TRIM)
    b.ball([x, y, z], r, 16, paint(0xd9dbd8, 0.15))
  }
  b.block(82, 91, 48.5, 49.5, 184, 196, TRIM)
  b.block(82, 91, 27, 28, 202, 210, TRIM)
  // Signal lamps, pelorus stands, a life ring or two of clutter on the roofs.
  for (const [x, z] of [[50, 108], [84, 104], [52, 96], [80, 92], [47, 150], [85, 140]]) {
    b.tube([x, 76, z], [x, 79.6, z], 0.35, 0.35, 6, TRIM)
    b.tube([x, 79.8, z - 1], [x, 79.8, z + 1], 1, 1, 9, shade(ISLE, 0.6))
  }
  for (let k = 0; k < 14; k++) b.box(50 + rnd() * 34, 77.4, 100 + rnd() * 56, 1.5 + rnd() * 3, 2.8, 1.5 + rnd() * 3, shade(ISLE, 0.6 + rnd() * 0.35))
}

function mast(b, fine, lampAt) {
  const x = ISLAND_MAST.stbd
  const z = -ISLAND_MAST.fwd
  const TOP = ISLAND_MAST.top
  b.house([[x - 5, z - 6], [x + 5, z - 6], [x + 5, z + 6], [x - 5, z + 6]], 76, [[x - 3.2, z - 3.6], [x + 3.2, z - 3.6], [x + 3.2, z + 3.6], [x - 3.2, z + 3.6]], 112, ISLE)
  b.tube([x, 112, z], [x, 150, z], 2.4, 1.6, 12, ISLE)
  b.tube([x, 150, z], [x, TOP - 8, z], 1, 0.6, 8, ISLE)
  for (const s of [-1, 1]) b.tube([x + s * 11, 76, z + 8], [x + s * 2, 120, z], 0.8, 0.6, 7, ISLE, false)

  // Platforms.
  const deck = (y, r, zo = 0) => {
    b.tube([x, y - 0.8, z + zo], [x, y, z + zo], r * 0.92, r, 14, DECK_DARK)
    const ring = []
    for (let i = 0; i <= 12; i++) ring.push([x + Math.cos((i / 12) * 6.2832) * r * 0.95, y, z + zo + Math.sin((i / 12) * 6.2832) * r * 0.95])
    fine.rail(ring, { h: 3.4, bars: 2, gap: 6, r: 0.06 })
  }
  deck(112, 8)
  deck(126, 6.5)
  deck(140, 5.5)
  deck(150, 4)

  // Yardarms, with their halyards and the small aerials that live on them.
  for (const [y, w] of [[121, 30], [135, 23], [147, 13]]) {
    b.tube([x - w, y + 1.5, z], [x, y, z], 0.32, 0.6, 6, ISLE, false)
    b.tube([x + w, y + 1.5, z], [x, y, z], 0.32, 0.6, 6, ISLE, false)
    for (const s of [-1, 1]) {
      fine.bar([x + s * w * 0.96, y + 1.4, z], [x, y + 13, z], 0.07, TRIM)
      for (const t of [0.35, 0.6, 0.85, 0.99]) {
        const h = 3 + ((t * 100) % 3)
        fine.tube([x + s * w * t, y + 1, z], [x + s * w * t, y + 1 + h, z], 0.16, 0.12, 5, WHITE, false)
      }
      if (y < 125) for (const t of [0.5, 0.75, 0.92]) fine.bar([x + s * w * t, y, z], [x + s * 14 * t, 77, z - 6], 0.045, BLACK)
    }
  }
  // TACAN, pole mast, wind vanes.
  b.tube([x, TOP - 8, z], [x, TOP - 3.5, z], 1.9, 1.9, 12, WHITE)
  b.tube([x, TOP - 3.5, z], [x, TOP - 2.8, z], 1.9, 0.6, 12, WHITE)
  fine.tube([x, TOP - 3, z], [x, TOP + 6, z], 0.18, 0.06, 5, TRIM, false)
  // Navigation radar bars, fixed.
  b.box(x, 130.5, z - 7, 9, 0.9, 0.8, WHITE)
  b.tube([x, 126, z - 7], [x, 130, z - 7], 0.7, 0.6, 7, ISLE)

  // Pedestals for the two big sets; the aerials themselves turn, so they are separate.
  b.tube([70, 92, 130], [70, 100, 130], 3.4, 2.4, 12, ISLE)
  b.lattice(56, 192, 76.4, 106, 4, 2.6, 4, 0.36, ISLE)
  b.block(51.5, 60.5, 106, 106.8, 187.5, 196.5, DECK_DARK)
  fine.rail([[51.5, 106.8, 187.5], [60.5, 106.8, 187.5], [60.5, 106.8, 196.5], [51.5, 106.8, 196.5], [51.5, 106.8, 187.5]], { gap: 4.5 })
  b.tube([56, 106.8, 192], [56, 110, 192], 1.4, 1.1, 9, ISLE)

  // Fire-control illuminators for the Sparrows.
  for (const [px, pz, yaw] of [[82, 116, -100], [50, 140, 90], [76, 199, 180]]) {
    const y = pz === 199 ? 101.6 : 76
    b.tube([px, y, pz], [px, y + 4, pz], 0.9, 0.8, 8, ISLE)
    b.at(px, y + 5.6, pz, yaw, () => {
      b.tube([0, 0, 0.8], [0, 0, -1.4], 0.5, 2.1, 12, WHITE)
      b.box(0, 0, 1.2, 2, 2, 1.6, ISLE)
    })
  }

  // Masthead, stern and "man aboard" lights: there, but it is daytime.
  lampAt([x, TOP - 9.5, z - 1.4], [1.8, 1.7, 1.4], { r: 0.14, min: 0.00035, dim: 1.4 })
  for (const s of [-1, 1]) lampAt([x + s * 23, 137.6, z], [1.5, 0.12, 0.06], { r: 0.13, min: 0.00035, dim: 1.4 })
}

/** The air-search aerials, each about its own axis. Feet; the caller spins them. */
export function buildSps48(b) {
  // Flat phased array, tilted back, on its yoke.
  b.box(0, 1.4, 0, 3, 3, 3, ISLE)
  b.house([[-8.6, -1.4], [8.6, -1.4], [8.6, 0], [-8.6, 0]], 2.6, [[-8.6, 1.2], [8.6, 1.2], [8.6, 2.6], [-8.6, 2.6]], 20, paint(0xb9bcb8, 0.2))
  for (let k = 0; k <= 8; k++) {
    const y = 3.4 + k * 2
    b.box(0, y, -1.5 + ((y - 2.6) / 17.4) * 2.6, 16.8, 0.35, 0.3, shade(ISLE, 0.6))
  }
  for (const s of [-1, 1]) b.tube([s * 5, 3, 1.6], [s * 1.4, 1.4, 3.6], 0.4, 0.4, 5, ISLE, false)
  b.box(0, 9, 3.4, 5, 8, 2.4, ISLE)
}

export function buildSps49(b) {
  // An open lattice reflector, twenty-four feet of it, and its feed horn.
  const W = 12.5
  const H = 3.6
  const N = 14
  const at = (i, v) => {
    const t = (i / N) * 2 - 1
    const w = H * Math.sqrt(1 - 0.72 * t * t)
    return [t * W, 5 + v * w, -4.6 * (1 - t * t) + 2.6 - Math.abs(v) * 0.4]
  }
  for (let i = 0; i <= N; i++) for (let v = -1; v < 1; v += 0.5) b.bar(at(i, v), at(i, v + 0.5), 0.12, WHITE)
  for (let v = -1; v <= 1; v += 0.25) for (let i = 0; i < N; i++) b.bar(at(i, v), at(i + 1, v), v === -1 || v === 1 ? 0.18 : 0.07, WHITE)
  b.box(0, 1.6, 0, 2.4, 3, 2.4, ISLE)
  b.tube([0, 2, 0], [0, 4, -2], 0.8, 0.6, 7, ISLE)
  b.bar([0, 1.8, 0], [0, 3.4, 7.4], 0.24, ISLE)
  b.tube([0, 3.4, 7.8], [0, 4, 6.4], 0.9, 0.5, 7, shade(ISLE, 0.6))
}
export const SPS48_AT = [70, 100, 130]
export const SPS49_AT = [56, 110, 192]
