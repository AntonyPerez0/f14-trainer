import { CARRIER } from '../../config/constants.js'
import { DECK_OUTLINE } from '../../world/deckOutline.js'
import { ELEVATORS, LSO_PLATFORM, deckEdgeFt } from '../../world/carrierLayout.js'
import { paint, shade } from './MeshBuilder.js'
import { buildFarJet } from './farJet.js'

/**
 * Everything below the flight deck: the hull, the gallery that carries the
 * overhang, the hangar seen through the elevator doors, and the clutter hung
 * along the deck edge.
 *
 * The hull itself is ruled between waterline curves. The bow is raked and
 * flared so that a knife at the water becomes a flight deck seventy feet above
 * it; the port side carries the angled deck out on a long sponson, which is
 * the asymmetry that makes a carrier look like a carrier from astern.
 */

export const WATER = -CARRIER.DECK_HEIGHT_FT

export const GREY = paint(0x7e868b, 0.4)
export const HULL_GREY = paint(0x767e84, 0.7)
export const DECK_DARK = paint(0x43474a, 0.4)
export const BLACK = paint(0x101214, 0.1)
const RAFT = paint(0xa3a8a8, 0.5)
const LAUNCHER = paint(0x9aa1a3, 0.3)
export const WHITE = paint(0xcfd2d0, 0.25)

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const mix = (a, b, t) => a + (b - a) * t

/** Half the beam of the hull proper at this height and station. */
const stem = (u) => 507 + clamp01((u - WATER) / 51) ** 0.85 * 42
function halfBeam(u, f) {
  const h = clamp01((u - WATER) / 45)
  const S = stem(u)
  const f0 = mix(60, 275, h ** 0.8)
  const x = clamp01((f - f0) / (S - f0))
  const B = mix(64.5, 67, clamp01(h * 2))
  const y = clamp01((-300 - f) / 236)
  return Math.max(0.6, B * (1 - x ** mix(1.55, 2.5, h)) - B * mix(0.34, 0.2, h) * y * y)
}

const HANGAR_FLOOR = -37
const HANGAR_TOP = -13
const ROWS = [-88, WATER, -58, -52, -45, HANGAR_FLOOR, HANGAR_TOP, -4]
const AFT = -536

/** Edge the gallery hangs from, a little inside the deck plate. */
const overhang = (f, side) => Math.abs(deckEdgeFt(Math.min(f, 556), side) ?? 6) - 1.2

function stations(side) {
  const f = new Set([AFT, -520, -500, -470, 300])
  for (let x = -440; x < 300; x += 40) f.add(x)
  for (const e of ELEVATORS) if (e.side === side) f.add(e.aft).add(e.fwd)
  for (const [s, y] of DECK_OUTLINE) if (Math.sign(s) === side && y < 295 && y > AFT) f.add(y)
  const list = [...f].sort((a, b) => a - b)
  // Two stations a yard apart make a sliver that shades wrongly.
  return list.filter((v, i) => i === 0 || v - list[i - 1] > 5 || ELEVATORS.some((e) => e.aft === v || e.fwd === v))
}

export function buildHull(b, interior, lampAt) {
  for (const side of [-1, 1]) {
    const lifts = ELEVATORS.filter((e) => e.side === side)
    const at = (f) => lifts.some((e) => f > e.aft - 0.5 && f < e.fwd + 0.5)
    const aft = stations(side)
    const bow = Array.from({ length: 15 }, (_, i) => (i + 1) / 15)
    const nAft = aft.length

    // ---- the hull itself ------------------------------------------------
    const rows = []
    for (const f of aft) rows.push(ROWS.map((u) => [side * halfBeam(u, f), u, -f]))
    for (const t of bow) {
      rows.push(
        ROWS.map((u) => {
          const f = 300 + (stem(u) - 300) * t ** 0.85
          return [side * halfBeam(u, f), u, -f]
        }),
      )
    }
    const mid = (i) => (i < nAft - 1 ? (aft[i] + aft[i + 1]) / 2 : 400)
    b.skin(rows, {
      flip: side < 0,
      crease: [6],
      col: (i, j) => (j >= 6 ? shade(HULL_GREY, 0.6) : HULL_GREY),
      skip: (i, j) => i < nAft - 1 && ((j === 5 && at(mid(i))) || (j === 6 && false)),
    })

    // ---- the gallery that carries the overhang ----------------------------
    const strip = []
    const push = (f, fh, uh) => {
      const e = overhang(f, side)
      const h = halfBeam(Math.max(uh, -40), fh)
      const out = Math.max(e, h * 0.4)
      const drop = Math.max(1.5, Math.min(26, (e - h) * 0.55))
      strip.push([
        [side * Math.min(h, out), -13 - drop, -fh],
        [side * (out - 1), -10.5, -f],
        [side * out, -9, -f],
        [side * out, -2.6, -f],
      ])
    }
    for (const f of aft) push(f, f, -13)
    for (const t of bow) {
      const f = 300 + 254 * t ** 0.85
      push(f, Math.min(300 + (stem(-13) - 300) * t ** 0.85, 549), -13)
    }
    b.skin(strip, {
      flip: side < 0,
      crease: [1, 2],
      col: (i, j) => (j === 0 ? shade(HULL_GREY, 0.72) : j === 1 ? shade(HULL_GREY, 0.8) : GREY),
      skip: (i) => i < nAft - 1 && at(mid(i)),
    })
    // Frames under it, every few yards, and the odd inspection platform.
    for (let f = -515; f < 290; f += 17) {
      if (at(f) || at(f + 4) || at(f - 4)) continue
      const e = overhang(f, side)
      const h = halfBeam(-13, f)
      if (e - h < 4) continue
      const drop = Math.max(1.5, Math.min(26, (e - h) * 0.55))
      b.tube([side * (h - 0.4), -13.6 - drop, -f], [side * (e - 1), -11, -f], 0.75, 0.6, 4, shade(HULL_GREY, 0.85), false)
      if (e - h > 24 && Math.round(f / 17) % 3 === 0) {
        const x = side * (h + (e - h) * 0.55)
        b.box(x, -24, -f, 7, 0.5, 13, shade(GREY, 0.8))
        for (const k of [-6, 6]) b.tube([x, -24, -f + k], [x, -14, -f + k], 0.25, 0.25, 4, shade(GREY, 0.7), false)
        b.box(x - side * 2, -21.4, -f - 3, 2.4, 4.6, 3, shade(GREY, 0.9))
      }
    }
    // Close the ends where an elevator interrupts it.
    for (const e of lifts)
      for (const f of [e.aft, e.fwd]) {
        const i = aft.indexOf(f)
        const [p, q, r, s] = strip[i]
        const top = [p[0], -2.6, p[2]]
        const c = shade(GREY, 0.6)
        b.sheet(p, q, r, s, c)
        b.sheet(p, s, top, top, c)
      }
    // The blunt front under the bow round-down.
    if (side > 0) buildBowFront(b, strip[strip.length - 1])
    else buildBowFront.port = strip[strip.length - 1]

    for (const e of lifts) buildElevatorBay(b, interior, e, lampAt)
  }
  closeBow(b)
  buildStern(b, interior, lampAt)
  buildAnchors(b)
  buildSideDetail(b)
}

function buildBowFront(b, ring) {
  buildBowFront.stbd = ring
}
function closeBow(b) {
  const P = buildBowFront.port
  const S = buildBowFront.stbd
  for (let j = 0; j < P.length - 1; j++) {
    b.face([P[j], S[j], S[j + 1], P[j + 1]], [5, -8, -400], j === 0 ? shade(GREY, 0.5) : GREY)
  }
}

/* ------------------------------------------------------------------ *
 *  Hangar bay behind an elevator door                                 *
 * ------------------------------------------------------------------ */

function buildElevatorBay(b, interior, e, lampAt) {
  const { side, aft, fwd } = e
  const m = (f) => side * halfBeam(-25, f)
  const x0 = m((aft + fwd) / 2)
  const depth = 58
  const xi = x0 - side * depth
  const lo = HANGAR_FLOOR
  const hi = HANGAR_TOP
  const z0 = -fwd + 3
  const z1 = -aft - 3

  // The sun never gets in here, so the paint carries the light: daylight on the
  // first few yards of deck, a yellowish gloom behind it, and rows of lamps.
  const DAY = [0.105, 0.108, 0.108, 0]
  const DIM = [0.030, 0.027, 0.022, 0]
  const DARK = [0.012, 0.011, 0.009, 0]
  const N = 4
  for (let k = 0; k < N; k++) {
    const t0 = k / N
    const t1 = (k + 1) / N
    const X = (t) => x0 - side * depth * t
    const lit = (t, hiSide) => {
      const d = Math.max(0, 1 - t * 1.9) ** 2
      const m = Math.max(0, 1 - Math.abs(t - 0.55) * 1.6) * 0.55
      const g = hiSide ? 0.45 : 1
      return [0, 1, 2].map((i) => DARK[i] + (DAY[i] * d + DIM[i] * m) * g).concat(0)
    }
    const c0 = lit(t0)
    const c1 = lit(t1)
    const h0 = lit(t0, true)
    const h1 = lit(t1, true)
    const put = (pts, cols) => (side > 0 ? interior.shaded(pts, cols) : interior.shaded([...pts].reverse(), [...cols].reverse()))
    put([[X(t0), lo, z1], [X(t0), lo, z0], [X(t1), lo, z0], [X(t1), lo, z1]], [c0, c0, c1, c1].map((c) => shade(c, 1.25)))
    put([[X(t0), hi, z0], [X(t0), hi, z1], [X(t1), hi, z1], [X(t1), hi, z0]], [h0, h0, h1, h1].map((c) => shade(c, 0.6)))
    put([[X(t0), lo, z0], [X(t0), hi, z0], [X(t1), hi, z0], [X(t1), lo, z0]], [c0, h0, h1, c1])
    put([[X(t0), hi, z1], [X(t0), lo, z1], [X(t1), lo, z1], [X(t1), hi, z1]], [h0, c0, c1, h1])
    // Web frames on both end walls.
    for (const z of [z0 + 0.6, z1 - 0.6]) interior.box(X((t0 + t1) / 2), (lo + hi) / 2, z, 1, hi - lo, 1.2, shade(lit((t0 + t1) / 2), 0.6))
  }
  {
    const wall = [[xi, lo, z1], [xi, lo, z0], [xi, hi, z0], [xi, hi, z1]]
    const cols = [DIM, DIM, DARK, DARK]
    if (side > 0) interior.shaded(wall, cols)
    else interior.shaded([...wall].reverse(), [...cols].reverse())
  }
  for (let k = 0; k <= 6; k++) {
    const z = z0 + ((z1 - z0) * k) / 6
    interior.box(xi + side * 0.8, (lo + hi) / 2, z, 1.4, hi - lo, 1.2, [0.02, 0.018, 0.015, 0])
  }
  for (let r = 0; r < 4; r++) {
    interior.box(xi + side * (7 + r * 13), hi - 0.6, (z0 + z1) / 2, 0.7, 1.2, z1 - z0, DARK)
    for (let k = 0; k < 6; k++) {
      const x = xi + side * (7 + r * 13)
      const z = z0 + ((z1 - z0) * (k + 0.5)) / 6
      interior.box(x, hi - 1.5, z, 0.7, 0.35, 4, [1, 0.88, 0.66, 0])
      if (r === 3 && k % 2 === 0) lampAt([x, hi - 1.8, z], [1.5, 1.25, 0.85], { r: 0.14, min: 0.0004, dim: 1.7 })
    }
  }
  // Tomcats at the back of the bay, spare tanks on the bulkhead, yellow gear.
  for (const k of [0.28, 0.76])
    interior.at(xi + side * 25, lo, z0 + (z1 - z0) * k, side > 0 ? 70 : -110, () => buildFarJet(interior, [0.058, 0.056, 0.05, 0], [0.036, 0.034, 0.03, 0]), 0.8)
  for (let k = 0; k < 4; k++) {
    const z = z0 + 12 + k * 17
    interior.tube([xi + side * 4, hi - 7, z], [xi + side * 4, hi - 7, z + 13], 1.4, 0.4, 7, [0.06, 0.058, 0.052, 0])
  }
  interior.box(x0 - side * 9, lo + 1.8, z0 + 9, 5, 3.2, 9, [0.12, 0.085, 0.02, 0])
  interior.box(x0 - side * 15, lo + 1.6, z1 - 10, 5, 3, 7, [0.08, 0.058, 0.016, 0])

  // Door frame, proud of the plating, with the rubbing strakes the platform rides.
  const f = shade(GREY, 0.8)
  const px = x0 + side * 0.9
  for (const z of [z0, z1]) b.box(px, (lo + hi) / 2, z, 3, hi - lo + 3, 1.8, f)
  b.box(px, lo - 0.8, (z0 + z1) / 2, 3, 1.4, z1 - z0 + 2, f)
  b.box(px, hi + 0.8, (z0 + z1) / 2, 3, 1.4, z1 - z0 + 2, f)
  for (const z of [z0 - 4, z1 + 4]) b.box(px + side * 0.6, -25, z, 2, 30, 2.4, shade(GREY, 0.65))

  // The platform: deck-high, on its trusses, with the deck edge as its rim.
  const eo = overhang((aft + fwd) / 2, side) + 1
  const lipTop = -0.4
  const under = shade(GREY, 0.4)
  const pi = e.inner
  const out = (z) => side * (Math.abs(deckEdgeFt(-z, side)) - 0.15)
  const zA = -fwd + 0.6
  const zB = -aft - 0.6
  b.quad(...(side > 0
    ? [[out(zB), -4.5, zB], [out(zA), -4.5, zA], [out(zA), lipTop, zA], [out(zB), lipTop, zB]]
    : [[out(zA), -4.5, zA], [out(zB), -4.5, zB], [out(zB), lipTop, zB], [out(zA), lipTop, zA]]), shade(GREY, 0.8))
  b.face([[pi, -4.5, zA], [out(zA), -4.5, zA], [out(zB), -4.5, zB], [pi, -4.5, zB]], [pi, 0, (zA + zB) / 2], under)
  b.face([[pi, -4.5, zA], [out(zA), -4.5, zA], [out(zA), lipTop, zA], [pi, lipTop, zA]], [pi, -2, 0], under)
  b.face([[pi, -4.5, zB], [out(zB), -4.5, zB], [out(zB), lipTop, zB], [pi, lipTop, zB]], [pi, -2, 1e4 * 0 + (zA + zB) / 2], under)
  for (let k = 0; k <= 4; k++) {
    const z = zA + 4 + ((zB - zA - 8) * k) / 4
    b.house([[x0, z - 0.5], [side * eo, z - 0.5], [side * eo, z + 0.5], [x0, z + 0.5]], -6.5, [[x0, z - 0.5], [side * eo, z - 0.5], [side * eo, z + 0.5], [x0, z + 0.5]], -4.4, under)
    b.tube([x0 + side * 0.5, -15, z], [side * (eo - 2), -6, z], 0.45, 0.45, 5, under, false)
  }
}

/* ------------------------------------------------------------------ *
 *  Stern                                                              *
 * ------------------------------------------------------------------ */

function buildStern(b, interior, lampAt) {
  const z = -AFT
  const hb = (u) => halfBeam(u, AFT)
  const sill = -39
  const lintel = -16
  const open = 43

  // Transom up to the fantail, then posts either side of the opening.
  const rows = [-88, WATER, -58, -48, sill]
  for (let i = 0; i < rows.length - 1; i++) {
    const [u0, u1] = [rows[i], rows[i + 1]]
    b.quad([-hb(u0), u0, z], [hb(u0), u0, z], [hb(u1), u1, z], [-hb(u1), u1, z], HULL_GREY)
  }
  for (const s of [-1, 1]) {
    b.face([[s * open, sill, z], [s * hb(sill), sill, z], [s * hb(lintel), lintel, z], [s * open, lintel, z]], [0, -30, 400], HULL_GREY)
  }
  b.quad([-hb(lintel), lintel, z], [hb(lintel), lintel, z], [hb(-4), -4, z], [-hb(-4), -4, z], shade(HULL_GREY, 0.75))

  // The fantail: a dark porch across the whole stern.
  const d = z - 46
  const wall = [0.05, 0.05, 0.05, 0]
  interior.quad([-open, sill, d], [open, sill, d], [open, lintel, d], [-open, lintel, d], [0.034, 0.034, 0.034, 0])
  interior.quad([-open, sill, z], [-open, sill, d], [-open, lintel, d], [-open, lintel, z], wall)
  interior.quad([open, sill, d], [open, sill, z], [open, lintel, z], [open, lintel, d], wall)
  interior.quad([-open, sill, z], [open, sill, z], [open, sill, d], [-open, sill, d], [0.07, 0.072, 0.075, 0])
  interior.quad([-open, lintel, d], [open, lintel, d], [open, lintel, z], [-open, lintel, z], [0.02, 0.02, 0.02, 0])
  for (const s of [-30, -12, 12, 30]) interior.box(s, -28, d + 0.4, 8, 14, 0.5, [0.012, 0.012, 0.013, 0])
  for (const s of [-34, -17, 0, 17, 34]) {
    interior.box(s, lintel - 0.6, d + 14, 5, 0.5, 0.9, [1, 0.86, 0.62, 0])
    b.box(s, -27.5, z - 0.6, 1.4, 23, 1.4, shade(GREY, 0.8))
  }
  lampAt([0, lintel - 1, d + 14], [1.6, 1.3, 0.8], { r: 0.15, min: 0.0004, dim: 1.5 })
  for (const s of [-38, -24, 24, 38]) {
    b.tube([s, sill, z - 5], [s, sill + 3, z - 5], 0.9, 0.9, 8, GREY)
    b.tube([s + 3, sill, z - 5], [s + 3, sill + 3, z - 5], 0.9, 0.9, 8, GREY)
  }
  // Jet engine test stand, and a couple of paint floats' worth of boxes.
  b.box(8, sill + 4, z - 14, 7, 6, 16, shade(GREY, 0.5))
  b.tube([8, sill + 8, z - 20], [8, sill + 8, z - 4], 2, 2, 10, shade(WHITE, 0.6))
  b.rail([[-open, sill, z - 0.8], [open, sill, z - 0.8]], { gap: 8, r: 0.1, col: GREY })

  // Under the round-down: the gallery deck's after face.
  const [l, r] = [-48, 62]
  b.block(l + 1, r - 1, -12, -3.5, z - 40, 544.6, shade(GREY, 0.85), { top: false, bottom: shade(GREY, 0.35) })
  for (let s = l + 6; s < r; s += 9) b.box(s, -7.7, 544.9, 0.7, 7.5, 0.8, shade(GREY, 0.7))
  // Brackets from the transom out to it.
  for (const s of [-40, -24, -8, 8, 24, 40]) b.tube([s, -17, z], [s * 1.05, -12, 543], 0.7, 0.7, 6, shade(GREY, 0.6), false)

  // Mooring sponsons on the quarters, and the rudder-post draft of dirty water.
  for (const s of [-1, 1]) {
    b.house(
      [[s * 44, z - 26], [s * (hb(-40) + 5), z - 22], [s * (hb(-40) + 5), z - 2], [s * 44, z - 1]],
      -44,
      [[s * 44, z - 28], [s * (hb(-40) + 9), z - 24], [s * (hb(-40) + 9), z - 1], [s * 44, z]],
      -39.5,
      shade(GREY, 0.85),
    )
  }
}

/* ------------------------------------------------------------------ *
 *  Side detail                                                        *
 * ------------------------------------------------------------------ */

function buildAnchors(b) {
  for (const s of [-1, 1]) {
    const f = 478
    const u = -26
    const x = s * (halfBeam(u, f) + 0.6)
    b.at(x, u, -f, s > 0 ? 62 : -62, () => {
      // Bolster, shank, crown and flukes.
      b.tube([0, 4, 0], [0, 4, 2.6], 3, 2.4, 10, shade(GREY, 0.5))
      b.box(0, -1, 1.8, 1.4, 9, 1.2, BLACK)
      b.box(0, -6, 2, 9, 2, 1.8, BLACK)
      for (const k of [-1, 1]) b.house([[k * 3, 1.4], [k * 5.2, 1.4], [k * 5.2, 2.8], [k * 3, 2.8]], -6, [[k * 4, 2.2], [k * 4.6, 2.2], [k * 4.6, 3], [k * 4, 3]], 1.5, BLACK)
    })
  }
}

function buildSideDetail(b) {
  // Rub rails, scuttles, overboard discharges and platforms along the plating.
  // None of it means anything by itself; a flat hull side with none of it is a toy.
  let seed = 11
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  for (const s of [-1, 1]) {
    for (const u of [-47, -41]) {
      for (let f = -500; f < 260; f += 40) {
        const a = halfBeam(u, f)
        const c = halfBeam(u, f + 40)
        b.house([[s * a, -f], [s * (a + 0.7), -f], [s * (c + 0.7), -f - 40], [s * c, -f - 40]], u, [[s * a, -f], [s * (a + 0.7), -f], [s * (c + 0.7), -f - 40], [s * c, -f - 40]], u + 0.5, shade(HULL_GREY, 0.55))
      }
    }
    for (let i = 0; i < 46; i++) {
      const f = -515 + i * 20.5 + rnd() * 8
      if (ELEVATORS.some((e) => e.side === s && f > e.aft - 6 && f < e.fwd + 6)) continue
      const u = [-33, -28, -22][Math.floor(rnd() * 3)]
      const x = halfBeam(u, f)
      const w = 1.6 + rnd() * 3
      const h = 2 + rnd() * 3.5
      const o = rnd()
      // Vents and doors, some open to the dark behind them.
      b.box(s * (x + 0.1), u, -f, 0.8, h, w, o < 0.5 ? BLACK : shade(GREY, 0.75))
      if (o > 0.75) b.box(s * (x + 1.6), u - h / 2 - 0.3, -f, 3.4, 0.4, w + 4, shade(GREY, 0.6))
      if (rnd() < 0.5) b.tube([s * (x + 0.4), u - h / 2, -f + w], [s * (halfBeam(-55, f) + 0.7), -55, -f + w], 0.35, 0.35, 5, shade(HULL_GREY, 0.8), false)
    }
    // Refuelling sponson doors: tall, recessed, forward and aft.
    for (const f of s > 0 ? [160, -40, -160] : [150, 60, -120]) {
      const x = halfBeam(-27, f)
      // A recess with gear in it: hose saddles, a winch, the control booth.
      b.box(s * (x + 0.1), -27, -f, 0.5, 15, 16, paint(0x24282a, 0.3))
      for (const z of [-8.4, 8.4]) b.box(s * (x + 0.9), -27, -f + z, 1.8, 16.4, 1, shade(GREY, 0.8))
      b.box(s * (x + 0.9), -19, -f, 1.8, 1, 17, shade(GREY, 0.8))
      b.box(s * (x + 1), -29, -f + 4, 1.6, 6, 4, shade(GREY, 0.7))
      b.box(s * (x + 1.1), -25, -f - 2.5, 1.4, 11, 0.7, GREY)
      for (const u of [-23, -26, -29]) b.tube([s * (x + 1.4), u, -f - 6.5], [s * (x + 1.4), u, -f + 0.5], 0.55, 0.55, 6, BLACK)
      b.box(s * (x + 2.5), -35, -f, 6, 0.7, 19, GREY)
      b.tube([s * (x + 0.5), -22, -f - 6], [s * (x + 5), -27, -f - 6], 0.3, 0.3, 5, GREY, false)
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Deck edge                                                          *
 * ------------------------------------------------------------------ */

/** Runs of deck edge with nothing else in the way, as [side, aft, fwd]. */
const CATWALKS = [
  [1, 112, 218],
  [1, -84, 12],
  [1, -242, -222],
  [1, -530, -340],
  [1, 318, 440],
  [-1, -530, -404],
  [-1, -264, 90],
  [-1, 90, 330],
  [-1, 330, 455],
]

/** Points along the deck edge, pushed `out` feet outboard. */
function edgeLine(side, f0, f1, out, step = 20) {
  const fs = new Set([f0, f1])
  for (let f = f0; f < f1; f += step) fs.add(f)
  for (const [s, f] of DECK_OUTLINE) if (Math.sign(s) === side && f > f0 && f < f1) fs.add(f)
  return [...fs]
    .sort((a, b) => a - b)
    .map((f) => {
      const e = deckEdgeFt(f, side)
      const e2 = deckEdgeFt(f + 2, side) ?? e
      const e1 = deckEdgeFt(f - 2, side) ?? e
      const ds = e2 - e1
      const l = Math.hypot(ds, 4)
      return [e + (side * out * 4) / l, f - (side * out * ds) / l]
    })
}

export function buildDeckEdge(b, fine, net, lampAt) {
  const FLOOR = -6
  for (const [side, f0, f1] of CATWALKS) {
    const inn = edgeLine(side, f0, f1, -0.6)
    const out = edgeLine(side, f0, f1, 4.6)
    const n = Math.min(inn.length, out.length)
    for (let i = 0; i < n - 1; i++) {
      const [a, c, d, e] = [inn[i], inn[i + 1], out[i + 1], out[i]]
      const P = (p, y) => [p[0], y, -p[1]]
      b.face([P(a, FLOOR), P(c, FLOOR), P(d, FLOOR), P(e, FLOOR)], [a[0], -50, -a[1]], DECK_DARK)
      b.face([P(a, FLOOR - 0.6), P(c, FLOOR - 0.6), P(d, FLOOR - 0.6), P(e, FLOOR - 0.6)], [a[0], 50, -a[1]], shade(GREY, 0.35))
      b.face([P(e, FLOOR - 0.6), P(d, FLOOR - 0.6), P(d, FLOOR + 0.5), P(e, FLOOR + 0.5)], [0, FLOOR, -e[1]], GREY)
      // Splinter plating on alternate bays: the edge should not look extruded.
      if (i % 3 !== 1) b.face([P(e, FLOOR + 0.5), P(d, FLOOR + 0.5), P(d, FLOOR + 3.6), P(e, FLOOR + 3.6)], [0, FLOOR, -e[1]], shade(GREY, 0.92))
      b.bar(P(e, FLOOR - 0.6), [a[0] - side * 1.5, FLOOR - 5, -a[1]], 0.3, shade(GREY, 0.5))
    }
    fine.rail(out.map((p) => [p[0], FLOOR, -p[1]]), { h: 3.7, bars: 3, gap: 6.5 })

    // Life rafts in their white canisters, racked in threes below the walkway.
    const raft = edgeLine(side, f0, f1, 5.6, 9)
    for (let i = 2; i < raft.length - 1; i++) {
      if (i % 5 === 0) continue
      const [x, f] = raft[i]
      b.tube([x, -8.6, -f - 2.6], [x, -8.6, -f + 2.6], 1.25, 1.25, 7, RAFT)
    }
  }

  // Nets: bow, round the point, and the stern quarters.
  const nets = [
    [1, 440, 552],
    [-1, 455, 548],
    [-1, -404, -396],
  ]
  for (const [side, f0, f1] of nets) {
    const a = edgeLine(side, f0, f1, 0, 12)
    const c = edgeLine(side, f0, f1, 5.5, 12)
    const n = Math.min(a.length, c.length)
    for (let i = 0; i < n - 1; i++) {
      const quad = [[a[i][0], -1.2, -a[i][1]], [a[i + 1][0], -1.2, -a[i + 1][1]], [c[i + 1][0], -2.6, -c[i + 1][1]], [c[i][0], -2.6, -c[i][1]]]
      const len = Math.hypot(a[i + 1][0] - a[i][0], a[i + 1][1] - a[i][1])
      net.quad(...quad, [0.1, 0.1, 0.1, 0], [0, 0, len / 6, 1])
      fine.bar(quad[0], quad[3], 0.13, GREY)
      fine.bar(quad[3], quad[2], 0.13, GREY)
    }
  }

  // Whip aerials, lowered outboard for flight quarters.
  for (const [side, f] of [[1, 432], [1, 405], [1, 345], [1, 175], [1, 140], [1, -20], [1, -60], [1, -380], [1, -420], [-1, 440], [-1, 410], [-1, 375], [-1, -150], [-1, -190], [-1, -30], [-1, 60]]) {
    const e = deckEdgeFt(f, side)
    b.box(e + side * 5.4, -6.5, -f, 1.8, 3, 1.8, GREY)
    fine.tube([e + side * 5.4, -5.4, -f], [e + side * 38, -1 - (f % 7) * 0.4, -f - 3], 0.24, 0.06, 5, WHITE, false)
  }

  // Sponsons and what stands on them.
  mountSponson(b, fine, 1, 392, 34, 17, 'ram')
  mountSponson(b, fine, -1, 398, 40, 14, 'sparrow')
  mountSponson(b, fine, 1, -462, 62, 20, 'sparrow')
  mountSponson(b, fine, 1, -512, 30, 18, 'ciws')
  mountSponson(b, fine, -1, -462, 62, 20, 'sparrow')
  mountSponson(b, fine, -1, -512, 30, 18, 'ram')
  mountSponson(b, fine, -1, 340, 30, 12, 'ciws')

  buildLsoPlatform(b, fine, net, lampAt)
}

/** A gun tub: a shelf on the ship's side, tapering back into it. */
function mountSponson(b, fine, side, f, len, reach, kind) {
  const e = deckEdgeFt(f, side)
  const y = -14
  const x0 = e - side * 22
  const x1 = e + side * reach * 0.78
  const [a, c] = [-f - len / 2, -f + len / 2]
  const top = [[x0, a - 4], [x1 - side * 5, a], [x1, a + 6], [x1, c - 6], [x1 - side * 5, c], [x0, c + 4]]
  const bot = [[x0, a + 5], [x0 + side * 6, a + 6], [x0 + side * 8, a + 9], [x0 + side * 8, c - 9], [x0 + side * 6, c - 6], [x0, c - 5]]
  b.house(bot, y - 20, top, y, shade(HULL_GREY, 0.92), { top: DECK_DARK })
  b.house(top, y, top, y + 3.2, GREY, { top: false, bottom: false })
  fine.rail(top.slice(1, 5).map(([x, z]) => [x, y + 3.2, z]), { h: 1.6, bars: 1, gap: 6 })
  b.at(e + side * 4.5, y, -f, side > 0 ? -90 : 90, () => MOUNTS[kind](b), 1)
}

/** Weapon mounts, facing -Z in their own frame. Feet. */
export const MOUNTS = {
  ciws(b) {
    const grey = GREY
    b.tube([0, 0, 0], [0, 2.5, 0], 3.4, 3.2, 12, grey)
    b.box(0, 4.4, 0.6, 4.4, 4, 5.4, grey)
    b.tube([0, 5.2, -2], [0, 6, -8], 0.55, 0.4, 7, BLACK)
    b.box(0, 5, -2, 1.7, 2.2, 3.4, shade(grey, 0.6))
    // The white drum with the domed top that everyone calls R2-D2.
    b.tube([0, 6.4, 1], [0, 12, 1], 2.2, 2.2, 14, WHITE)
    b.ball([0, 12, 1], 2.2, 14, WHITE)
  },
  ram(b) {
    b.tube([0, 0, 0], [0, 3, 0], 2.6, 2.2, 12, GREY)
    for (const s of [-1, 1]) b.box(s * 3, 5, 0, 0.8, 5, 3.4, GREY)
    b.house([[-2.5, -5.5], [2.5, -5.5], [2.5, 4], [-2.5, 4]], 4.4, [[-2.5, -5.5], [2.5, -5.5], [2.5, 4], [-2.5, 4]], 9.4, LAUNCHER)
    b.box(0, 6.9, -5.6, 4.4, 4.4, 0.2, BLACK)
  },
  sparrow(b) {
    b.tube([0, 0, 0], [0, 3.4, 0], 2.8, 2.4, 12, GREY)
    b.box(0, 5, 0.6, 3, 4, 4, GREY)
    for (const s of [-1, 1]) {
      b.box(s * 4, 6.4, 0, 4.6, 5.4, 12.5, LAUNCHER)
      b.box(s * 4, 6.4, -6.35, 4, 4.8, 0.2, shade(GREY, 0.45))
      b.box(s * 4, 6.4, -6.5, 0.3, 4.9, 0.2, WHITE)
      b.box(s * 4, 6.4, -6.5, 4.1, 0.3, 0.2, WHITE)
    }
  },
}

function buildLsoPlatform(b, fine, net) {
  const { aft, fwd, up } = LSO_PLATFORM
  const e = (f) => deckEdgeFt(f, -1)
  const W = 13
  b.house([[e(aft) + 1, -aft], [e(fwd) + 1, -fwd], [e(fwd) - W, -fwd], [e(aft) - W, -aft]], up - 1.2, [[e(aft) + 1, -aft], [e(fwd) + 1, -fwd], [e(fwd) - W, -fwd], [e(aft) - W, -aft]], up, GREY, { top: DECK_DARK })
  for (const f of [aft + 4, (aft + fwd) / 2, fwd - 4]) b.tube([e(f) - W + 2, up - 1, -f], [e(f) + 7, up - 13, -f], 0.5, 0.5, 5, shade(GREY, 0.5), false)
  // The canvas wind screen, forward of them, and the console they stand at.
  const z = -fwd + 2
  const [s0, s1] = [e(fwd) + 0.5, e(fwd) - W + 1]
  for (let k = 0; k <= 4; k++) {
    const x = s0 + ((s1 - s0) * k) / 4
    fine.bar([x, up, z], [x, up + 7.4, z - 1.8], 0.14, GREY)
    fine.bar([x, up, z - 4], [x, up + 5, z - 1.2], 0.1, GREY)
  }
  b.sheet([s0, up + 0.6, z], [s1, up + 0.6, z], [s1, up + 7.4, z - 1.8], [s0, up + 7.4, z - 1.8], paint(0x2c3134, 0.2))
  b.box(e(fwd) - 5, up + 2, z + 4, 5, 4, 2, paint(0x3a4043, 0.2))
  b.box(e(fwd) - 5, up + 4.4, z + 3.4, 4.6, 1.2, 1.4, BLACK)
  // Escape net outboard and aft: the way off, if a pass goes wrong.
  const N = [[e(aft) - W, -aft], [e(fwd) - W, -fwd]]
  net.quad([N[0][0], up, N[0][1]], [N[1][0], up, N[1][1]], [N[1][0] - 9, up - 4, N[1][1]], [N[0][0] - 9, up - 4, N[0][1]], [0.1, 0.1, 0.1, 0], [0, 0, 7, 1.5])
  fine.bar([N[0][0] - 9, up - 4, N[0][1]], [N[1][0] - 9, up - 4, N[1][1]], 0.16, GREY)
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    const x = N[0][0] + (N[1][0] - N[0][0]) * k
    const zz = N[0][1] + (N[1][1] - N[0][1]) * k
    fine.bar([x, up, zz], [x - 9, up - 4, zz], 0.14, GREY)
  }
}
