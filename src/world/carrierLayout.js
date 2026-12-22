import { CARRIER } from '../config/constants.js'
import { DECK_OUTLINE } from './deckOutline.js'
import { DEG } from '../util/units.js'

/**
 * Where the big things on the ship are.
 *
 * The model, the deck paint and the tower camera all have to agree about this:
 * an elevator is a hole in the hull, a seam in the paint and a slab of steel,
 * and the island is both a shape to draw and the thing that must never be
 * between the tower camera and the aeroplane. So it is written down once, with
 * no rendering in it, where `npm test` can check it.
 *
 * SHIP frame, feet: +fwd toward the bow, +stbd to starboard, up from the deck.
 */

/** Deck frame (feet) -> ship frame (feet). */
export function deckToShip(x, y) {
  const c = Math.cos(CARRIER.ANGLE_DEG * DEG)
  const s = Math.sin(CARRIER.ANGLE_DEG * DEG)
  return {
    fwd: CARRIER.RAMP_SHIP_X_FT + x * c + y * s,
    stbd: CARRIER.RAMP_SHIP_Y_FT - x * s + y * c,
  }
}

/** Where the deck edge is at this station, on one side: -1 port, +1 starboard. */
export function deckEdgeFt(fwd, side) {
  let best = -Infinity
  const n = DECK_OUTLINE.length
  for (let i = 0; i < n; i++) {
    const [s1, f1] = DECK_OUTLINE[i]
    const [s2, f2] = DECK_OUTLINE[(i + 1) % n]
    if ((f1 - fwd) * (f2 - fwd) > 0) continue
    if (Math.abs(f2 - f1) < 1e-6) {
      best = Math.max(best, s1 * side, s2 * side)
      continue
    }
    best = Math.max(best, (s1 + ((s2 - s1) * (fwd - f1)) / (f2 - f1)) * side)
  }
  return best === -Infinity ? null : best * side
}

/**
 * Deck-edge elevators. `inner` is the inboard edge of the platform; outboard it
 * runs to the deck edge. Three to starboard and one on the port quarter.
 */
export const ELEVATORS = [
  { name: '1', side: 1, aft: 225, fwd: 310, inner: 38 },
  { name: '2', side: 1, aft: 18, fwd: 103, inner: 38 },
  { name: '3', side: 1, aft: -334, fwd: -249, inner: 51 },
  { name: '4', side: -1, aft: -349, fwd: -272, inner: -50 },
]

/** Catapult tracks, ship frame, aft end first. The JBD lies behind the aft end. */
const waist = (x0, y0, x1, y1) => {
  const a = deckToShip(x0, y0)
  const b = deckToShip(x1, y1)
  return { aft: [a.fwd, a.stbd], fwd: [b.fwd, b.stbd] }
}
export const CATAPULTS = [
  { name: '1', aft: [214, 30], fwd: [534, 19], jbdUp: true },
  { name: '2', aft: [204, -40], fwd: [530, -13], jbdUp: false },
  { name: '3', ...waist(388, -25, 728, -13), jbdUp: false },
  { name: '4', ...waist(404, -58, 742, -36), jbdUp: false },
]

/**
 * The island, as solid blocks: [port, stbd, bottom, top, aft, fwd].
 *
 * Aft of midships, as it is on a Nimitz, and hard against the starboard edge —
 * clear of the landing area by the margin the foul line asks for.
 */
export const ISLAND_BLOCKS = [
  [52, 83, 0, 27, -216, -92],
  [53, 82, 27, 53, -210, -96],
  [47, 87, 53, 64, -170, -84],
  [46, 88, 64, 76, -160, -82],
  [44, 82, 53, 76, -204, -160],
  [58, 80, 76, 92, -152, -112],
  [60, 80, 76, 100, -204, -176],
]

/** Mast, as a column: stbd, fwd, radius, top. */
export const ISLAND_MAST = { stbd: 69, fwd: -163, radius: 5, top: 178 }

/* ------------------------------------------------------------------ *
 *  The tower camera                                                   *
 * ------------------------------------------------------------------ */

/**
 * Two places to stand, because no one place on an island sees all round it.
 *
 * `gallery` is outside the glass at the after corner of primary flight control:
 * the whole deck, the groove and the downwind, with nothing in front of it.
 * `bridgeRoof` is on the starboard forward corner of the pilot house roof, for
 * the few seconds of the initial when the jet is on the island's blind side.
 */
export const TOWER_VANTAGES = {
  gallery: { fwd: -209.5, stbd: 37.2, up: 70 },
  bridgeRoof: { fwd: -81, stbd: 89, up: 88 },
}

/** Does the straight line between two ship-frame points pass through the island? */
export function islandBlocks(a, b) {
  return ISLAND_BLOCKS.some(([p, s, lo, hi, aft, fwd]) => {
    let t0 = 0
    let t1 = 1
    for (const [from, to, min, max] of [
      [a.stbd, b.stbd, p, s],
      [a.up, b.up, lo, hi],
      [a.fwd, b.fwd, aft, fwd],
    ]) {
      const d = to - from
      if (Math.abs(d) < 1e-9) {
        if (from < min || from > max) return false
        continue
      }
      const u = (min - from) / d
      const v = (max - from) / d
      t0 = Math.max(t0, Math.min(u, v))
      t1 = Math.min(t1, Math.max(u, v))
      if (t0 > t1) return false
    }
    return true
  })
}

/** Which vantage to use for something at this ship-frame point. */
export function towerVantage(target) {
  return islandBlocks(TOWER_VANTAGES.gallery, target) ? 'bridgeRoof' : 'gallery'
}

/** Where the LSO stands, and his eye. The deck is at zero. */
export const LSO_PLATFORM = { aft: -396, fwd: -354, up: -1.2 }
export const LSO_EYE = { fwd: -378, stbd: -79, up: 6.2 }
/** Where he moves to once the jet is aboard, clear of the screen and the lens. */
export const LSO_ROLLOUT_EYE = { fwd: -346, stbd: -50, up: 6.2 }

/**
 * The crash crane, parked behind the island with its boom laid aft.
 *
 * Fore and aft and not athwartships: the boom is thirty-four feet long, and
 * swung inboard it hangs over the landing area.
 */
export const CRASH_CRANE = { fwd: -231, stbd: 67, headingDeg: 180, halfWidth: 6.4, tail: 13, boom: 31 }
