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
import { HUD_GLASS, VIEW_EYE_M } from '../src/cockpit/pitLayout.js'
import { ID, SCALE, newMemory, readLive } from '../src/cockpit/instruments.js'
import { LIVE_SLOTS } from '../src/cockpit/pitMaterial.js'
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

const t0 = performance.now()
const pit = new Cockpit({ quality: { shadows: true, shadowCascades: 3 } })
const built = performance.now() - t0
pit.group.updateMatrixWorld(true)

const GLASS = new Set(['canopy glass', 'combiner'])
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

/** Distance along `d` from the eye to the nearest triangle, either face. */
function look(azDeg, elDeg) {
  const d = direction(azDeg, elDeg)
  let best = Infinity
  for (let i = 0; i < T.length; i += 9) {
    const ax = T[i], ay = T[i + 1], az = T[i + 2]
    const ex = T[i + 3] - ax, ey = T[i + 4] - ay, ez = T[i + 5] - az
    const fx = T[i + 6] - ax, fy = T[i + 7] - ay, fz = T[i + 8] - az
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
truthy(drawn < 62000, 'the pit stays inside its triangle budget')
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
  // What is left is the aeroplane's own frame: the windscreen bow across the top
  // corners, two posts, the rim of the HUD glass, the indexer, the compass.
  truthy(share > 0.8, `${(share * 100).toFixed(1)}% of the forward cone is open sky and sea (want > 80%)`)
  // And below the bow, where the ship and the horizon are, the posts only.
  let low = 0
  let m = 0
  for (let az = -SIGHTLINE.halfAzimuthDeg; az <= SIGHTLINE.halfAzimuthDeg; az += 1)
    for (let el = -SIGHTLINE.maxDepressionDeg; el <= 5; el += 1) {
      m++
      if (look(az, el) > SIGHTLINE.clearRangeM) low++
    }
  truthy(low / m > 0.88, `${((low / m) * 100).toFixed(1)}% of it is open from five degrees up to the coaming (want > 88%)`)
}
{
  // Down the middle, where the ship is, there may be nothing at all except the
  // rim of the glass and the two thin legs it stands on.
  const R2D = 180 / Math.PI
  const halfW = Math.atan(HUD_GLASS.halfU) * R2D
  const top = Math.atan(HUD_GLASS.centreV + HUD_GLASS.halfV) * R2D
  const bottom = Math.atan(HUD_GLASS.centreV - HUD_GLASS.halfV) * R2D
  let hits = 0
  let n = 0
  for (let az = -halfW + 1; az <= halfW - 1; az += 0.5)
    for (let el = -SIGHTLINE.maxDepressionDeg; el <= 20; el += 0.5) {
      if (Math.abs(el - top) < 0.8 || Math.abs(el - bottom) < 0.8) continue
      n++
      if (look(az, el) < SIGHTLINE.clearRangeM) hits++
    }
  truthy(hits === 0, `${n} rays through and under the HUD glass: ${hits} blocked`)
  // The touchdown spot sits 11.3 degrees below the nose on speed.
  let deck = 0
  for (let az = -9; az <= 9; az += 0.25) if (look(az, -11.3) < SIGHTLINE.clearRangeM) deck++
  truthy(deck === 0, 'the deck, 11.3 degrees down on speed, is in plain view')
}
{
  // The rim has to be where HUD.js clips the symbology, or the two part company.
  const R2D = 180 / Math.PI
  const inside = Math.atan(HUD_GLASS.centreV + HUD_GLASS.halfV * 0.97) * R2D
  const rim = Math.atan(HUD_GLASS.centreV + HUD_GLASS.halfV + 0.0043) * R2D
  truthy(look(0, inside) > 5 && look(0, rim) < 1, 'the metal rim starts where the HUD symbology is clipped')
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
  truthy(v('L_WHEELS') === 1, 'flaps down with the wheels up flashes WHEELS')
  truthy(!v('L_ON') && !v('L_SLOW') && !v('L_FAST'), 'and the indexer stays dark until they are down')
  v = read({ gearNorm: 0.5 }, {})
  truthy(v('GEAR_N') === 1 && v('L_GEAR') === 1, 'wheels in transit show the barber pole and light the handle')
}
pit.dispose()

console.log(fails ? `\n${fails} FAILURES\n` : '\nall cockpit checks passed\n')
process.exit(fails ? 1 : 0)
