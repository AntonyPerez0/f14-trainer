#!/usr/bin/env node
/**
 * On-rails pattern tests.
 *
 *   node scripts/test-rails.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * The aeroplane flies itself, which means nobody is going to notice it flying
 * badly. A hand-flown simulator tells you immediately when the numbers are
 * wrong — you cannot land. Here a pattern that rolls out half a mile off the
 * centreline, or arrives at the ramp forty feet high, or gives you a six
 * second groove, will still complete every single time and look broadly
 * plausible in a screenshot.
 *
 * So the pattern is flown here, end to end, and measured against the numbers a
 * CASE 1 is actually defined by: 800 feet at the initial, 600 on the downwind,
 * an abeam distance between 1.1 and 1.5 miles, bank no steeper than 30 in the
 * approach turn, a groove of 15 to 18 seconds, and the hook arriving on the
 * three wire on the centreline.
 *
 * Every one of those was wrong at some point while this was being built.
 */

import * as THREE from 'three'

import { Carrier } from '../src/world/Carrier.js'
import { RailsFlight } from '../src/rails/RailsFlight.js'
import { LEG_IDS } from '../src/rails/legs.js'
import { onSpeedKtas, solveAlphaDeg, aoaUnits } from '../src/rails/aero.js'
import { CARRIER, PATTERN, AIRCRAFT } from '../src/config/constants.js'
import { NM_TO_FT } from '../src/util/units.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))
const within = (v, lo, hi, m, unit = '') =>
  v >= lo && v <= hi
    ? ok(`${m}: ${v.toFixed(1)}${unit} (want ${lo}-${hi}${unit})`)
    : bad(`${m}: ${v.toFixed(1)}${unit} (want ${lo}-${hi}${unit})`)

const DT = 1 / 120

/** Fly the whole pattern with an obedient pilot and record everything. */
function flyIt({ startLeg = 'INITIAL', maxSeconds = 400 } = {}) {
  const carrier = new Carrier()
  const rails = new RailsFlight(carrier)
  rails.reset(startLeg)

  const legs = []
  const samples = []
  let lastLeg = null
  let maxBank = 0
  let maxBankInTurn = 0
  let grooveStartToTD = null
  let abeamShipY = null

  for (let i = 0; i < maxSeconds / DT; i++) {
    carrier.update(DT)
    rails.step(DT)

    const id = rails.leg.id
    if (id !== lastLeg) {
      legs.push({
        id,
        t: rails.time,
        altFt: rails.altFt,
        ktas: rails.ktas,
        shipX: rails.nav.ship.x,
        shipY: rails.nav.ship.y,
        deckY: rails.nav.deck.y,
        toTouchdownFt: rails.nav.toTouchdownFt,
      })
      if (id === 'APPROACH_TURN') abeamShipY = rails.nav.ship.y
      if (id === 'GROOVE') grooveStartToTD = rails.nav.toTouchdownFt
      lastLeg = id
    }

    maxBank = Math.max(maxBank, Math.abs(rails.bankDeg))
    if (id === 'APPROACH_TURN') maxBankInTurn = Math.max(maxBankInTurn, Math.abs(rails.bankDeg))

    samples.push({
      leg: id,
      t: rails.time,
      altFt: rails.altFt,
      ktas: rails.ktas,
      bank: rails.bankDeg,
      aoa: rails.state.aoaUnits,
      pitch: rails.state.pitchDeg,
      deckY: rails.nav.deck.y,
      toTD: rails.nav.toTouchdownFt,
      sweep: rails.sweepDeg,
      grooveErr: rails.nav.grooveHeadingErrorDeg,
      ball:
        id === 'GROOVE' || id === 'APPROACH_TURN' ? rails.approach().ballNorm : null,
    })

    if (rails.isComplete) break
  }

  return { rails, carrier, legs, samples, maxBank, maxBankInTurn, grooveStartToTD, abeamShipY }
}

/* ------------------------------------------------------------------ */

console.log('\n--- the maths library underneath is sane ---')
{
  // Not paranoia. Every number below is built on three.js quaternions, and a
  // wrong one does not throw — it produces a pattern that flies, completes and
  // traps, with the pilot's eye somewhere inside the fuselage. That exact
  // failure cost an afternoon here: the "up" vector came out pointing at the
  // sea, the eye was placed below the aircraft instead of above it, and every
  // approach read a constant ten feet low all the way to the ramp while every
  // other check passed.
  //
  // A jet at 232 degrees with 7.8 of pitch has its canopy pointing very nearly
  // straight up. If that is not what comes back, nothing further is meaningful.
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler((7.8 * Math.PI) / 180, (-232 * Math.PI) / 180, 0, 'YXZ'),
  )
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q)

  truthy(up.y > 0.98, `body up points up (y = ${up.y.toFixed(4)}, want cos 7.8 deg = 0.9908)`)
  truthy(
    Math.abs(fwd.y - Math.sin((7.8 * Math.PI) / 180)) < 0.01,
    `nose is 7.8 degrees above the horizon (y = ${fwd.y.toFixed(4)})`,
  )
  // Heading 232 is west-south-west: mostly -X (west) and mostly +Z (south).
  truthy(fwd.x < -0.7 && fwd.z > 0.5, `and pointing 232 (${fwd.x.toFixed(2)}, ${fwd.z.toFixed(2)})`)
}

console.log('\n--- the whole pattern, flown end to end ---')
const run = flyIt()
{
  console.log(
    '  ' +
      run.legs
        .map((l) => `${l.id} @${l.t.toFixed(0)}s ${l.altFt.toFixed(0)}ft ${l.ktas.toFixed(0)}kt`)
        .join('\n  '),
  )
  const visited = run.legs.map((l) => l.id)
  for (const id of LEG_IDS) {
    truthy(visited.includes(id), `reached ${id}`)
  }
  truthy(
    visited.join() === LEG_IDS.join(),
    'and reached them in the documented order, each exactly once',
  )
  within(run.rails.time, 100, 260, 'a whole pass takes', ' s')
}

console.log('\n--- the gates a CASE 1 is defined by ---')
{
  const at = (id) => run.legs.find((l) => l.id === id)

  within(at('BREAK').altFt, 750, 850, 'break altitude', ' ft')
  within(at('BREAK').ktas, 330, 370, 'break speed', ' kt')

  // The break happens at the bow, not over the ramp.
  within(at('BREAK').shipX, CARRIER.HULL_LENGTH_FT / 2 - 60, CARRIER.HULL_LENGTH_FT / 2 + 120,
    'break point, feet forward of midships', ' ft')

  within(at('APPROACH_TURN').altFt, 550, 680, 'altitude at the abeam', ' ft')
  const abeamNm = Math.abs(run.abeamShipY) / NM_TO_FT
  within(abeamNm, 1.1, 1.5, 'abeam distance', ' nm')

  // On speed at the abeam, which is the whole point of the break.
  const onSpeed = onSpeedKtas()
  within(at('APPROACH_TURN').ktas, onSpeed - 8, onSpeed + 12, 'speed at the abeam', ' kt')

  within(run.maxBankInTurn, 15, 30, 'steepest bank in the approach turn', ' deg')
  within(run.maxBank, 45, 70, 'steepest bank anywhere (the break)', ' deg')
}

console.log('\n--- the groove ---')
{
  // The book's own 15 to 18, with nothing shaved off it.
  //
  // This used to be 13 to 19, with a paragraph explaining that NAVAIR's abeam
  // distance and NAVAIR's groove time were mutually incompatible and the abeam
  // had to win. That was true of the pattern as it was tuned, and false in
  // general: abeam distance, bank angle and the point where the turn hands over
  // to the lineup capture are three knobs on one problem, and tuning them one
  // at a time finds a corner of the space rather than the answer.
  // `scripts/sweep.mjs` flies all of it and finds 213 combinations in 960 that
  // satisfy every published limit at once. The cost is 500 ft of abeam
  // distance — see config/constants.js for why that is the cheapest of the four
  // errors on offer.
  within(run.rails.grooveTimeS, PATTERN.GROOVE_TIME_MIN_S, PATTERN.GROOVE_TIME_MAX_S,
    'groove time', ' s')

  // "Wings level, centreline" is the first line of the groove card, so it has to
  // be true when the card comes up and not half a mile later. It used to start a
  // hundred feet left of the line, still turning.
  const start = run.samples.find((s) => s.leg === 'GROOVE')
  truthy(Math.abs(start.deckY) < 25, `starts on the centreline (${start.deckY.toFixed(0)} ft)`)
  truthy(Math.abs(start.bank) < 5, `with the wings level (${start.bank.toFixed(1)} deg)`)
  truthy(Math.abs(start.grooveErr) < 3, `and the nose on the line (${start.grooveErr.toFixed(1)} deg)`)
  const off = Math.max(...run.samples.filter((s) => s.leg === 'GROOVE').map((s) => Math.abs(s.deckY)))
  truthy(off < 25, `and never leaves it (worst ${off.toFixed(0)} ft)`)
  within(run.grooveStartToTD ?? 0, 2000, 3600, 'wings level at', ' ft to touchdown')

  // Everything inside 100 ft of the touchdown point is excluded. The ball and
  // the lineup angle are both ratios with range on the bottom, so as range
  // goes to zero they go to infinity — the last few frames of any pass report
  // a pegged ball and an 80 degree lineup error no matter how perfect it was.
  // That is arithmetic, not flying.
  const groove = run.samples.filter((s) => s.leg === 'GROOVE' && s.toTD > 100)
  const worstBall = groove.reduce((a, s) => Math.max(a, Math.abs(s.ball ?? 0)), 0)

  // A third of a ball, not zero.
  //
  // Zero was the old number and it was achievable because the air was perfectly
  // still — the aeroplane flew a mathematical curve, which is the one thing a
  // real one never does and the single biggest reason the pattern looked like a
  // model on a wire. There is light turbulence now, and it moves the ball,
  // because that is what turbulence is for.
  //
  // What has to stay true is that it never becomes YOUR problem: a third of a
  // ball is a visible deviation being visibly corrected, and it is a long way
  // inside the wave-off gates at 1.15 high and 0.95 low. The promise the
  // trainer makes is that the approach is flown for you, not that the air is
  // dead.
  truthy(worstBall < 0.35, `the ball stays well inside the lens (worst ${worstBall.toFixed(2)})`)
  // And it does move, or the turbulence is not doing its job.
  truthy(worstBall > 0.04, `and it is not glassy either (worst ${worstBall.toFixed(2)})`)

  // Lineup is measured as an ANGLE, not as feet. A hundred feet of offset half
  // a mile out is two degrees and entirely normal; the same hundred feet at
  // the ramp is in the catwalk. Testing raw feet across the whole groove would
  // fail a perfectly flown approach for being off centreline at the start of
  // it, which is what an approach turn ends like.
  // Angle out at range, feet in close: the two measures swap over because the
  // ratio degenerates. Ten feet off centreline is nothing at the ramp and
  // reads as five degrees; a hundred feet at half a mile reads as two degrees
  // and is a real correction. Testing each where it means something is not
  // moving the goalposts, it is measuring the right quantity.
  const wide = groove.filter((s) => s.toTD > 500)
  const worstAngle = wide.reduce(
    (a, s) => Math.max(a, Math.abs(Math.atan2(s.deckY, s.toTD) * (180 / Math.PI))),
    0,
  )
  truthy(worstAngle < 3.5, `lineup correction stays gentle outside 500 ft (worst ${worstAngle.toFixed(2)} deg)`)

  const inClose = groove.filter((s) => s.toTD < 1000)
  const worstClose = inClose.reduce((a, s) => Math.max(a, Math.abs(s.deckY)), 0)
  truthy(worstClose < 20, `and inside 20 ft of centreline in close (worst ${worstClose.toFixed(0)} ft)`)

  const onSpeedUnits = groove.map((s) => s.aoa)
  const worstAoA = onSpeedUnits.reduce(
    (a, u) => Math.max(a, Math.abs(u - AIRCRAFT.ONSPEED_AOA_UNITS)),
    0,
  )
  truthy(worstAoA < 1.2, `on speed all the way down (worst ${worstAoA.toFixed(2)} units off)`)
}

console.log('\n--- NAVAIR 01-F14AAP-1 fig 8-3, point by point ---')
{
  // The carrier landing pattern chart gives altitudes and ranges at named
  // points. This is the direct check that the trainer flies THAT pattern
  // rather than one that merely resembles it — every figure below is quoted
  // from the chart, and every one of them was wrong at some stage.
  const book = (label, got, lo, hi, unit = '') =>
    got >= lo && got <= hi
      ? ok(`${label}: ${got.toFixed(0)}${unit} (book ${lo}-${hi}${unit})`)
      : bad(`${label}: ${got.toFixed(0)}${unit} (book ${lo}-${hi}${unit})`)

  const breakSamples = run.samples.filter((s) => s.leg === 'BREAK')
  const breakLo = Math.min(...breakSamples.map((s) => s.altFt))
  const breakHi = Math.max(...breakSamples.map((s) => s.altFt))
  // "LEVEL turn at 800 feet". It used to descend to 600 in the break, because
  // the downwind was too short to do it there — which was solving my problem
  // rather than flying the chart.
  truthy(
    breakHi - breakLo < 25,
    `the break is level (${breakLo.toFixed(0)}-${breakHi.toFixed(0)} ft across the turn)`,
  )
  book('break altitude', (breakLo + breakHi) / 2, 780, 820, ' ft')

  const abeam = run.legs.find((l) => l.id === 'APPROACH_TURN')
  book('abeam altitude', abeam.altFt, 570, 630, ' ft')
  book('abeam distance', Math.abs(run.abeamShipY) / NM_TO_FT, 1.0, 1.25, ' nm')

  // "90 degree position, indexer doughnut, 450 to 500 feet"
  const turn = run.samples.filter((s) => s.leg === 'APPROACH_TURN')
  const ninety = turn.reduce((best, s) =>
    Math.abs(Math.abs(s.grooveErr ?? 999) - 90) < Math.abs(Math.abs(best.grooveErr ?? 999) - 90) ? s : best,
  )
  book('altitude at the 90', ninety.altFt, 440, 510, ' ft')
  truthy(
    Math.abs(ninety.aoa - AIRCRAFT.ONSPEED_AOA_UNITS) < 0.6,
    `on the doughnut at the 90 (${ninety.aoa.toFixed(1)} units)`,
  )

  // "Intercept glide slope at approximately 3/4 mile, 360 feet, on-speed."
  // Both halves of that are the same fact — on a 3.5 degree slope an eye at
  // 360 ft IS 4,580 ft from the touchdown point — so agreeing with one and not
  // the other would mean the deck geometry disagreed with NAVAIR's.
  //
  // ON THE WAY IN. Range is not monotonic through the approach turn — the
  // aeroplane swings out to about a mile near the 90 and only then closes — so
  // it passes three quarters of a mile TWICE, once outbound with 130 degrees
  // still to turn and once inbound in the groove. Picking whichever sample
  // happens to be numerically nearest found the outbound crossing and reported
  // the aeroplane 200 ft high at the intercept, which is a statement about the
  // half of the turn that has not happened yet.
  const atThreeQuarters = run.samples
    .filter((s) => s.leg === 'APPROACH_TURN' || s.leg === 'GROOVE')
    .filter((s) => s.toTD > 0 && Math.abs(s.grooveErr ?? 999) < 60)
    .reduce((best, s) =>
      Math.abs(s.toTD - PATTERN.GLIDESLOPE_INTERCEPT_FT) < Math.abs(best.toTD - PATTERN.GLIDESLOPE_INTERCEPT_FT)
        ? s
        : best,
    )
  book('altitude at 3/4 mile', atThreeQuarters.altFt, 335, 385, ' ft')
  truthy(
    Math.abs(atThreeQuarters.ball ?? 9) < 0.25,
    `and on the glide slope there (ball ${(atThreeQuarters.ball ?? 0).toFixed(2)})`,
  )
  truthy(
    Math.abs(atThreeQuarters.aoa - AIRCRAFT.ONSPEED_AOA_UNITS) < 0.6,
    `on-speed indexer indication (${atThreeQuarters.aoa.toFixed(1)} units)`,
  )

  // Above the glide slope before that, which is what makes it an INTERCEPT.
  //
  // Framed by turn angle rather than by range, because range is not monotonic
  // through the turn: the aeroplane swings AWAY from the touchdown point for
  // the first half and back toward it for the second, so it passes any given
  // range twice with a completely different ball each time. The first version
  // of this check windowed on range, found nothing at all in the window, and
  // failed for a reason that had nothing to do with the aeroplane.
  const beforeTheNinety = turn.filter((s) => Math.abs(s.grooveErr) > 95 && s.toTD > 3000)
  truthy(
    beforeTheNinety.length > 0 && beforeTheNinety.every((s) => (s.ball ?? 0) > 0.5),
    `and above it beforehand — the ball is high through the 90 (${beforeTheNinety.length} samples, ` +
      `lowest ${Math.min(...beforeTheNinety.map((s) => s.ball ?? 0)).toFixed(2)})`,
  )

  // "Wing sweep 68 degrees" inbound, "wing sweep 20 degrees" with the gear.
  const initial = run.samples.filter((s) => s.leg === 'INITIAL')
  truthy(initial[0].sweep > 60, `wings aft at the initial (${initial[0].sweep.toFixed(0)} deg)`)
  const downwind = run.samples.filter((s) => s.leg === 'DOWNWIND')
  truthy(
    downwind.every((s) => s.sweep < 21),
    `and forward at 20 by the downwind (${downwind[0].sweep.toFixed(0)} deg)`,
  )
}

console.log('\n--- the trap ---')
{
  const td = run.rails.touchdown
  truthy(!!td, 'the aeroplane actually arrived')
  console.log(
    `  touchdown ${td.x.toFixed(0)} ft up the angled deck, ` +
      `${td.y.toFixed(1)} ft off centreline, ${td.z.toFixed(1)} ft of reference-point height`,
  )
  within(Math.abs(td.y), 0, 20, 'lineup at touchdown', ' ft')
  truthy(run.rails.wire === CARRIER.TARGET_WIRE, `caught the ${CARRIER.TARGET_WIRE} wire`)

  // The hook, not the wheels, is what lands. On speed the jet carries 10.5
  // degrees, which puts the reference point about ten feet up when the hook is
  // on the deck. If this reads near zero the glidepath is being flown to the
  // wrong point and every pass is a ramp strike waiting to happen.
  within(td.z, 7, 14, 'reference point above the deck at hook contact', ' ft')
}

console.log('\n--- arriving on the deck, and staying on it ---')
{
  // Two failures that only show up on screen, both at the moment of the trap.
  //
  // The first is a snap: the glidepath is flown in reference-point altitude
  // and puts the origin 10.6 ft up when the hook touches, because the jet is
  // ten degrees nose high. Assigning the parked height the next frame dropped
  // the whole aeroplane 2.9 m in one 8 ms step — a hard thump through the deck
  // from every camera, and the wheels buried in the steel for the rollout.
  //
  // The second is a drift: once stopped, an aeroplane with no velocity is not
  // stationary relative to a carrier making 30 knots. Without a ship-velocity
  // term the deck steams out from under you at fifty feet a second, and by the
  // time you have read the debrief you are hovering over open water.
  let worstJumpFt = 0
  let lastAlt = null
  const carrier = new Carrier()
  const rails = new RailsFlight(carrier)
  const deckTrack = []

  for (let i = 0; i < 260 / DT; i++) {
    carrier.update(DT)
    rails.step(DT)
    if (lastAlt != null && rails.leg.onDeck) {
      worstJumpFt = Math.max(worstJumpFt, Math.abs(rails.altFt - lastAlt))
    }
    lastAlt = rails.altFt
    if (rails.isComplete) deckTrack.push({ ...rails.nav.deck, t: rails.time })
    if (deckTrack.length > 30 / DT) break
  }

  truthy(worstJumpFt < 0.35, `no altitude snap onto the deck (worst step ${worstJumpFt.toFixed(2)} ft)`)

  const settled = rails.altFt - CARRIER.DECK_HEIGHT_FT
  within(settled, AIRCRAFT.GEAR_STATIC_HEIGHT_FT - 0.4, AIRCRAFT.GEAR_STATIC_HEIGHT_FT + 0.4,
    'parked reference-point height above the deck', ' ft')

  const first = deckTrack[0]
  const last = deckTrack[deckTrack.length - 1]
  console.log(
    `  ${(last.t - first.t).toFixed(0)} s after stopping: moved ` +
      `${(last.x - first.x).toFixed(1)} ft along the deck, ${(last.y - first.y).toFixed(1)} ft across it`,
  )
  truthy(Math.abs(last.x - first.x) < 25, 'stays put fore and aft while the ship steams on')
  truthy(Math.abs(last.y - first.y) < 12, 'and does not slide off the port edge')
  truthy(Math.abs(last.y) < 55, `finishes inside the landing area (${last.y.toFixed(0)} ft off centre)`)

  // And it is the right way up.
  //
  // Flight path angle is asin(sink / speed). A stopped aeroplane has no speed
  // — the integrator floors it at 1 ft/s to keep the turn rate finite — so a
  // residual 140 fpm of sink left in the vertical channel became asin(-2.3/1),
  // which clamps to asin(-1). The parked Tomcat pitched ninety degrees nose
  // down and stood on its radome in the middle of the flight deck, with the
  // altitude, the heading and the wire all perfectly correct.
  truthy(Math.abs(rails.state.pitchDeg) < 1.5, `parked pitch is level (${rails.state.pitchDeg.toFixed(2)} deg)`)
  truthy(Math.abs(rails.state.rollDeg) < 1.5, `and wings level (${rails.state.rollDeg.toFixed(2)} deg)`)
  truthy(Math.abs(rails.vsFpm) < 1, `with no residual sink (${rails.vsFpm.toFixed(1)} fpm)`)
  truthy(rails.state.up.y > 0.999, `canopy pointing at the sky (up.y ${rails.state.up.y.toFixed(4)})`)
}

console.log('\n--- the attitude is solved, not scripted ---')
{
  // Angle of attack has to come out of the lift equation, which means it must
  // rise in the bank and with weight. A scripted attitude would not.
  const level = solveAlphaDeg({ ktas: onSpeedKtas(), flapNorm: 1, nz: 1 })
  const banked = solveAlphaDeg({ ktas: onSpeedKtas(), flapNorm: 1, nz: 1 / Math.cos((23 * Math.PI) / 180) })
  truthy(banked > level + 0.5, `alpha rises in a 23 degree bank (${level.toFixed(1)} -> ${banked.toFixed(1)} deg)`)

  const heavy = solveAlphaDeg({ ktas: onSpeedKtas(), weightLbs: 54000, flapNorm: 1 })
  truthy(heavy > level + 0.5, `and with weight (${level.toFixed(1)} -> ${heavy.toFixed(1)} deg at 54,000 lb)`)

  const clean = solveAlphaDeg({ ktas: onSpeedKtas(), flapNorm: 0 })
  truthy(clean > level + 5, 'and a great deal without the flaps, which is what flaps are for')

  within(aoaUnits(level), 14.5, 15.5, 'on speed reads', ' units')

  // Pitch attitude in the groove. Published F-14 figure is 9 to 11 degrees
  // nose up on speed, and it is what you see over the nose.
  const groovePitch = run.samples.filter((s) => s.leg === 'GROOVE').map((s) => s.pitch)
  const avg = groovePitch.reduce((a, b) => a + b, 0) / groovePitch.length
  within(avg, 5.5, 9.5, 'average pitch attitude in the groove', ' deg')
}

console.log('\n--- the aerodynamics reads the pilot, not the schedule ---')
{
  // A pilot who never lowers the flaps must not be shown a lit on-speed
  // doughnut. If the alpha solve reads the leg's flap schedule instead of the
  // handle, it does exactly that, and contradicts the trainer's own reason for
  // asking you to lower them.
  const carrier = new Carrier()
  let flap = 0
  const rails = new RailsFlight(carrier, () => true, { flapSource: () => flap })
  rails.reset('GROOVE')
  rails.step(DT)
  const clean = rails.state.aoaUnits
  flap = 1
  rails.step(DT)
  const dirty = rails.state.aoaUnits

  console.log(`  same speed, flaps up ${clean.toFixed(1)} units, flaps down ${dirty.toFixed(1)} units`)
  truthy(clean > dirty + 5, 'flaps up reads a long way slow at approach speed')
  within(dirty, 14.5, 15.5, 'flaps down reads on speed', ' units')
  truthy(rails.state.flapNorm === 1, 'and the state agrees with what the solve used')
}

console.log('\n--- starting in the groove is the same groove ---')
{
  const short = flyIt({ startLeg: 'GROOVE', maxSeconds: 120 })
  truthy(short.rails.wire === CARRIER.TARGET_WIRE, 'the practice-the-groove start still traps on the 3 wire')
  const first = short.samples[0]
  truthy(Math.abs(first.ball ?? 0) < 0.05, `and starts on a centred ball (${(first.ball ?? 0).toFixed(3)})`)
  within(short.rails.grooveTimeS, 20, 34, 'a slightly longer groove, being placed at 3/4 mile', ' s')
}

console.log('\n--- the pattern is the same at any frame rate ---')
{
  // The whole reason for a fixed timestep. If the pattern depended on the
  // display, two people would be graded against different aeroplanes.
  const coarse = (() => {
    const carrier = new Carrier()
    const rails = new RailsFlight(carrier)
    const dt = 1 / 30
    for (let i = 0; i < 400 / dt; i++) {
      carrier.update(dt)
      rails.step(dt)
      if (rails.isComplete) break
    }
    return rails
  })()

  const dx = Math.abs(coarse.touchdown.x - run.rails.touchdown.x)
  const dy = Math.abs(coarse.touchdown.y - run.rails.touchdown.y)
  truthy(dx < 40 && dy < 25, `a quarter of the step rate lands within ${dx.toFixed(0)} x ${dy.toFixed(0)} ft`)
  truthy(coarse.wire === run.rails.wire, 'and on the same wire')
}

console.log('\n--- constants that have to agree with each other ---')
{
  // The abeam distance is solved from the turn geometry. If someone edits one
  // without the other, the turn stops rolling out on the centreline — and the
  // capture controller will paper over it just well enough to be missed.
  const bank = 23
  const v = onSpeedKtas(undefined, 500, 1 / Math.cos((bank * Math.PI) / 180)) / 0.5924838
  const r = (v * v) / (32.174 * Math.tan((bank * Math.PI) / 180))
  const impliedAbeamNm = (2 * r) / NM_TO_FT
  console.log(`  a ${bank} degree turn on speed has radius ${r.toFixed(0)} ft, so 180 degrees moves ${impliedAbeamNm.toFixed(2)} nm`)
  truthy(
    Math.abs(impliedAbeamNm - PATTERN.DOWNWIND_ABEAM_DISTANCE_NM) < 0.25,
    `and the configured abeam distance (${PATTERN.DOWNWIND_ABEAM_DISTANCE_NM} nm) is within a quarter mile of it`,
  )

  truthy(
    CARRIER.SPEED_KTS >= 25,
    `the ship makes ${CARRIER.SPEED_KTS} knots — every one of them is groove length`,
  )
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall rails checks passed\n')
process.exit(fails ? 1 : 0)
