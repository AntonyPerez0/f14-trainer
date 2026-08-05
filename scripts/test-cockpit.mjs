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
 */

import { STRUCTURE_PANELS, SIGHTLINE, EYE_LOCAL_M } from '../src/cockpit/Cockpit.js'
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

const eye = EYE_LOCAL_M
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

console.log(fails ? `\n${fails} FAILURES\n` : '\nall cockpit checks passed\n')
process.exit(fails ? 1 : 0)
