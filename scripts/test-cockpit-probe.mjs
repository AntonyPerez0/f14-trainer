#!/usr/bin/env node
/**
 * Cockpit-finding tests.
 *
 *   node scripts/test-cockpit-probe.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * The camera goes wherever the design eye is, and the design eye was placed at
 * "about 28% of the way back from the nose" — which sounds obviously right and
 * is obviously wrong on a Tomcat. A Tomcat has two cockpits. 28% of 19.1 m is
 * 5.35 m aft of the nose, and that is the bulkhead and canopy bow BETWEEN the
 * pilot and the RIO. The camera sat inside solid structure.
 *
 * From the outside that failure is invisible; from the inside it looks like a
 * broken model rather than a misplaced camera, which is the worst kind of bug
 * because it sends you looking in the wrong place.
 *
 * So the seats are measured from the geometry, and the measurement is driven
 * here with a synthetic two-seat fuselage whose answer is known — including
 * the trap that broke the first version: an avionics bay in the nose is also a
 * hollow near the centreline, sitting directly in front of the pilot.
 */

import { cavityAt, findCockpits, seatEyeY } from '../src/scene/cockpitProbe.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))
const near = (got, want, tol, m) =>
  Math.abs(got - want) <= tol ? ok(`${m} = ${got.toFixed(2)}`) : bad(`${m}: ${got.toFixed(2)}, want ${want} +/- ${tol}`)

/**
 * A two-seat fighter as a point cloud, nose at -Z.
 *
 * Deliberately SOLID rather than a surface shell. A real model's cross-section
 * has geometry at many heights — skin, formers, equipment, floor — so the only
 * genuine vertical gap near the centreline is the volume a person sits in.
 * Building this as a hollow tube instead put a metre of empty space between the
 * fuselage top and the canopy at every station, and every station read as a
 * cockpit.
 */
function buildTwoSeater({ lengthM = 19.1, noseZ = -11.0, withAvionicsBay = true, hollow = false } = {}) {
  const pts = []
  const seats = [
    { from: 3.4, to: 5.2 }, // pilot
    { from: 5.9, to: 7.6 }, // RIO
  ]
  const bay = { from: 1.4, to: 3.0 }

  for (let m = 0; m <= lengthM; m += 0.15) {
    const z = noseZ + m
    const inSeat = !hollow && seats.some((s) => m >= s.from && m <= s.to)
    const inBay = !hollow && withAvionicsBay && m >= bay.from && m <= bay.to

    // Canopy line: low over the radome, high over both cockpits, tapering into
    // the spine aft so there is no false gap behind them.
    const canopy =
      m < 2.6 ? 0.5 + m * 0.4 : m < 8.2 ? 1.55 : Math.max(0.7, 1.55 - (m - 8.2) * 0.4)

    for (let x = -0.9; x <= 0.9; x += 0.15) {
      for (let y = -1.1; y <= canopy; y += 0.1) {
        // Outside the fuselage ellipse, only the canopy/spine is present.
        const inBody = (x / 0.9) ** 2 + (y / 0.72) ** 2 <= 1
        const inCanopy = y > 0.6 && y <= canopy && Math.abs(x) < 0.55
        const inFloor = y < -0.7 && Math.abs(x) < 0.7
        if (!inBody && !inCanopy && !inFloor) continue

        // The cavities: open volume where the crew and the avionics live.
        if (inSeat && y > -0.45 && y < 0.45 && Math.abs(x) < 0.5) continue
        if (inBay && y > -0.4 && y < 0.5 && Math.abs(x) < 0.4) continue

        pts.push(x, y, z)
      }
    }
  }

  // Fins, more than a metre taller than any canopy. Comparing station heights
  // against the model's GLOBAL maximum rejects every cockpit on the aeroplane,
  // which is exactly what the first version of the canopy test did.
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 24; i++) {
      const h = (i / 24) * 2.8
      pts.push(side * 1.2, h, noseZ + 15.5 + (i / 24) * 1.2)
    }
  }

  return pts
}

/* ------------------------------------------------------------------ */

const NOSE_Z = -11.0
const LENGTH = 19.1
const model = buildTwoSeater({ noseZ: NOSE_Z, lengthM: LENGTH })

console.log('\n--- one station at a time ---')
{
  const inSeat = cavityAt(model, NOSE_Z + 4.3)
  truthy(inSeat.ok, `the pilot's station reads open (gap ${inSeat.gapM?.toFixed(2)} m)`)

  const between = cavityAt(model, NOSE_Z + 5.55)
  truthy(!between.ok, 'the bulkhead between the seats reads solid')

  const tail = cavityAt(model, NOSE_Z + 12)
  truthy(!tail.ok, 'so does the fuselage aft of the cockpits')
}

console.log('\n--- both seats, found from the geometry ---')
const found = findCockpits(model, { noseZ: NOSE_Z, lengthM: LENGTH })
{
  truthy(found.ok, 'found something')
  truthy(found.seats.length === 2, `found exactly two cockpits (got ${found.seats.length})`)

  if (found.seats.length === 2) {
    const [pilot, rio] = found.seats
    console.log(
      `  pilot ${pilot.aftOfNoseM.toFixed(2)} m aft (${(pilot.fraction * 100).toFixed(1)}%), ` +
        `RIO ${rio.aftOfNoseM.toFixed(2)} m aft (${(rio.fraction * 100).toFixed(1)}%)`,
    )
    near(pilot.aftOfNoseM, 4.3, 0.8, "the pilot's seat station, m aft of the nose")
    near(rio.aftOfNoseM, 6.75, 0.8, "the RIO's seat station")
    truthy(pilot.aftOfNoseM < rio.aftOfNoseM, 'and the pilot is in front, which is the one we want')
  }
}

console.log('\n--- the traps ---')
{
  // The avionics bay is a hollow near the centreline directly in front of the
  // pilot. Counting it moves the "front seat" a metre and a half forward and
  // puts the camera in the radar.
  const withBay = findCockpits(buildTwoSeater({ noseZ: NOSE_Z, withAvionicsBay: true }), {
    noseZ: NOSE_Z,
    lengthM: LENGTH,
  })
  const withoutBay = findCockpits(buildTwoSeater({ noseZ: NOSE_Z, withAvionicsBay: false }), {
    noseZ: NOSE_Z,
    lengthM: LENGTH,
  })
  truthy(
    withBay.seats.length === withoutBay.seats.length,
    `the nose avionics bay is not mistaken for a cockpit (${withBay.seats.length} vs ${withoutBay.seats.length})`,
  )
  truthy(
    Math.abs(withBay.seats[0].aftOfNoseM - withoutBay.seats[0].aftOfNoseM) < 0.4,
    'and does not drag the front seat forward',
  )

  // The fins are more than a metre taller than the canopy. Comparing station
  // heights against the model's GLOBAL maximum rejects every cockpit there is.
  truthy(found.seats.length > 0, 'the fins do not cause every station to be rejected')
}

console.log('\n--- eye height in a found cockpit ---')
{
  const seat = found.seats[0]
  const eye = seatEyeY(seat)
  console.log(`  floor ${seat.floorY.toFixed(2)}, coaming ${seat.coamingY.toFixed(2)}, canopy ${seat.canopyY.toFixed(2)}`)
  truthy(eye > seat.coamingY, `the eye is above the coaming (${eye.toFixed(2)} > ${seat.coamingY.toFixed(2)})`)
  truthy(eye < seat.canopyY, 'and below the canopy — inside the cockpit, not in the glass')
  truthy(
    seat.canopyY - eye > 0.3 && seat.canopyY - eye < 0.9,
    `with a sensible amount of headroom (${(seat.canopyY - eye).toFixed(2)} m)`,
  )
}

console.log('\n--- an exterior-only model is refused, not guessed at ---')
{
  // A solid fuselage with no interior must not produce a confident wrong
  // answer. Better to fall back to the procedural cockpit than to put the
  // camera in a plausible-looking nowhere.
  const solid = buildTwoSeater({ noseZ: NOSE_Z, lengthM: LENGTH, hollow: true })
  const r = findCockpits(solid, { noseZ: NOSE_Z, lengthM: LENGTH })
  truthy(!r.ok, 'a solid fuselage yields no cockpit')

  truthy(!findCockpits([], { noseZ: 0, lengthM: 19.1 }).ok, 'and neither does nothing at all')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall cockpit-probe checks passed\n')
process.exit(fails ? 1 : 0)
