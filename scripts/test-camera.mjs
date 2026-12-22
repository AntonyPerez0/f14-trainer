#!/usr/bin/env node
/**
 * Camera tests: the pilot's head, and the six views' controls.
 *
 *   node scripts/test-camera.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * The cockpit view is the one you fly in, and until now its camera was welded
 * rigidly to the airframe: `camera.quaternion.copy(state.quaternion)`. That is
 * the line every simulator starts with and it is why simulator cockpit footage
 * never quite looks like the real thing — a head is on a neck, and it arrives
 * a fraction of a second after the aeroplane does.
 *
 * The lag is deliberately small, which makes it exactly the kind of code that
 * can be broken without anyone noticing: too stiff and it does nothing, too
 * soft and the cockpit swims, and either way it renders. The one that really
 * bites is heading wrap — damping 359 toward 1 the naive way whips the pilot's
 * head 358 degrees the wrong way, once per pattern, at the moment the aeroplane
 * rolls out of the break.
 */

import { CameraRig } from '../src/scene/CameraRig.js'
import {
  CONTROL,
  GLANCE,
  VIEW_SETUP,
  applyDrag,
  applyZoom,
  between,
  makeAllViewStates,
  makeGlance,
  orbitOffset,
  recentre,
  wrapPi,
} from '../src/scene/viewControl.js'
import { AIRCRAFT, CARRIER, COCKPIT, PATTERN, TARGET_TOUCHDOWN_FT } from '../src/config/constants.js'
import { PANEL, VIEW_EYE_M } from '../src/cockpit/pitLayout.js'
import {
  ISLAND_BLOCKS,
  LSO_EYE,
  LSO_PLATFORM,
  TOWER_VANTAGES,
  deckEdgeFt,
  deckToShip,
  islandBlocks,
  towerVantage,
} from '../src/world/carrierLayout.js'
import {
  HEAD_RATE,
  ROLL_FOLLOW,
  headSwayM,
  setHead,
  stepHead,
} from '../src/scene/headLag.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

const DT = 1 / 120
const head = () => ({ headingDeg: 0, pitchDeg: 0, rollDeg: 0 })

/* ------------------------------------------------------------------ */

console.log('\n--- the head follows, but not instantly ---')
{
  const h = setHead(head(), { headingDeg: 0, pitchDeg: 0, rollDeg: 0 })
  const craft = { headingDeg: 0, pitchDeg: 0, rollDeg: 60 }

  stepHead(h, craft, DT)
  truthy(
    Math.abs(h.rollDeg) < 60 * ROLL_FOLLOW * 0.2,
    `one frame into a 60 degree roll the head has barely moved (${h.rollDeg.toFixed(1)} deg)`,
  )

  // And it does get there. A lag that never converges is a camera adrift.
  for (let i = 0; i < 120 * 3; i++) stepHead(h, craft, DT)
  truthy(
    Math.abs(h.rollDeg - 60 * ROLL_FOLLOW) < 0.5,
    `three seconds later it has arrived (${h.rollDeg.toFixed(1)} of ${(60 * ROLL_FOLLOW).toFixed(1)} deg)`,
  )
}

console.log('\n--- how much lag, in milliseconds ---')
{
  // Quote the time constant rather than the rate, because milliseconds is the
  // unit anyone can form an opinion about. Much past 150 ms and the cockpit
  // starts to swim; below about 30 ms there is no point having the code.
  for (const [axis, rate] of Object.entries(HEAD_RATE)) {
    const ms = (1000 / rate).toFixed(0)
    truthy(rate >= 6 && rate <= 34, `${axis}: ${ms} ms of lag (want 30-170 ms)`)
  }
  truthy(
    HEAD_RATE.roll < HEAD_RATE.pitch,
    'and the neck resists roll more than pitch, as a neck does',
  )
}

console.log('\n--- heading takes the short way round ---')
{
  // The break rolls the aeroplane through north. If the head damps the long way
  // the view spins through a full circle at exactly that moment.
  const h = setHead(head(), { headingDeg: 359, pitchDeg: 0, rollDeg: 0 })
  const craft = { headingDeg: 1, pitchDeg: 0, rollDeg: 0 }

  let worst = 0
  for (let i = 0; i < 120; i++) {
    const before = h.headingDeg
    stepHead(h, craft, DT)
    // Per-step movement, measured the short way, must stay tiny.
    let d = Math.abs(h.headingDeg - before)
    if (d > 180) d = 360 - d
    worst = Math.max(worst, d)
  }
  truthy(worst < 1, `no whip through the wrap point (worst step ${worst.toFixed(3)} deg)`)
  const err = Math.abs(((h.headingDeg - 1 + 540) % 360) - 180)
  truthy(err < 0.5, `and it arrives on the new heading (${h.headingDeg.toFixed(2)} deg)`)
  truthy(
    h.headingDeg >= 0 && h.headingDeg < 360,
    `staying inside 0-360 (${h.headingDeg.toFixed(2)})`,
  )
}

console.log('\n--- the head is stable when the aeroplane is ---')
{
  // No self-excitation: a head model that oscillates around a steady airframe
  // is a camera with a wobble in it.
  const craft = { headingDeg: 231, pitchDeg: 7.8, rollDeg: -3 }
  const h = setHead(head(), craft)
  for (let i = 0; i < 120 * 5; i++) stepHead(h, craft, DT)
  truthy(
    Math.abs(h.pitchDeg - 7.8) < 0.01 && Math.abs(h.headingDeg - 231) < 0.01,
    'five seconds of steady flight leaves the head exactly where it started',
  )
}

console.log('\n--- a zero step does nothing ---')
{
  // The world freezes whenever the pattern is waiting for you, and dt is zero
  // for as long as that lasts. A head model that drifts, divides by dt or NaNs
  // on a frozen frame breaks the one view the trainer is meant to be used in.
  const craft = { headingDeg: 231, pitchDeg: 7.8, rollDeg: 20 }
  const h = setHead(head(), { headingDeg: 0, pitchDeg: 0, rollDeg: 0 })
  stepHead(h, craft, 0)
  truthy(
    h.headingDeg === 0 && h.pitchDeg === 0 && h.rollDeg === 0,
    'a held pattern does not move the pilot’s head',
  )
  stepHead(h, craft, DT)
  truthy(Number.isFinite(h.rollDeg), 'and it still works afterwards')
}

console.log('\n--- sway ---')
{
  truthy(headSwayM(0) === 0, 'wings steady, no sway')
  truthy(headSwayM(30) < 0 && headSwayM(-30) > 0, 'and it leans the opposite way to the roll')
  truthy(
    Math.abs(headSwayM(500)) <= 0.035,
    `bounded however hard the aeroplane rolls (${headSwayM(500).toFixed(3)} m)`,
  )
  // Centimetres. This is a motion cue, not a camera move.
  truthy(
    Math.abs(headSwayM(32)) < 0.05,
    `full pattern roll rate gives ${(headSwayM(32) * 100).toFixed(1)} cm of sway`,
  )
}

/* ================================================================== *
 *  VIEW CONTROLS                                                       *
 * ================================================================== */

console.log('\n--- every view can be moved ---')
{
  // The bug this replaces: mouse look worked in two views out of six, and in
  // the other four the handler ran, did nothing and said nothing. A
  // third-person camera you cannot move reads as broken, not as fixed.
  const views = makeAllViewStates()
  const keys = Object.keys(VIEW_SETUP)
  truthy(keys.length === 6, `six views defined (${keys.join(', ')})`)

  for (const key of keys) {
    const v = views[key]
    const yaw0 = v.yaw
    const pitch0 = v.pitch
    applyDrag(v, 60, 40)
    truthy(
      v.yaw !== yaw0 && v.pitch !== pitch0,
      `${key}: dragging moves it (yaw ${yaw0.toFixed(2)} -> ${v.yaw.toFixed(2)})`,
    )
  }

  for (const key of keys) {
    const v = views[key]
    const before = VIEW_SETUP[key].control === CONTROL.ORBITAL ? v.dist : v.fov
    applyZoom(v, -400)
    const after = VIEW_SETUP[key].control === CONTROL.ORBITAL ? v.dist : v.fov
    truthy(after !== before, `${key}: the wheel does something (${before.toFixed(1)} -> ${after.toFixed(1)})`)
  }
}

console.log('\n--- each view remembers where you left it ---')
{
  // Sharing one yaw across all six meant looking over your shoulder in the
  // cockpit silently swung the tower camera off the ship.
  const views = makeAllViewStates()
  applyDrag(views.cockpit, 200, 0)
  truthy(views.tower.yaw === 0, 'turning your head in the cockpit leaves the tower alone')
  truthy(views.chase.yaw === 0, 'and leaves the chase view alone')

  recentre(views.cockpit)
  truthy(views.cockpit.yaw === 0 && views.cockpit.pitch === VIEW_SETUP.cockpit.pitch, 'and Num 5 puts it back')

  // Recentring one view must not reset the others either.
  applyDrag(views.lso, 100, 0)
  recentre(views.tower)
  truthy(views.lso.yaw !== 0, 'recentring the tower does not recentre the LSO')
}

console.log('\n--- the dials are in the picture, and so is the ship ---')
{
  // The HUD has no airspeed and no altitude on it, because the aeroplane's does
  // not. So the two dials have to be in the frame, without touching anything.
  const DEG = Math.PI / 180
  const tilt = PANEL.tiltDeg * DEG
  /** Degrees below the nose of a point on the instrument panel, in its own mm. */
  const below = (xMm, yMm) => {
    const x = PANEL.origin[0] + xMm / 1000 - VIEW_EYE_M.x
    const y = PANEL.origin[1] + (yMm / 1000) * Math.cos(tilt) - VIEW_EYE_M.y
    const z = PANEL.origin[2] - (yMm / 1000) * Math.sin(tilt) - VIEW_EYE_M.z
    return Math.atan2(-y, Math.hypot(x, z)) / DEG
  }
  const aoaTop = below(-180, -12)
  const altimeterFoot = below(-175, -249 - 38)
  // Where the wheels are going to meet the deck, on speed and on the slope.
  const SHIP = 7.8 + CARRIER.GLIDESLOPE_DEG
  console.log(`  AoA tape from ${aoaTop.toFixed(1)}, altimeter down to ${altimeterFoot.toFixed(1)}, the deck at ${SHIP.toFixed(1)} deg below the nose`)

  const frame = (look) => [-look.pitch / DEG - look.fov / 2, -look.pitch / DEG + look.fov / 2]
  const out = makeAllViewStates().cockpit
  const [top, foot] = frame(out)
  truthy(foot > altimeterFoot, `looking out, the picture reaches ${foot.toFixed(0)} deg down: the whole altimeter`)
  truthy(Math.abs(SHIP + out.pitch / DEG) < 5, 'and the ship is in the middle of it')
  truthy(top < -15, `with ${(-top).toFixed(0)} deg of sky, for the break`)

  const down = makeGlance(out)
  const [gTop, gFoot] = frame(down)
  const middle = (aoaTop + altimeterFoot) / 2
  truthy(Math.abs(middle + down.pitch / DEG) < 6, 'a glance down puts them in the middle')
  truthy(gTop < SHIP - 6, 'and does not lose the ship off the top')
  // The big button on a phone has the last seventh of the screen.
  truthy(gFoot - 8 > altimeterFoot, 'nor the altimeter behind the big button')

  // The glance is its own look, so a drag while you are down there does not
  // move the place you come back to.
  const was = { ...out }
  applyDrag(down, 200, -90)
  applyZoom(down, -200)
  const back = between(out, down, 0)
  truthy(back.pitch === was.pitch && back.yaw === was.yaw && back.fov === was.fov, 'coming up again is exactly where you were')
  truthy(makeGlance({ ...out, fov: 36 }).fov === 36 && down.near === out.near, 'and a glance never zooms you out')
  truthy(between(out, makeGlance(out), 1).pitch === GLANCE.pitch, 'all the way down is all the way down')
}

console.log('\n--- a new pass starts with the head up ---')
{
  const rig = new CameraRig(16 / 9)
  rig.toggleGlance()
  rig._glanceK = 1
  rig.lookOut()
  truthy(!rig.glancing && rig._glanceK === 0, 'restart does not begin the initial looking at the gauges')
}

console.log('\n--- limits hold ---')
{
  const views = makeAllViewStates()
  // Drag a very long way in every view and nothing should end up absurd.
  for (const key of Object.keys(VIEW_SETUP)) {
    const v = views[key]
    for (let i = 0; i < 200; i++) applyDrag(v, 400, 400)
    for (let i = 0; i < 200; i++) applyZoom(v, 900)
    const s = VIEW_SETUP[key]
    const okPitch = v.pitch >= s.pitchRange[0] - 1e-9 && v.pitch <= s.pitchRange[1] + 1e-9
    truthy(okPitch, `${key}: pitch stays in range (${v.pitch.toFixed(2)})`)
    truthy(Number.isFinite(v.yaw) && Math.abs(v.yaw) <= Math.PI + 1e-9, `${key}: yaw stays bounded`)
    if (s.control === CONTROL.ORBITAL) {
      truthy(
        v.dist >= s.distRange[0] - 1e-9 && v.dist <= s.distRange[1] + 1e-9,
        `${key}: range stays in ${s.distRange.join('-')} m (${v.dist.toFixed(0)})`,
      )
    } else {
      truthy(
        v.fov >= s.fovRange[0] - 1e-9 && v.fov <= s.fovRange[1] + 1e-9,
        `${key}: field of view stays in ${s.fovRange.join('-')} deg (${v.fov.toFixed(0)})`,
      )
    }
  }
}

console.log('\n--- the chase camera sits behind the aeroplane ---')
{
  // Heading 0 is north, so the nose points at -Z and astern is +Z.
  const behind = orbitOffset(0, 0, 0, 16)
  truthy(
    Math.abs(behind.x) < 1e-9 && behind.z > 15,
    `heading north, the camera is astern (${behind.x.toFixed(2)}, ${behind.z.toFixed(2)})`,
  )

  // Heading 90 is east: the nose points at +X, so astern is -X.
  const east = orbitOffset(Math.PI / 2, 0, 0, 16)
  truthy(
    east.x < -15 && Math.abs(east.z) < 1e-6,
    `heading east, it follows round (${east.x.toFixed(2)}, ${east.z.toFixed(2)})`,
  )

  // It is the aeroplane's HEADING frame, so the default view is astern on any
  // heading — that is what stops the camera being left pointing at empty ocean
  // halfway through the break.
  for (const hdg of [0, 1, 2, 3, 4, 5, 6]) {
    const o = orbitOffset(hdg, 0, 0, 16)
    const nose = { x: Math.sin(hdg), z: -Math.cos(hdg) }
    const dot = (o.x * nose.x + o.z * nose.z) / 16
    if (dot > -0.999) bad(`at ${hdg} rad the camera is not astern (dot ${dot.toFixed(3)})`)
  }
  ok('and it is astern on every heading')

  // Pitch raises it, and range scales it.
  const high = orbitOffset(0, 0, 0.5, 16)
  truthy(high.y > 7, `pitching up lifts the camera (${high.y.toFixed(1)} m)`)
  const far = orbitOffset(0, 0, 0.2, 40)
  const near = orbitOffset(0, 0, 0.2, 10)
  truthy(
    Math.abs(Math.hypot(far.x, far.y, far.z) - 40) < 1e-6 &&
      Math.abs(Math.hypot(near.x, near.y, near.z) - 10) < 1e-6,
    'and the range is the range',
  )
}

console.log('\n--- yaw wrapping ---')
{
  // A free orbit can be wound round for as long as anyone likes; the stored
  // angle must not grow without bound.
  truthy(Math.abs(wrapPi(Math.PI * 6.25) - wrapPi(0.25 * Math.PI)) < 1e-9, 'three turns is no turns')
  truthy(wrapPi(-Math.PI * 3) <= Math.PI && wrapPi(-Math.PI * 3) >= -Math.PI, 'and it wraps negative too')
}

console.log('\n--- the near plane does not slice the cockpit ---')
{
  // A near plane is a PLANE, so it cuts geometry the instant you turn toward
  // it. Structure a foot from your shoulder is comfortably beyond a 0.28 m near
  // plane while you look ahead, and inside it the moment you look at it — which
  // is why parts of the aeroplane appeared to vanish only when the pilot moved
  // their head.
  const cockpit = VIEW_SETUP.cockpit.near
  truthy(cockpit <= 0.15, `the cockpit near plane is close (${cockpit} m)`)

  // The cockpit interior is about 1.2 m wide and 1.4 m tall in this model, so
  // the walls sit roughly 0.6 m away and the seat behind is closer still.
  // Anything the pilot can physically reach has to be in front of the plane.
  truthy(cockpit < 0.25, 'closer than anything in the cockpit the pilot can touch')

  // Not absurdly close either: near and far together set depth precision, and
  // the deck is a mile away down the groove.
  truthy(cockpit >= 0.05, `but not so close that the depth buffer suffers (${cockpit} m)`)

  // The external views pay nothing for this and should not: nothing is within
  // reach out there, so they push the near plane OUT and buy back precision.
  for (const key of ['chase', 'orbit', 'lso', 'plat', 'tower']) {
    truthy(
      VIEW_SETUP[key].near > cockpit,
      `${key} keeps a more distant near plane (${VIEW_SETUP[key].near} m)`,
    )
  }

  // The chase camera can be wound in to seven metres, so its near plane has to
  // clear the aeroplane's own length behind it.
  truthy(
    VIEW_SETUP.chase.near < VIEW_SETUP.chase.distRange[0] / 4,
    'and chase can still get close without clipping the jet',
  )
}

console.log('\n--- the pilot can see over the nose ---')
{
  // The seat offset is the number that decides whether you can see the deck
  // over the nose on the ball, which is the F-14's entire forward-view case.
  // Too low and you are looking at the glareshield; too high and your eyes are
  // in the canopy.
  const eyeY = COCKPIT.DESIGN_EYE_Y + COCKPIT.seatOffsetM[1]
  const headroom = COCKPIT.CANOPY_PEAK_Y - eyeY
  const aboveCoaming = eyeY - COCKPIT.COAMING_Y

  console.log(`  eye at ${eyeY.toFixed(2)} m: ${headroom.toFixed(2)} m under the canopy, ` +
    `${aboveCoaming.toFixed(2)} m over the coaming`)
  truthy(headroom > 0.2, `the pilot's eyes are not in the glass (${headroom.toFixed(2)} m)`)
  truthy(aboveCoaming > 0.2, `and are well over the glareshield (${aboveCoaming.toFixed(2)} m)`)

  // And enough to see over the nose on approach, where the jet carries nearly
  // eight degrees of nose-up and the coaming rises by exactly that much.
  const APPROACH_PITCH_DEG = 7.8
  const EYE_TO_COAMING_M = 0.95
  const depressionDeg = (Math.atan2(aboveCoaming, EYE_TO_COAMING_M) * 180) / Math.PI
  truthy(
    depressionDeg > APPROACH_PITCH_DEG,
    `the deck is visible over the nose on speed ` +
      `(${depressionDeg.toFixed(1)} deg of look-down vs ${APPROACH_PITCH_DEG} deg of pitch)`,
  )
}

console.log('\n--- the tower can see the recovery ---')
{
  // This view sat inside the island for a long time and half the screen was
  // the inside of a wall. So: from where the camera actually stands, the line
  // to the aeroplane must not go through the island, all the way down the
  // groove, across the ramp and through the rollout.
  const at = (x, y, up) => ({ ...deckToShip(x, y), up })
  for (const [name, v] of Object.entries(TOWER_VANTAGES)) {
    const inside = ISLAND_BLOCKS.some(
      ([p, st, lo, hi, a, f]) => v.stbd > p && v.stbd < st && v.up > lo && v.up < hi && v.fwd > a && v.fwd < f,
    )
    truthy(!inside, `${name} is not inside the island`)
  }

  const slope = Math.tan((CARRIER.GLIDESLOPE_DEG * Math.PI) / 180)
  let blocked = 0
  let samples = 0
  for (let x = -PATTERN.GLIDESLOPE_INTERCEPT_FT; x <= 640; x += 10)
    for (const y of [-60, -30, 0, 30, 60]) {
      const up = AIRCRAFT.HOOK_TO_EYE_FT + Math.max(TARGET_TOUCHDOWN_FT - x, 0) * slope
      // Tail to nose, not just the middle of it.
      for (const d of [-30, 30]) {
        samples++
        if (islandBlocks(TOWER_VANTAGES.gallery, at(x + d, y, Math.min(up, 400)))) blocked++
      }
    }
  truthy(blocked === 0, `the whole groove, the trap and the rollout are in the clear (${samples} points)`)

  // The rest of the pattern: whichever vantage is chosen has a clear line.
  let bad2 = 0
  let roof = 0
  for (let brg = 0; brg < 360; brg += 3)
    for (const [r, up] of [[1500, 740], [7800, 540], [18200, 740]]) {
      const a = (brg * Math.PI) / 180
      const jet = { fwd: Math.cos(a) * r, stbd: Math.sin(a) * r, up }
      const where = towerVantage(jet)
      if (where === 'bridgeRoof') roof++
      // The low corner of the roof is allowed to lose a jet dead behind the mast house.
      if (islandBlocks(TOWER_VANTAGES[where], jet)) bad2++
    }
  truthy(roof > 0, 'the starboard side of the pattern is watched from the bridge roof')
  truthy(bad2 === 0, `and there is no bearing from which the island hides the jet (${bad2} blocked)`)

  // The check can fail: midships of the island is where the camera used to be.
  truthy(islandBlocks({ fwd: -150, stbd: 67, up: 40 }, at(-1000, 0, 100)), 'a camera inside the island would be caught')
}

console.log('\n--- the LSO is standing on his platform ---')
{
  const edge = deckEdgeFt(LSO_EYE.fwd, -1)
  truthy(LSO_EYE.stbd < edge && LSO_EYE.stbd > edge - 13, `outboard of the deck edge (${(edge - LSO_EYE.stbd).toFixed(0)} ft)`)
  truthy(LSO_EYE.fwd > LSO_PLATFORM.aft && LSO_EYE.fwd < LSO_PLATFORM.fwd, 'and between its two ends')
  truthy(LSO_EYE.up > 4 && LSO_EYE.up < 9, `with his eyes at a man's height (${LSO_EYE.up} ft above the deck)`)
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall camera checks passed\n')
process.exit(fails ? 1 : 0)
