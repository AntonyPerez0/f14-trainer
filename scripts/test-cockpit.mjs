#!/usr/bin/env node
/**
 * Cockpit sightline test.
 *
 *   node scripts/test-cockpit.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * The first working build of this simulator rendered a screen full of dark
 * grey with no world in it. The cause was a single BoxGeometry used for the
 * cockpit tub: a box has a front face, the camera sits inside the box, and so
 * the camera was looking at the inside of a wall about a metre from its nose.
 *
 * Nothing else catches that. The scene graph is valid, every material is fine,
 * the physics is running, no exception is thrown — the picture is just wrong.
 * So the cockpit shell is declared as data and rays are cast from the design
 * eye through the forward cone to prove the view is actually open.
 *
 * Ray/AABB by the slab method. Boxes are axis-aligned, which is true of every
 * structural panel; the instrument panel is tilted in the real scene but its
 * untilted AABB is the conservative case, so testing that is stricter than
 * testing the rotated mesh.
 *
 * Then the same question is asked of the REAL triangles. The boxes are a promise
 * about the cockpit; the second half of this file builds the whole thing, with
 * nothing but the drawing of its lettering stubbed out, and looks through it.
 *
 * Rays start at the pilot's eyes with the seat where the trainer sets it, which
 * is where the picture is seen from. The look-down asked for is fourteen
 * degrees. It used to be six, from the design eye - and the deck, on speed, is
 * eleven degrees below the nose, so a cockpit could pass that and hide it.
 */

import { Cockpit, STRUCTURE_PANELS, SIGHTLINE, EYE_LOCAL_M } from '../src/cockpit/Cockpit.js'
import { VIEW_EYE_M } from '../src/cockpit/pitLayout.js'
import { OPENING, inOpening, raltY } from '../src/hud/combiner.js'
import { IAS_DIAL, ID, SCALE, newMemory, radarAltFt, readLive } from '../src/cockpit/instruments.js'
import { Pen } from '../src/cockpit/PanelAtlas.js'
import { LIVE, LIVE_SLOTS } from '../src/cockpit/pitMaterial.js'
import { PilotControls } from '../src/procedures/PilotControls.js'
import { coamingRim } from '../src/cockpit/shell.js'
import { FUSELAGE_TUB, EYE_LOCAL } from '../src/scene/F14Model.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

const DEG = Math.PI / 180

function aabb(box) {
  const [w, h, d] = box.size
  const [x, y, z] = box.pos
  return {
    name: box.name,
    min: { x: x - w / 2, y: y - h / 2, z: z - d / 2 },
    max: { x: x + w / 2, y: y + h / 2, z: z + d / 2 },
  }
}

function rayHitsBox(origin, dir, box, maxT) {
  let tmin = 0
  let tmax = maxT
  for (const axis of ['x', 'y', 'z']) {
    const o = origin[axis]
    const d = dir[axis]
    const lo = box.min[axis]
    const hi = box.max[axis]
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return false
    } else {
      let t1 = (lo - o) / d
      let t2 = (hi - o) / d
      if (t1 > t2) [t1, t2] = [t2, t1]
      tmin = Math.max(tmin, t1)
      tmax = Math.min(tmax, t2)
      if (tmin > tmax) return false
    }
  }
  return tmax > 0
}

/** Forward is -Z, +X right, +Y up. */
function direction(azDeg, elDeg) {
  const a = azDeg * DEG
  const e = elDeg * DEG
  return {
    x: Math.sin(a) * Math.cos(e),
    y: Math.sin(e),
    z: -Math.cos(a) * Math.cos(e),
  }
}

console.log('\n--- the two eye constants agree ---')
truthy(
  Math.abs(EYE_LOCAL_M.x - EYE_LOCAL.x) < 1e-9 &&
    Math.abs(EYE_LOCAL_M.y - EYE_LOCAL.y) < 1e-9 &&
    Math.abs(EYE_LOCAL_M.z - EYE_LOCAL.z) < 1e-9,
  'Cockpit.EYE_LOCAL_M matches F14Model.EYE_LOCAL',
)

console.log('\n--- nothing solid sits in the forward field of view ---')
const boxes = [...STRUCTURE_PANELS, FUSELAGE_TUB].map(aabb)
console.log(`  testing ${boxes.length} solids`)

const eye = VIEW_EYE_M
const blocked = new Map()
let rays = 0

for (let az = -SIGHTLINE.halfAzimuthDeg; az <= SIGHTLINE.halfAzimuthDeg; az += 2.5) {
  for (let el = -SIGHTLINE.maxDepressionDeg; el <= SIGHTLINE.maxElevationDeg; el += 1) {
    rays++
    const dir = direction(az, el)
    for (const box of boxes) {
      if (rayHitsBox(eye, dir, box, SIGHTLINE.clearRangeM)) {
        const key = box.name
        if (!blocked.has(key)) blocked.set(key, { az, el, count: 0 })
        blocked.get(key).count++
      }
    }
  }
}

if (blocked.size === 0) {
  ok(
    `${rays} rays across +/-${SIGHTLINE.halfAzimuthDeg}deg azimuth, ` +
      `${SIGHTLINE.maxDepressionDeg}deg down to ${SIGHTLINE.maxElevationDeg}deg up — all clear`,
  )
} else {
  for (const [name, info] of blocked) {
    bad(
      `"${name}" blocks the view (${info.count} rays, first at az ${info.az.toFixed(
        1,
      )}deg el ${info.el.toFixed(1)}deg)`,
    )
  }
}

console.log('\n--- the eye is inside the tub, not buried in it ---')
{
  const tub = aabb(FUSELAGE_TUB)
  truthy(eye.y > tub.max.y, `eye (${eye.y}) sits above the fuselage tub (${tub.max.y})`)
  truthy(
    eye.z > tub.min.z && eye.z < tub.max.z,
    'eye is within the tub fore-aft, i.e. the pilot is in the cockpit',
  )
}

console.log('\n--- the coaming is close enough to be a coaming ---')
// A cockpit you can see over from 30 degrees up is not a cockpit, it is a
// convertible. Something structural should be just below the sightline.
{
  const justBelow = direction(0, -(SIGHTLINE.maxDepressionDeg + 3))
  const hit = boxes.some((b) => rayHitsBox(eye, justBelow, b, SIGHTLINE.clearRangeM))
  truthy(hit, `looking ${SIGHTLINE.maxDepressionDeg + 3}deg down does meet structure`)
}

console.log('\n--- the deck is visible from the groove ---')
// On a 3.5 degree glideslope the ramp sits about 3.5 degrees below the
// aircraft's flight path, and on speed the nose is ~7 degrees up, so the
// touchdown point is roughly 10 degrees below the boresight... which is below
// the coaming. That is exactly why carrier approaches are flown on the ball
// and the AoA indexer rather than by looking at the deck, so what actually has
// to be visible is the LENS, which sits at deck level abeam the touchdown
// point. Check the shallower angle instead.
{
  const toLens = direction(0, -SIGHTLINE.maxDepressionDeg)
  const hit = boxes.some((b) => rayHitsBox(eye, toLens, b, SIGHTLINE.clearRangeM))
  truthy(!hit, `the ${SIGHTLINE.maxDepressionDeg}deg down-angle to the lens is clear`)
}

/* ------------------------------------------------------------------ *
 *  The same, with the cockpit itself                                   *
 * ------------------------------------------------------------------ */

// Everything the lettering is drawn with, doing nothing: this test is about
// shapes, and node has no canvas.
const nothing = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing),
  apply: () => nothing,
  set: () => true,
})
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => nothing, addEventListener() {} }),
}

// The figures go nowhere, but where each was going is worth having: the
// airspeed dial is checked below against what was printed on it.
const printed = []
{
  const text = Pen.prototype.text
  Pen.prototype.text = function (s, x, y, mm, ...more) {
    printed.push({ s: String(s), x, y, mm })
    return text.call(this, s, x, y, mm, ...more)
  }
}

const t0 = performance.now()
const pit = new Cockpit({ quality: { shadows: true, shadowCascades: 3 } })
const built = performance.now() - t0
pit.group.updateMatrixWorld(true)

const GLASS = new Set(['canopy glass'])
const tris = [] // nine numbers each, relative to the eye
let drawn = 0
let calls = 0
pit.group.traverse((o) => {
  if (!o.isMesh) return
  calls++
  const g = o.geometry
  drawn += (g.index ? g.index.count : g.attributes.position.count) / 3
  if (GLASS.has(o.name)) return
  const p = g.attributes.position
  const v = eyeSpace(p, o.matrixWorld.elements)
  const n = g.index ? g.index.count : p.count
  for (let i = 0; i < n; i++) {
    const k = (g.index ? g.index.getX(i) : i) * 3
    tris.push(v[k], v[k + 1], v[k + 2])
  }
})
const T = new Float64Array(tris)

function eyeSpace(p, m) {
  const out = new Float64Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    out[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12] - eye.x
    out[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13] - eye.y
    out[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] - eye.z
  }
  return out
}

/** Distance from the eye to the nearest triangle, either face; `up` is the seat. */
function look(azDeg, elDeg, up = 0) {
  const d = direction(azDeg, elDeg)
  let best = Infinity
  for (let i = 0; i < T.length; i += 9) {
    const ax = T[i], ay = T[i + 1] - up, az = T[i + 2]
    const ex = T[i + 3] - ax, ey = T[i + 4] - up - ay, ez = T[i + 5] - az
    const fx = T[i + 6] - ax, fy = T[i + 7] - up - ay, fz = T[i + 8] - az
    const px = d.y * fz - d.z * fy, py = d.z * fx - d.x * fz, pz = d.x * fy - d.y * fx
    const det = ex * px + ey * py + ez * pz
    if (det > -1e-14 && det < 1e-14) continue
    const inv = 1 / det
    const u = -(ax * px + ay * py + az * pz) * inv
    if (u < 0 || u > 1) continue
    const qx = -(ay * ez - az * ey), qy = -(az * ex - ax * ez), qz = -(ax * ey - ay * ex)
    const w = (d.x * qx + d.y * qy + d.z * qz) * inv
    if (w < 0 || u + w > 1) continue
    const t = (fx * qx + fy * qy + fz * qz) * inv
    if (t > 0 && t < best) best = t
  }
  return best
}

console.log('\n--- and the finished cockpit keeps the promise ---')
console.log(`  ${Math.round(drawn)} triangles in ${calls} draws, built in ${built.toFixed(0)} ms`)
truthy(drawn < 72000, 'the pit stays inside its triangle budget')
truthy(calls < 30, 'and its draw-call budget')
{
  let open = 0
  let n = 0
  for (let az = -SIGHTLINE.halfAzimuthDeg; az <= SIGHTLINE.halfAzimuthDeg; az += 2)
    for (let el = -SIGHTLINE.maxDepressionDeg; el <= SIGHTLINE.maxElevationDeg; el += 1.5) {
      n++
      if (look(az, el) > SIGHTLINE.clearRangeM) open++
    }
  const share = open / n
  // What is left is the aeroplane's own frame, and it is a heavy one: the
  // casting round the flat centre pane with a leg as wide as your hand either
  // side, the bow it runs up into, the lights and the compass hung on it. It
  // used to be asserted that four fifths of this was sky, which is true of a
  // windscreen with two slim posts and not of a Tomcat's.
  truthy(share > 0.62, `${(share * 100).toFixed(1)}% of the forward cone is open sky and sea (want > 62%)`)
  let low = 0
  let m = 0
  for (let az = -SIGHTLINE.halfAzimuthDeg; az <= SIGHTLINE.halfAzimuthDeg; az += 1)
    for (let el = -SIGHTLINE.maxDepressionDeg; el <= 5; el += 1) {
      m++
      if (look(az, el) > SIGHTLINE.clearRangeM) low++
    }
  truthy(low / m > 0.74, `${((low / m) * 100).toFixed(1)}% of it is open from five degrees up to the coaming (want > 74%)`)
}
{
  // Through the pane, where the ship is, there may be nothing at all.
  let hits = 0
  let n = 0
  for (let az = -12; az <= 12; az += 0.5)
    for (let el = -SIGHTLINE.maxDepressionDeg; el <= 17; el += 0.5) {
      if (!inOpening(az, el, -0.4)) continue
      n++
      if (look(az, el) < SIGHTLINE.clearRangeM) hits++
    }
  truthy(hits === 0, `${n} rays through the windscreen's centre pane: ${hits} blocked`)
  // The touchdown spot sits 11.3 degrees below the nose on speed.
  let deck = 0
  for (let az = -9; az <= 9; az += 0.25) if (look(az, -11.3) < SIGHTLINE.clearRangeM) deck++
  truthy(deck === 0, 'the deck, 11.3 degrees down on speed, is in plain view')
  // And the lens. Twelve degrees down, it walks out to the left as you close:
  // still in the pane at twelve degrees across, some four hundred feet out, and
  // back in the quarter pane past the leg of the frame.
  truthy(look(-11.6, -11.8) > SIGHTLINE.clearRangeM, 'the lens stays in the centre pane until four hundred feet to go')
  let left = 0
  for (let az = -28; az <= -15.6; az += 0.5) if (look(az, -11.8) > SIGHTLINE.clearRangeM) left++
  truthy(left >= 22, 'and there is clear glass again outboard of the left leg')
}
{
  // The rim has to be where HUD.js trims the symbology, or the two part company.
  let gap = 0
  for (const [az, el] of [[0, OPENING.centreDeg + OPENING.halfHDeg], [OPENING.halfWDeg, OPENING.centreDeg], [-OPENING.halfWDeg, OPENING.centreDeg]]) {
    const k = az ? Math.sign(az) * 0.7 : 0
    const e = az ? 0 : 0.7
    if (!(look(az - k, el - e) > 5 && look(az + k, el + e) < 1.5)) gap++
  }
  truthy(gap === 0, 'the metal starts where the HUD symbology is trimmed')
}

{
  // And the coaming where HUD.js thinks it is, wherever the seat has been run
  // to: a third of a degree under the edge there is metal, and over it is not.
  let wrong = 0
  let n = 0
  for (const up of [-0.09, -0.045, 0, 0.045, 0.09])
    for (const [u, v] of coamingRim({ ...eye, y: eye.y + up })) {
      // As wide as the HUD ever gets, that far down.
      if (Math.abs(u) > 0.17) continue
      n++
      const az = Math.atan(u) / DEG
      const at = (d) => look(az, Math.atan((v + d) * Math.cos(az * DEG)) / DEG, up)
      if (!(at(-0.006) < 1.5 && at(0.006) > 1.5)) wrong++
    }
  truthy(wrong === 0, `the symbology is cut off along the top of the coaming, seat up or down (${n} places, ${wrong} wrong)`)
}
{
  // A compass card stands still while you turn round it, and it is the near side
  // you see: turn right and it goes by to the right, higher numbers coming in
  // from the left. On the strip that is a window sliding toward smaller u.
  const g = pit.live.geometry
  const [an, uv, pos] = [g.attributes.aAnim, g.attributes.uv, g.attributes.position]
  const card = []
  for (let i = 0; i < an.count; i++) if (an.getX(i) === LIVE.SCROLLX && an.getY(i) === ID.COMPASS) card.push(i)
  const right = card.slice().sort((a, b) => pos.getX(b) - pos.getX(a))
  truthy(card.length === 4 && an.getZ(card[0]) < 0 && uv.getX(right[0]) > uv.getX(right[3]), 'the standby compass card goes by the way a card does')
}

console.log('\n--- everything you can take hold of is there ---')
{
  const have = pit.clickables.map((c) => c.userData.action).sort()
  const want = ['apc', 'dlc-toggle', 'flaps', 'gear', 'hook', 'speedbrake-toggle', 'sweep-mode', 'throttle-down', 'throttle-up']
  truthy(have.join() === want.join(), `${have.length} working controls: ${have.join(', ')}`)
  truthy(new Set(pit.clickables.map((c) => c.material)).size === have.length, 'each with a material of its own, so one lights up at a time')
}

console.log('\n--- the instruments say what the aeroplane is doing ---')
{
  const live = new Float32Array(LIVE_SLOTS)
  const state = {
    kcas: 134, altFt: 1450, aglFt: 1450, vsFpm: -700, mach: 0.2, aoaUnits: 15, sweepDeg: 20, n2: 88, fuelLbs: 6600,
    headingDeg: 231, pitchDeg: 7, rollDeg: 0, nz: 1, gearNorm: 1, flapNorm: 1, hookNorm: 1, speedbrakeNorm: 0, elevatorDeg: 0,
  }
  const systems = { gearDown: true, hookDown: true, sasOn: true, throttleLever: 0.6, gearNorm: 1, flapNorm: 1 }
  const read = (s, y) => {
    readLive(live, { state: { ...state, ...s }, systems: { ...systems, ...y }, bearingToShipDeg: 231, dt: 0.016 }, { ...newMemory() })
    return (id) => live[ID[id]]
  }
  const R2D = 180 / Math.PI
  let v = read({}, {})
  truthy(Math.abs(v('ALT') * R2D - 162) < 0.01, 'at 1,450 ft the hundreds pointer is on 4.5')
  truthy(Math.abs(v('IAS') * R2D - SCALE.ias(134)) < 0.01, 'the airspeed needle is on the figure printed for it')
  truthy(v('L_ON') === 1 && !v('L_SLOW') && !v('L_FAST'), 'fifteen units lights the doughnut and nothing else')
  truthy(v('GEAR_N') === 2 && v('GEAR_M') === 2 && v('HOOK') === 2, 'three wheels and a hook show down')
  truthy(!v('L_WHEELS') && !v('L_GEAR') && !v('L_HOOK') && !v('L_SASP'), 'and nothing is complaining')
  truthy(Math.abs(v('SHIP')) < 1e-6, 'with the ship on the nose the pointer is at the top')
  v = read({ aoaUnits: 17.5 }, {})
  truthy(v('L_SLOW') === 1 && !v('L_ON') && !v('L_FAST'), 'slow lights the green chevron alone')
  v = read({ aoaUnits: 12.5 }, {})
  truthy(v('L_FAST') === 1 && !v('L_ON') && !v('L_SLOW'), 'fast lights the red one alone')
  v = read({ gearNorm: 0 }, { gearDown: false, gearNorm: 0 })
  truthy(!v('L_WHEELS'), 'flaps down with the wheels up says nothing while the power is on')
  v = read({ gearNorm: 0, n2: 80 }, { gearDown: false, gearNorm: 0 })
  truthy(v('L_WHEELS') === 1, 'and flashes WHEELS once it comes back below 85 per cent')
  truthy(!read({ gearNorm: 0, n2: 80, flapNorm: 0.25 }, { gearDown: false, gearNorm: 0 })('L_WHEELS'), 'but not for less than ten degrees of flap')
  truthy(!v('L_ON') && !v('L_SLOW') && !v('L_FAST'), 'and the indexer stays dark until they are down')
  v = read({ aoaUnits: 15.8 }, {})
  truthy(v('L_SLOW') === 1 && v('L_ON') === 1 && !v('L_FAST'), 'a shade slow lights the chevron and the doughnut together')
  {
    const mem = { ...newMemory(), blink: false }
    const ctx = (hookNorm) => ({ state: { ...state, hookNorm }, systems, bearingToShipDeg: 231, dt: 0.016 })
    readLive(live, ctx(0), mem)
    const dark = live[ID.L_ON]
    readLive(live, ctx(1), mem)
    truthy(dark === 0 && live[ID.L_ON] === 1, 'with the hook still up the indexer flashes; with it down it is steady')
    // AUTO THROT is ten seconds of light when it lets go other than by its switch.
    // Flown on the real controls, so the two cannot disagree about the name.
    const c = new PilotControls()
    c.reset({ dirty: true })
    c.throttle = 0.55
    const mem2 = { ...newMemory(), blink: true }
    const thr = (dt = 0.016, seen = true) => {
      for (let left = dt; left > 0; left -= 0.1) c.update(Math.min(left, 0.1))
      if (seen) readLive(live, { state, systems: c.snapshot, dt: 0.016 }, mem2)
      return live[ID.L_ATHR]
    }
    const force = () => {
      c.hold('throttleUp', true)
      const v = thr()
      c.hold('throttleUp', false)
      return v
    }
    let shown = thr()
    c.press('autoThrottle')
    shown += thr()
    truthy(c.apcEngaged, 'the auto throttle is in')
    c.press('autoThrottle')
    shown += thr()
    truthy(shown === 0, 'AUTO THROT is dark while it is in, and when you switch it off')
    c.press('autoThrottle')
    truthy(force() === 1 && thr(9.5) === 1 && thr(1) === 0, 'forced off by the levers, it lights for ten seconds')
    c.press('autoThrottle')
    thr()
    truthy(force() === 1, 'and again the next time')
    c.reset({ dirty: true })
    truthy(thr() === 0, 'and starting the pass over puts it out')
    c.throttle = 0.55
    c.press('autoThrottle')
    c.press('gearUp')
    truthy(thr() === 1, 'raising the wheels lights it too')
    c.press('gearDown')
    c.press('autoThrottle')
    c.press('gearUp')
    thr(15, false)
    truthy(thr() === 0, 'and it does not wait for you to come back from an outside view')
  }
  v = read({ gearNorm: 0.5 }, {})
  truthy(v('GEAR_N') === 1 && v('L_GEAR') === 1, 'wheels in transit show the barber pole and light the handle')
  v = read({}, {})
  truthy(!v('L_MASTER') && Math.abs(v('HYD_C') * R2D - SCALE.hyd(3000)) < 0.01, 'MASTER CAUTION is out and the hydraulics are at 3,000')
  v = read({}, { sasOn: false })
  truthy(v('L_MASTER') === 1, 'and it flashes when the stab aug drops off')
  const nozzle = (t, y) => (read({}, { throttleLever: t, ...y })('NOZ_L') * R2D - SCALE.noz(0)) / 2.1
  truthy(nozzle(0) > 90 && nozzle(1) < 10 && nozzle(1, { afterburner: true }) > 40, 'the nozzles are open at idle with the wheels down, shut at MIL and open again in burner')
  // Aft, left and forward, right are the two sides of the gauge; together they
  // have to be what is on the counter.
  const fuel = read({}, {})
  truthy(Math.abs((fuel('FUEL_L') + fuel('FUEL_R')) * 7000 - 6600) < 1, 'the two fuel tapes add up to the total')
}

console.log('\n--- the airspeed dial can be read ---')
{
  // Every figure printed on the dial, from the first on the rim to the word
  // MACH, and then on the ring: about the middle, so as degrees round it.
  const from = printed.findIndex((t) => t.s === 'KNOTS')
  const to = printed.findIndex((t, i) => i > from && t.s === 'M')
  const dial = printed.slice(from - 4, to).filter((t) => /^\d+$/.test(t.s))
  const ring = printed.findIndex((t) => t.s === `.${IAS_DIAL.machFigures[0] * 10}`)
  const mach = printed.slice(ring, ring + IAS_DIAL.machFigures.length)
  const deg = (t) => ((Math.atan2(t.x, t.y) * 180) / Math.PI + 360) % 360
  const rad = (t) => Math.hypot(t.x, t.y)
  const rim = dial.filter((t) => rad(t) > 26)
  const inner = dial.filter((t) => rad(t) < IAS_DIAL.mask)
  truthy(rim.map((t) => t.s).join() === '8,10,12,15' && inner[0]?.s === '20' && inner.length === IAS_DIAL.figures.length, 'the figures are found: 8 10 12 15 on the rim, 20 up inside it')

  // The pointer and the mask, as the shader will turn them.
  const g = pit.live.geometry.attributes
  const parts = (id) => {
    const out = []
    for (let i = 0; i < g.aAnim.count; i++)
      if (g.aAnim.getX(i) === LIVE.SPIN && g.aAnim.getY(i) === id) {
        const at = [0, 1, 2].map((k) => g.position.getComponent(i, k) - g.aPivot.getComponent(i, k))
        const n = [0, 1, 2].map((k) => g.normal.getComponent(i, k))
        // Up the panel, square to the way it faces.
        const l = Math.hypot(n[1], n[2])
        const up = at[1] * (n[2] / l) - at[2] * (n[1] / l)
        out.push({ r: Math.hypot(at[0], up) * 1000, a: (Math.atan2(at[0], up) * 180) / Math.PI, white: g.color.getX(i) > 0.5 })
      }
    return out
  }
  const ias = parts(ID.IAS)
  const pointer = ias.filter((p) => p.white)
  const tip = pointer.reduce((a, b) => (b.r > a.r ? b : a))
  truthy(Math.abs(tip.a) < 0.1 && tip.r > 33 && tip.r < 38, `the pointer ends ${tip.r.toFixed(1)} mm out, on the marks`)
  truthy(!pointer.some((p) => p.r > 11.5 && p.r < IAS_DIAL.mask), 'and there is none of it across the figures in the window')
  const gap = Math.min(...ias.filter((p) => !p.white && p.r > 6 && p.r > IAS_DIAL.mask - 0.1).map((p) => Math.abs(p.a)))
  truthy(Math.abs(gap - IAS_DIAL.window) < 0.2, `the window in the mask is open ${gap.toFixed(0)} degrees either side of it`)

  const live = new Float32Array(LIVE_SLOTS)
  const at = (kcas) => {
    readLive(live, { state: { kcas, mach: kcas / 661.47, altFt: 600, aglFt: 600 }, systems: {}, dt: 0.016 }, newMemory())
    return { ias: (live[ID.IAS] * 180) / Math.PI, ring: (live[ID.MACHR] * 180) / Math.PI }
  }
  const off = (a, b) => ((((a - b) % 360) + 540) % 360) - 180
  let worst = 0
  for (const t of [...rim, ...inner]) worst = Math.max(worst, Math.abs(off(at(+t.s * 10).ias, deg(t))))
  truthy(worst < 0.05, `at ${[...rim, ...inner].map((t) => t.s).join(' ')} the pointer is on the figure (worst ${worst.toFixed(3)} degrees)`)

  // Between figures: read it as a student would, off the two either side.
  const read = (v) => {
    const all = [...rim, ...inner].map((t) => ({ v: +t.s * 10, a: deg(t) })).sort((a, b) => a.v - b.v)
    const k = all.findIndex((t) => t.v > v)
    const f = off(at(v).ias, all[k - 1].a) / off(all[k].a, all[k - 1].a)
    return all[k - 1].v < 200 ? all[k - 1].v + f * (all[k].v - all[k - 1].v) : all[k - 1].v * (all[k].v / all[k - 1].v) ** f
  }
  for (const v of [90, 110, 130, 140, 225, 250, 280, 350, 420]) {
    const got = read(v)
    truthy(Math.abs(got - v) < 1.5, `${v} knots reads ${got.toFixed(1)}`)
  }

  // How many degrees of a figure the mask hides, out of the twenty it is wide.
  const half = (t) => (Math.asin((t.mm * 0.53) / rad(t)) * 180) / Math.PI
  const hidden = (v, t) => Math.abs(off(at(v).ias, deg(t))) + half(t) - IAS_DIAL.window
  let least = 0
  for (let v = 200; v <= 450; v += 5) least = Math.max(least, Math.min(...inner.map((t) => hidden(v, t))))
  truthy(least < 8.5, 'from 200 to 450 knots there is always more than half of a figure in the window')
  truthy([225, 280, 350].every((v) => inner.some((t) => hidden(v, t) <= 0)), 'and all of it at the flap limit, the gear limit and the initial')
  let nonsense = 0
  for (let v = 0; v <= 130; v += 5) if (inner.some((t) => hidden(v, t) < 2 * half(t))) nonsense++
  truthy(!nonsense, 'and none of the fast ones shows through it down at landing speed or stopped')

  let near = Infinity
  for (const a of [...rim, ...inner]) for (const b of [...rim, ...inner]) if (a !== b) near = Math.min(near, Math.max(Math.abs(a.x - b.x) / (a.mm * 1.25), Math.abs(a.y - b.y) / a.mm))
  truthy(near > 1.05, 'no two of the figures touch')

  let slip = 0
  for (const t of mach) if (+t.s <= 0.6) slip = Math.max(slip, Math.abs(off(at(+t.s * 661.47).ias, deg(t) + at(+t.s * 661.47).ring)))
  // At sea level the ring stands as far round as it goes. Its figures lie on their
  // sides, so it is their height that comes at the word beside them.
  const name = printed[from]
  const height = (t) => (Math.atan2(t.mm / 2, rad(t)) * 180) / Math.PI
  const clear = Math.min(...mach.map((t) => off(deg(name), deg(t))).map((d, i) => (d > 0 ? d - height(mach[i]) : 360)))
  const reach = (Math.atan2((name.mm * 3.1) / 2, rad(name)) * 180) / Math.PI
  truthy(clear - reach > 2, `the Mach figures stop ${(clear - reach).toFixed(1)} degrees short of KNOTS`)
  // Past 1.2 they are out of sight under the fixed rim until you climb.
  truthy(mach.every((t) => +t.s > 1.2 || (deg(t) - height(t) > IAS_DIAL.edge[1] && deg(t) + height(t) < 360 + IAS_DIAL.edge[0])), 'and none of them is cut by either end of the fixed rim')
  truthy(mach.at(-1).s === '2.4' && slip < 0.1, 'and the same pointer is on the Mach number, off the ring')
}

console.log('\n--- the panel reads right with the wheels on the deck, and too fast with the flaps out ---')
{
  const live = new Float32Array(LIVE_SLOTS)
  const read = (s, y = {}) => {
    readLive(live, { state: { kcas: 0, altFt: 71.1, aglFt: 8.1, weightOnWheels: true, gearNorm: 1, flapNorm: 1, ...s }, systems: { gearDown: true, sasOn: true, ...y }, dt: 0.016 }, newMemory())
    return (id) => live[ID[id]]
  }
  truthy(Math.abs(read({})('RALT')) < 1e-6 && radarAltFt({ aglFt: 8.1 }) === 0, 'parked, the radar altimeter reads nothing')
  // The HUD draws the figure as the state has it. Eight feet is not a pixel there.
  truthy(raltY(8.1) - raltY(0) < 0.04, 'and so, to within a line width, does the one on the HUD')
  truthy(read({ aglFt: 308.1, weightOnWheels: false })('RALT') * (180 / Math.PI) === Math.fround((SCALE.ralt(300) * Math.PI) / 180) * (180 / Math.PI), 'three hundred feet under the wheels is on 300')
  truthy(read({ kcas: 230 })('L_REDUCE') === 1 && read({ kcas: 230 })('L_FLAP') === 1, 'REDUCE SPEED lights with the flaps out above 225 knots, with the FLAP caution')
  truthy(!read({ kcas: 220 })('L_REDUCE') && !read({ kcas: 350, flapNorm: 0 })('L_REDUCE'), 'and not below it, nor with them up')
  truthy(read({})('L_LOWALT') === 1 && read({ aglFt: 158.1 })('L_LOWALT') === 1 && !read({ aglFt: 308.1 })('L_LOWALT'), 'the low altitude light is on under the bug, on the deck too')
  // Wings coming forward from the run in: told 20, and not there yet.
  const wings = read({ mach: 0.53, sweepDeg: 52 })
  truthy(wings('SWEEP_CMD') > 0.99 && Math.abs(wings('SWEEP') - 16 / 48) < 1e-6, 'the sweep pointer and the command bar are at 20 while the wings are still at 52')
  truthy(Math.abs(read({ mach: 1, sweepDeg: 20 })('SWEEP_CMD') - 18 / 48) < 1e-6, 'and go aft with Mach, ahead of the wings')
  const spl = (s, y) => ['SPLR_LO', 'SPLR_LI', 'SPLR_RI', 'SPLR_RO'].map((k) => read(s, y)(k)).join('')
  truthy(spl({ flapNorm: 0 }) === '0000' && spl({}) === '2222', 'spoilers flush with the flaps up, drooped with them down')
  truthy(spl({}, { dlcArmed: true }) === '2112' && spl({ rollRateDegS: 20 }) === '2211', 'the inboards up for direct lift, and the right pair up to roll right')
}
pit.dispose()

console.log(fails ? `\n${fails} FAILURES\n` : '\nall cockpit checks passed\n')
process.exit(fails ? 1 : 0)
