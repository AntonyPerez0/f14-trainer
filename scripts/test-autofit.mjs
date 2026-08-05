#!/usr/bin/env node
/**
 * Model auto-alignment tests.
 *
 *   node scripts/test-autofit.mjs       (dependency-free)
 *
 * WHY THIS MATTERS MORE THAN IT LOOKS
 * A downloaded model facing the wrong way does not merely look wrong — the
 * aircraft's quaternion is built assuming the nose points along -Z, so a model
 * rotated 90 degrees makes the jet FLY sideways while the physics insists
 * everything is fine. That is a nasty bug to diagnose from a screenshot.
 *
 * The auto-fit identifies the fuselage axis by SYMMETRY rather than by length,
 * because on an F-14 the span (19.55 m) and the length (19.10 m) differ by
 * three per cent and "longest axis wins" is a coin toss. This drives that
 * decision with a synthetic aircraft — a thin nose, a wide wing, tall fins at
 * the back — presented in every orientation and a range of unit scales.
 */

import { analyseAircraftGeometry } from '../src/scene/aircraftGeometry.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

/**
 * A crude aircraft as a point cloud, in "natural" orientation:
 * nose at -Z, span along X, up along +Y. Deliberately Tomcat-like in that the
 * span very nearly equals the length.
 */
function buildAircraft({ lengthM = 19.1, spanM = 19.55, unitScale = 1 } = {}) {
  const pts = []
  const push = (x, y, z) => pts.push(x * unitScale, y * unitScale, z * unitScale)

  const noseZ = -lengthM * 0.53
  const tailZ = lengthM * 0.47

  // Fuselage: a tapering tube, slender at the nose, deeper aft.
  for (let i = 0; i <= 60; i++) {
    const t = i / 60
    const z = noseZ + t * (tailZ - noseZ)
    const r = 0.25 + 1.05 * Math.pow(t, 0.7)
    for (let a = 0; a < 8; a++) {
      const th = (a / 8) * Math.PI * 2
      push(Math.cos(th) * r, Math.sin(th) * r * 0.8, z)
    }
  }

  // Wing: wide, thin, a bit aft of centre.
  for (let i = -20; i <= 20; i++) {
    const x = (i / 20) * (spanM / 2)
    for (let j = 0; j <= 5; j++) {
      push(x, 0.05, tailZ - lengthM * 0.55 + j * 0.5)
    }
  }

  // Twin fins at the back — this is what makes the tail end tall, and it is
  // the cue the nose-direction test relies on.
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 14; i++) {
      const h = (i / 14) * 3.6
      push(side * 1.4, h, tailZ - 1.6 + (i / 14) * 1.4)
    }
  }

  return pts
}

/** Rotate a flat xyz array about Y by `deg`. */
function rotateY(pts, deg) {
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  const out = new Array(pts.length)
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i]
    const y = pts[i + 1]
    const z = pts[i + 2]
    out[i] = x * c + z * s
    out[i + 1] = y
    out[i + 2] = -x * s + z * c
  }
  return out
}

/** Apply the fit's own answer and check the nose really ends up at -Z. */
function noseEndsAtMinusZ(pts, decision) {
  const rotated = rotateY(pts, decision.yawDeg)
  // The nose is the slender end. Compare vertical extent of the two ends.
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 2; i < rotated.length; i += 3) {
    if (rotated[i] < minZ) minZ = rotated[i]
    if (rotated[i] > maxZ) maxZ = rotated[i]
  }
  const cut = 0.18 * (maxZ - minZ)
  let frontH = [Infinity, -Infinity]
  let backH = [Infinity, -Infinity]
  for (let i = 0; i < rotated.length; i += 3) {
    const y = rotated[i + 1]
    const z = rotated[i + 2]
    if (z <= minZ + cut) {
      frontH = [Math.min(frontH[0], y), Math.max(frontH[1], y)]
    } else if (z >= maxZ - cut) {
      backH = [Math.min(backH[0], y), Math.max(backH[1], y)]
    }
  }
  // The -Z end must be the SHORTER one, i.e. the nose.
  return frontH[1] - frontH[0] < backH[1] - backH[0]
}

/* ------------------------------------------------------------------ */

console.log('\n--- fuselage axis is found by symmetry, not by length ---')
{
  const pts = buildAircraft()
  const d = analyseAircraftGeometry(pts)
  console.log(
    `  span ${d.spanBefore.toFixed(2)} m vs length ${d.lengthBefore.toFixed(2)} m ` +
      `— only ${(
        (Math.abs(d.spanBefore - d.lengthBefore) / d.lengthBefore) *
        100
      ).toFixed(1)}% apart`,
  )
  console.log(`  skew: X ${d.skew.x.toFixed(3)} (span, symmetric), Z ${d.skew.z.toFixed(3)} (fuselage)`)
  truthy(d.ok, 'analysis succeeded')
  truthy(d.lengthAxis === 'z', 'picked Z as the fuselage axis')
  truthy(d.skew.z > d.skew.x, 'the fuselage axis really is the more skewed one')
  truthy(
    d.spanBefore > d.lengthBefore,
    'and it did so even though the SPAN is the longer dimension (the trap)',
  )
}

console.log('\n--- every orientation ends up nose-along-minus-Z ---')
for (const yaw of [0, 90, 180, 270]) {
  const pts = rotateY(buildAircraft(), yaw)
  const d = analyseAircraftGeometry(pts)
  const good = d.ok && noseEndsAtMinusZ(pts, d)
  const msg = `model authored at ${String(yaw).padStart(3)} deg -> corrected by ${String(
    d.yawDeg,
  ).padStart(4)} deg (axis ${d.lengthAxis})`
  good ? ok(msg) : bad(msg)
}

console.log('\n--- scale is recovered from any unit convention ---')
for (const [label, unitScale] of [
  ['metres', 1],
  ['centimetres', 100],
  ['feet', 3.28084],
  ['inches', 39.3701],
  ['tiny export', 0.01],
]) {
  const pts = buildAircraft({ unitScale })
  const d = analyseAircraftGeometry(pts, 19.1)
  const finalLength = d.lengthBefore * d.scale
  const good = Math.abs(finalLength - 19.1) < 0.05
  const msg = `${label}: raw length ${d.lengthBefore.toFixed(2)} -> scaled to ${finalLength.toFixed(2)} m`
  good ? ok(msg) : bad(msg)
}

console.log('\n--- a Tomcat with its wings swept back still resolves ---')
{
  // Swept wings make the span 11.7 m against a 19.1 m length, so the length is
  // now clearly the longest axis. The symmetry test must still agree.
  const pts = buildAircraft({ spanM: 11.7 })
  const d = analyseAircraftGeometry(pts)
  truthy(d.lengthAxis === 'z', 'fuselage axis still found with the wings swept')
  truthy(noseEndsAtMinusZ(pts, d), 'nose still resolved to -Z')
}

console.log('\n--- degenerate input is refused rather than guessed at ---')
{
  truthy(!analyseAircraftGeometry([]).ok, 'empty geometry is rejected')
  truthy(!analyseAircraftGeometry([0, 0, 0, 1, 1, 1]).ok, 'two points are rejected')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall auto-fit checks passed\n')
process.exit(fails ? 1 : 0)
