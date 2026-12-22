#!/usr/bin/env node
/**
 * Flight deck and task group tests.
 *
 *   node scripts/test-deck.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * Parked aircraft look like scenery and are not. The angled deck is the
 * landing area and it has to be CLEAR — an aeroplane, a tractor or a person
 * inside that strip is a foul deck, and a foul deck is a wave-off. So a
 * parked Tomcat with a wingtip over the foul line is not a cosmetic slip in a
 * trainer whose entire subject is carrier procedure.
 *
 * It is also invisible. From every camera angle in this simulator a jet parked
 * six feet inside the landing area looks exactly like one parked six feet
 * outside it, and two of the nine spots originally written here were foul —
 * one by five feet and one by twenty-three. The angled deck runs aft AND
 * outboard across the hull, so the further aft you park to starboard the
 * closer the landing area creeps toward you, and eyeballing it from a plan
 * view gets it wrong every time.
 */

import {
  DECK_SPOTS,
  PARKED_HALF_SPAN_FT,
  clearanceFt,
  isClearOfLandingArea,
  shipToDeck,
} from '../src/world/deckSpots.js'
import { CATAPULTS, CRASH_CRANE, ELEVATORS, ISLAND_BLOCKS } from '../src/world/carrierLayout.js'
import { isOnFlightDeck } from '../src/world/deckOutline.js'
import { ESCORTS, distanceFromGrooveFt } from '../src/world/taskGroup.js'
import { CARRIER, PATTERN } from '../src/config/constants.js'
import { NM_TO_FT } from '../src/util/units.js'
import {
  CASE1_MIN_CEILING_FT,
  cirrusField,
  cumulusField,
  lowestBaseFt,
  nearestCloudM,
} from '../src/world/cloudField.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

/* ------------------------------------------------------------------ */

console.log('\n--- the frame conversion the whole check rests on ---')
{
  // The ramp is the origin of the deck frame, so it must convert to (0, 0).
  const ramp = shipToDeck(CARRIER.RAMP_SHIP_X_FT, CARRIER.RAMP_SHIP_Y_FT)
  truthy(
    Math.abs(ramp.x) < 0.01 && Math.abs(ramp.y) < 0.01,
    `the ramp is the deck-frame origin (${ramp.x.toFixed(2)}, ${ramp.y.toFixed(2)})`,
  )

  // A point straight up the angled deck from the ramp must have zero lateral
  // offset. If the sign of the deck angle were wrong this is where it shows.
  const th = (CARRIER.ANGLE_DEG * Math.PI) / 180
  const up = shipToDeck(
    CARRIER.RAMP_SHIP_X_FT + 700 * Math.cos(th),
    CARRIER.RAMP_SHIP_Y_FT - 700 * Math.sin(th),
  )
  truthy(
    Math.abs(up.y) < 1 && Math.abs(up.x - 700) < 1,
    `700 ft up the angled deck is (${up.x.toFixed(0)}, ${up.y.toFixed(0)}) in the deck frame`,
  )

  // And the angled deck really does run to PORT: a point forward along it is
  // further to port than the ramp is.
  truthy(
    CARRIER.RAMP_SHIP_Y_FT - 700 * Math.sin(th) < CARRIER.RAMP_SHIP_Y_FT,
    'the landing area runs forward-and-to-port, as an angled deck does',
  )
}

console.log('\n--- every parked aircraft is clear of the landing area ---')
{
  let tightest = Infinity
  let tightestName = ''
  for (const spot of DECK_SPOTS) {
    const c = clearanceFt(spot.x, spot.y, PARKED_HALF_SPAN_FT)
    if (c < tightest) {
      tightest = c
      tightestName = spot.name
    }
    if (c < 0) bad(`"${spot.name}" is FOUL — ${Math.abs(c).toFixed(0)} ft inside the landing area`)
  }
  if (tightest >= 0) {
    ok(`all ${DECK_SPOTS.length} spots clear the foul line`)
    console.log(`  tightest: "${tightestName}" with ${tightest.toFixed(0)} ft of wingtip clearance`)
  }

  // Ten feet, not zero. A wingtip exactly on the line is not clear of it, and
  // the deck crew who has to walk between them would agree.
  truthy(tightest >= 10, `and by a workable margin (${tightest.toFixed(0)} ft, want 10+)`)
}

console.log('\n--- the spots are on the ship at all ---')
{
  for (const spot of DECK_SPOTS) {
    const onHull =
      spot.x > -CARRIER.HULL_LENGTH_FT / 2 &&
      spot.x < CARRIER.HULL_LENGTH_FT / 2 &&
      spot.y > -CARRIER.DECK_WIDTH_FT / 2 &&
      spot.y < CARRIER.DECK_WIDTH_FT / 2
    if (!onHull) bad(`"${spot.name}" at (${spot.x}, ${spot.y}) is over the side`)
  }
  ok(`all ${DECK_SPOTS.length} spots are on the flight deck`)

  // Parking is forward and outboard. Nothing should be parked to port of the
  // centreline aft of midships, because that is where the landing area is.
  const wrongSide = DECK_SPOTS.filter((s) => s.x < 0 && s.y < 0)
  truthy(wrongSide.length === 0, 'nothing is parked on the port quarter, where the wires are')
}

console.log('\n--- the ship itself keeps off the landing area ---')
{
  // The island was once drawn round two parked aeroplanes. Nothing overlaps
  // anything now, and nothing solid at deck level is inside the foul line.
  for (const [p, st, lo, , a, f] of ISLAND_BLOCKS) {
    // A fin is 16 ft tall; above that the galleries may overhang.
    if (lo > 20) continue
    const c = Math.min(...[a, f].flatMap((x) => [clearanceFt(x, p), clearanceFt(x, st)]))
    truthy(c > 0, `the island stands clear of the landing area (${c.toFixed(0)} ft)`)
  }
  const [p, st, , , a, f] = ISLAND_BLOCKS[0]
  const hit = DECK_SPOTS.filter((s) => s.x > a - PARKED_HALF_SPAN_FT && s.x < f + PARKED_HALF_SPAN_FT && s.y > p - PARKED_HALF_SPAN_FT && s.y < st + PARKED_HALF_SPAN_FT)
  truthy(hit.length === 0, `and no aeroplane is parked inside it${hit.length ? `: ${hit.map((s) => s.name)}` : ''}`)

  // The crane's boom hung twelve feet over the foul line until this was here.
  {
    const { fwd, stbd, halfWidth, tail, boom, headingDeg } = CRASH_CRANE
    truthy(headingDeg === 180, 'the crash crane lies fore and aft')
    const corners = [fwd + tail, fwd - tail, fwd - boom].flatMap((x) => [clearanceFt(x, stbd - halfWidth), clearanceFt(x, stbd + halfWidth)])
    truthy(Math.min(...corners) > 5, `and neither it nor its boom fouls the landing area (${Math.min(...corners).toFixed(0)} ft)`)
    truthy(fwd + tail < a, 'and it is not parked in the island')
    truthy([fwd + tail, fwd - boom].every((x) => isOnFlightDeck(x, stbd + halfWidth)), 'and it is all on the ship')
  }

  for (const cat of CATAPULTS) {
    const [x, y] = cat.aft
    truthy(isOnFlightDeck(x, y) && isOnFlightDeck(...cat.fwd), `catapult ${cat.name} is on the ship`)
    if (!cat.jbdUp) continue
    const c = Math.min(clearanceFt(x - 45, y - 18), clearanceFt(x - 45, y + 18))
    truthy(c > 10, `its blast deflector is raised and clear of the landing area (${c.toFixed(0)} ft)`)
  }
  for (const e of ELEVATORS) truthy(e.fwd - e.aft > 70 && Math.sign(e.inner) === e.side, `elevator ${e.name} is on its own side`)
}

console.log('\n--- the foul-line check can actually fail ---')
{
  // A guard that cannot fire is not a guard. The centreline of the landing
  // area, 300 ft up the deck, is the most foul place on the ship.
  const th = (CARRIER.ANGLE_DEG * Math.PI) / 180
  const middleX = CARRIER.RAMP_SHIP_X_FT + 300 * Math.cos(th)
  const middleY = CARRIER.RAMP_SHIP_Y_FT - 300 * Math.sin(th)
  const c = clearanceFt(middleX, middleY, PARKED_HALF_SPAN_FT)
  truthy(c < 0, `dead centre of the landing area reads foul by ${Math.abs(c).toFixed(0)} ft`)
  truthy(!isClearOfLandingArea(middleX, middleY, PARKED_HALF_SPAN_FT), 'and is refused')

  // A tractor parked a hundred feet to starboard of that is fine.
  truthy(
    isClearOfLandingArea(middleX, middleY + 130, PARKED_HALF_SPAN_FT),
    'a hundred and thirty feet to starboard of it is not',
  )
}

console.log('\n--- the screen is where a screen goes ---')
{
  for (const escort of ESCORTS) {
    const rangeNm = Math.hypot(escort.x, escort.y) / NM_TO_FT
    const d = distanceFromGrooveFt(escort, CARRIER.ANGLE_DEG, CARRIER.RAMP_SHIP_X_FT, CARRIER.RAMP_SHIP_Y_FT)
    console.log(
      `  ${escort.name}: ${rangeNm.toFixed(2)} nm from the carrier, ` +
        `${(d.across / NM_TO_FT).toFixed(2)} nm off the extended centreline`,
    )

    // Close enough to be part of the same formation, far enough to be safe.
    truthy(rangeNm > 0.8 && rangeNm < 4, `${escort.name} keeps a plausible station`)

    // And nowhere near the approach. A ship under the groove is the one place
    // it must never be.
    const underTheApproach = d.alongDeck < 0 && d.across < 1500
    truthy(!underTheApproach, `${escort.name} is clear of the extended centreline`)
  }

  const guard = ESCORTS.find((e) => e.kind === 'destroyer')
  truthy(!!guard, 'there is a plane guard')
  truthy(guard.x < 0, 'and it is astern of the carrier, where a plane guard sits')

  // It must also not be sitting on the downwind, which is 1.2 nm to port.
  const downwindFt = PATTERN.DOWNWIND_ABEAM_DISTANCE_NM * NM_TO_FT
  truthy(
    Math.abs(Math.abs(guard.y) - downwindFt) > 1500,
    `and not parked under the downwind (${Math.abs(guard.y).toFixed(0)} ft to port ` +
      `vs the downwind at ${downwindFt.toFixed(0)} ft)`,
  )
}

console.log('\n--- the sky is a CASE 1 sky ---')
{
  const cu = cumulusField()
  const lowest = lowestBaseFt(cu)
  console.log(`  ${cu.length} cumulus, lowest base ${lowest.toFixed(0)} ft`)

  // This is the one cloud property that is not decoration. CASE 1 requires a
  // ceiling of 3,000 ft; below that the recovery this trainer teaches is not
  // the recovery you would be flying. The first version had bases at 271 ft,
  // because a sprite's position is its CENTRE and half its height hangs below.
  truthy(
    lowest >= CASE1_MIN_CEILING_FT,
    `the ceiling clears the CASE 1 minimum (${lowest.toFixed(0)} ft, need ${CASE1_MIN_CEILING_FT})`,
  )

  // And not absurdly high either — a base at 20,000 ft is an empty sky with a
  // technicality in it.
  truthy(lowest < 6000, `and is still low enough to see (${lowest.toFixed(0)} ft)`)

  // Something has to be overhead. An even areal scatter puts the nearest of
  // twenty clumps about six kilometres out — seven degrees above the horizon,
  // which from the break looks like a ring of cloud round a bare dome.
  const nearest = nearestCloudM(cu)
  const elevationDeg = (Math.atan2(CASE1_MIN_CEILING_FT * 0.3048, nearest) * 180) / Math.PI
  truthy(
    elevationDeg > 25,
    `there is cloud overhead, not just on the horizon ` +
      `(nearest at ${(nearest / 1000).toFixed(1)} km, ${elevationDeg.toFixed(0)}° up)`,
  )

  // Deterministic. Two calls must give the same sky, or recentring the field
  // between frames would reshuffle the weather.
  const again = cumulusField()
  truthy(
    again.length === cu.length && Math.abs(again[0].x - cu[0].x) < 1e-9,
    'the field is deterministic',
  )

  // The cirrus is above the cumulus tops, not tangled in them.
  const tops = Math.max(...cu.map((p) => p.y + p.h / 2))
  const cirrusLow = Math.min(...cirrusField().map((p) => p.y - p.h / 2))
  truthy(
    cirrusLow > tops,
    `the cirrus sits above the cumulus tops (${(cirrusLow / 0.3048).toFixed(0)} ft ` +
      `vs ${(tops / 0.3048).toFixed(0)} ft)`,
  )
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall deck checks passed\n')
process.exit(fails ? 1 : 0)
