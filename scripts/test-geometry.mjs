#!/usr/bin/env node
/**
 * Carrier geometry tests.
 *
 *   node scripts/test-geometry.mjs      (after npm install)
 *
 * Everything a recovery is judged on is geometry: which way the deck points,
 * where the ramp is, what a centred ball means, whether the hook is over a
 * wire. None of it needs a renderer or a physics engine, so all of it can be
 * checked here — which matters, because a sign error in the deck frame is
 * invisible in a screenshot and fatal in a grade.
 *
 * Requires the real three.js from node_modules for its Vector3/Quaternion.
 */

import { Carrier } from '../src/world/Carrier.js'
import { RailsFlight } from '../src/rails/RailsFlight.js'
import { hookTipLocal, EYE_LOCAL, MAIN_GEAR_DROP_M } from '../src/scene/F14Model.js'
import { CARRIER, TARGET_TOUCHDOWN_FT, AIRCRAFT, PATTERN } from '../src/config/constants.js'
import { DEG, RAD, FT_TO_M } from '../src/util/units.js'
import { Vector3 } from 'three'

let fails=0
const near=(a,b,tol,msg)=>{const ok=Math.abs(a-b)<=tol; if(!ok){fails++;console.log(`  FAIL ${msg}: got ${a.toFixed(4)}, want ${b.toFixed(4)} (+-${tol})`)}else console.log(`  ok   ${msg} = ${a.toFixed(3)}`)}
const truthy=(v,msg)=>{if(!v){fails++;console.log(`  FAIL ${msg}`)}else console.log(`  ok   ${msg}`)}

console.log('\n--- carrier basis ---')
const c = new Carrier()
c.headingDeg = 0; c._recomputeBasis(); c._updateVelocity()
near(c.forwardWorld.x, 0, 1e-9, 'heading 000 forward.x (east)')
near(c.forwardWorld.z, -1, 1e-9, 'heading 000 forward.z (should be -1 = north)')
near(c.deckHeadingDeg, 351, 1e-6, 'deck heading with ship on 000')

c.headingDeg = 90; c._recomputeBasis()
near(c.forwardWorld.x, 1, 1e-9, 'heading 090 forward.x')
near(c.forwardWorld.z, 0, 1e-9, 'heading 090 forward.z')
near(c._stbd.x, 0, 1e-9, 'heading 090 starboard.x')
near(c._stbd.z, 1, 1e-9, 'heading 090 starboard.z (south)')

console.log('\n--- deck frame round trip ---')
c.headingDeg = CARRIER.BASE_COURSE_DEG; c._recomputeBasis(); c._updateVelocity()
for (const [x,y,z] of [[236,0,0],[-3000,25,180],[760,-40,3]]) {
  const w = c.deckToWorld(x,y,z)
  const d = c.worldToDeck(w)
  near(d.x, x, 0.02, `round trip x=${x}`)
  near(d.y, y, 0.02, `round trip y=${y}`)
  near(d.z, z, 0.02, `round trip z=${z}`)
}
const rampDeck = c.worldToDeck(c.rampWorld)
near(rampDeck.x,0,0.01,'ramp is deck-frame origin x')
near(rampDeck.y,0,0.01,'ramp is deck-frame origin y')

console.log('\n--- landing area fits on the deck ---')
const fwdEnd = c.worldToShip(c.deckToWorld(CARRIER.LANDING_AREA_LENGTH_FT, 0, 0))
console.log(`  landing area forward end, ship frame: fwd=${fwdEnd.x.toFixed(0)} stbd=${fwdEnd.y.toFixed(0)}`)
truthy(Math.abs(fwdEnd.y) < CARRIER.DECK_WIDTH_FT/2, 'forward end inside the deck width')
truthy(Math.abs(fwdEnd.x) < CARRIER.HULL_LENGTH_FT/2, 'forward end inside the deck length')
const wire3 = c.worldToShip(c.deckToWorld(TARGET_TOUCHDOWN_FT, 0, 0))
console.log(`  3 wire, ship frame: fwd=${wire3.x.toFixed(0)} stbd=${wire3.y.toFixed(0)}`)

console.log('\n--- approach geometry ---')
// Put the eye exactly on the ideal glidepath 3000 ft from touchdown.
const range = 3000
const idealZ = AIRCRAFT.HOOK_TO_EYE_FT + range*Math.tan(CARRIER.GLIDESLOPE_DEG*DEG)
const onPath = c.deckToWorld(TARGET_TOUCHDOWN_FT - range, 0, idealZ)
const vel = new Vector3(0,0,0)
let a = c.approachGeometry(onPath, vel)
near(a.ballNorm, 0, 1e-6, 'centred ball on the ideal path')
near(a.lineupFt, 0, 0.01, 'lineup zero on centreline')
near(a.toTouchdownFt, range, 0.02, 'distance to touchdown')
console.log(`  eye height above deck at ${range} ft: ${idealZ.toFixed(0)} ft`)

// 30 ft high at 3000 ft => atan(30/3000)=0.573 deg => ball = 0.573/0.7
a = c.approachGeometry(c.deckToWorld(TARGET_TOUCHDOWN_FT-range, 0, idealZ+30), vel)
near(a.glideErrorDeg, Math.atan2(30,range)*RAD, 1e-6, 'glide error 30 ft high')
near(a.ballNorm, Math.atan2(30,range)*RAD/CARRIER.BALL_FULL_SCALE_DEG, 1e-6, 'ball norm 30 ft high')
truthy(a.ballNorm>0, 'high is a positive ball')

// One ball width low near the ramp
a = c.approachGeometry(c.deckToWorld(TARGET_TOUCHDOWN_FT-800, 0, AIRCRAFT.HOOK_TO_EYE_FT+800*Math.tan(3.5*DEG)-10), vel)
truthy(a.ballNorm<0, 'low is a negative ball')
console.log(`  10 ft low at 800 ft to touchdown -> ball ${a.ballNorm.toFixed(2)}`)

// Lineup sign
a = c.approachGeometry(c.deckToWorld(TARGET_TOUCHDOWN_FT-1500, 20, idealZ), vel)
truthy(a.lineupFt>0, 'right of centreline is positive lineup')

console.log('\n--- closure uses ship-relative velocity ---')
// Aircraft flying down the deck at the same speed as the ship => zero closure.
const shipVel = c.velocity.clone()
a = c.approachGeometry(onPath, shipVel)
near(a.closureFps, 0, 1e-6, 'matching ship velocity gives zero closure')

console.log('\n--- deck footprint ---')
truthy(c.isOverDeck(c.deckToWorld(TARGET_TOUCHDOWN_FT,0,0)), '3 wire is over the deck')
truthy(c.isOverDeck(c.shipToWorld(0,0,0)), 'midships is over the deck')
truthy(!c.isOverDeck(c.deckToWorld(-2000,0,0)), 'astern of the ramp is not over the deck')
truthy(!c.isOverDeck(c.shipToWorld(0,400,0)), '400 ft to starboard is not over the deck')

console.log('\n--- groove heading (crab) ---')
const gh = c.grooveHeadingDeg(134)
console.log(`  deck heading ${c.deckHeadingDeg.toFixed(1)}, groove heading ${gh.toFixed(1)}`)
truthy(gh > c.deckHeadingDeg && gh < c.deckHeadingDeg + 8, 'crab is a few degrees right of the deck')

console.log('\n--- wind over deck ---')
const wod = c.windOverDeck()
console.log(`  ${wod.totalKts.toFixed(1)} kts total, ${wod.axialKts.toFixed(1)} axial, ${wod.crossKts.toFixed(1)} cross, ${wod.angleDeg.toFixed(1)} deg off the bow`)
truthy(wod.axialKts > 20, 'at least 20 kts down the deck')

console.log('\n--- hook geometry ---')
const tip = hookTipLocal(1)
console.log(`  hook tip fully down: y=${tip.y.toFixed(2)} z=${tip.z.toFixed(2)} m`)
truthy(tip.y < -2.4 && tip.y > -2.9, 'hook point sits just below the wheels')
const stowed = hookTipLocal(0)
truthy(stowed.y > tip.y, 'stowed hook is higher than extended')
console.log(`  eye local: ${EYE_LOCAL.y.toFixed(2)} m up, ${(-EYE_LOCAL.z).toFixed(2)} m fwd of origin`)
// Hook-to-eye is measured at APPROACH ATTITUDE, not statically: on speed the
// jet carries about 7 degrees of pitch, which swings the hook further below
// the eye than the static offset suggests.
{
  const theta = 7 * DEG
  const dy = tip.y - EYE_LOCAL.y
  const dz = tip.z - EYE_LOCAL.z
  const verticalFt = -(dy * Math.cos(theta) - dz * Math.sin(theta)) / FT_TO_M
  near(verticalFt, AIRCRAFT.HOOK_TO_EYE_FT, 1.0, 'hook-to-eye on speed matches the constant')
}


console.log('\n--- the aeroplane sits on its wheels, not in the deck ---')
{
  // The glidepath is flown in reference-point altitude, so the trainer needs
  // to know how far the wheels hang below the reference point. Get it wrong
  // and the jet parks with its wheels underneath the flight deck, which looks
  // exactly like a rendering bug and is really a units mistake.
  const dropFt = MAIN_GEAR_DROP_M / FT_TO_M
  console.log(`  mains hang ${MAIN_GEAR_DROP_M.toFixed(2)} m (${dropFt.toFixed(2)} ft) below the reference point`)
  near(AIRCRAFT.GEAR_STATIC_HEIGHT_FT, dropFt, 0.15, 'GEAR_STATIC_HEIGHT_FT matches the model geometry')

  // And it has to be BELOW the height the hook touches at, or the aeroplane
  // rises after landing.
  truthy(
    AIRCRAFT.GEAR_STATIC_HEIGHT_FT < AIRCRAFT.HOOK_TO_EYE_FT - AIRCRAFT.EYE_ABOVE_ORIGIN_FT,
    'and is below the reference-point height at hook contact, so the jet settles rather than rises',
  )
}

console.log('\n--- start-in-the-groove preset ---')
// "Practise just the last twenty seconds" has to put the pilot's EYE exactly
// on the ball, derived the same way approachGeometry derives it. Getting this
// wrong starts every practice run half a ball off, and banks a deviation
// before the pilot has touched anything.
{
  const rails = new RailsFlight(c)
  rails.reset('GROOVE')
  const g = rails.approach()
  console.log(`  groove start: ${rails.altFt.toFixed(0)} ft at ${(PATTERN.GROOVE_LENGTH_NM).toFixed(2)} nm`)
  near(g.ballNorm, 0, 0.05, 'groove preset starts on a centred ball')
  near(g.lineupFt, 0, 0.5, 'groove preset starts on centreline')

  // And the eye offset constant must match the actual model geometry at the
  // 7 degrees of pitch the jet carries on speed.
  const theta = 7 * DEG
  const modelled = (EYE_LOCAL.y * Math.cos(theta) + (-EYE_LOCAL.z) * Math.sin(theta)) / FT_TO_M
  near(modelled, AIRCRAFT.EYE_ABOVE_ORIGIN_FT, 0.3, 'EYE_ABOVE_ORIGIN_FT matches EYE_LOCAL')

  // Hook clearance over the ramp when on the ball is the classic number.
  const atRamp = c.deckToWorld(0, 0, AIRCRAFT.HOOK_TO_EYE_FT + TARGET_TOUCHDOWN_FT * Math.tan(CARRIER.GLIDESLOPE_DEG * DEG))
  const gr = c.approachGeometry(atRamp, new Vector3())
  const hookOverRamp = gr.deck.z - AIRCRAFT.HOOK_TO_EYE_FT
  console.log(`  hook clearance over the round-down, on the ball: ${hookOverRamp.toFixed(1)} ft`)
  truthy(hookOverRamp > 10 && hookOverRamp < 22, 'hook clears the ramp by 10-22 ft on glideslope')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall geometry checks passed\n')
process.exit(fails?1:0)
