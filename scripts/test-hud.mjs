#!/usr/bin/env node
/**
 * HUD combiner geometry.
 *
 *   node scripts/test-hud.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * The symbology used to be drawn edge to edge across the window, which made it
 * a game overlay rather than a head-up display: airspeed out by your left knee,
 * a pitch ladder spanning ninety degrees of sky, and no practice at all of the
 * one skill the thing exists to build — flying the aeroplane by what is inside
 * a small bright circle about twenty degrees across.
 *
 * Confining it to the glass is a few lines of clipping. Getting the SIZE of
 * that glass right is trigonometry, and trigonometry that is wrong by a factor
 * looks perfectly plausible on screen — a HUD twice the size it should be is
 * still a HUD, just one teaching the wrong sight picture. So the sizing is
 * checked against angles here rather than eyeballed against a screenshot.
 */

import {
  HUD_ASPECT,
  HUD_DEPRESSION_DEG,
  HUD_FOV_DEG,
  combinerOnScreen,
  combinerRect,
  hudRadiusPx,
  layoutBox,
  offBoresightFraction,
  roundedRectPath,
} from '../src/hud/combiner.js'
import { VIEW_SETUP } from '../src/scene/viewControl.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

const H = 1000 // a 1000 px tall window, so pixels read as per-mille

/* ------------------------------------------------------------------ */

console.log('\n--- the glass is the size the optics make it ---')
{
  // A HUD is collimated, so its apparent size is an ANGLE. The check that
  // matters is that the pixel radius really is the tangent ratio, not a
  // degrees-per-pixel approximation — those agree at the centre of the screen
  // and diverge everywhere else, which is where the HUD is the moment the
  // pilot looks anywhere.
  const camFov = 58
  const r = hudRadiusPx(camFov, H)
  const exact = (H / 2) * (Math.tan((HUD_FOV_DEG * Math.PI) / 360) / Math.tan((camFov * Math.PI) / 360))
  truthy(Math.abs(r - exact) < 1e-9, `radius is the tangent ratio (${r.toFixed(1)} px of ${H})`)

  // Sanity in human terms, and the number the whole change is judged on: the
  // combiner has to be about the size of the piece of glass drawn in the
  // cockpit model, which is a quarter of the window's height.
  const fraction = (2 * r) / H
  truthy(
    fraction > 0.22 && fraction < 0.32,
    `and the combiner spans ${(fraction * 100).toFixed(0)}% of the window height (want 22-32%)`,
  )

  // And it is a PLATE, not a porthole: wider than tall, like the thing in the
  // aeroplane. The circular version left the widest part of the glass unused
  // and trimmed the symbology on a curve no real frame has.
  const rect = combinerRect(r)
  truthy(rect.halfW > rect.halfH, `wider than tall (${HUD_ASPECT}:1)`)
  truthy(
    (2 * rect.halfW) / H > 0.26 && (2 * rect.halfW) / H < 0.40,
    `spanning ${((2 * rect.halfW) / H * 100).toFixed(0)}% of the window height across`,
  )
  // The horizontal field lands near the AN/AVG-8's quoted 20 degrees, which is
  // two numbers agreeing from opposite directions.
  const hFov = HUD_FOV_DEG * HUD_ASPECT
  truthy(hFov > 17 && hFov < 22, `a ${hFov.toFixed(1)} degree horizontal field`)

  // The old behaviour, for contrast: the symbology reached the window edges.
  truthy(fraction < 0.75, 'which is emphatically not the whole screen')
}

console.log('\n--- it scales with zoom, because angles do ---')
{
  // Narrowing the camera's field of view magnifies the world, and the HUD is
  // drawn over that world — so it has to magnify with it. A combiner that
  // stayed a fixed number of pixels would slide off the symbology it overlays.
  const wide = hudRadiusPx(70, H)
  const narrow = hudRadiusPx(30, H)
  truthy(narrow > wide, `zooming in grows the glass (${wide.toFixed(0)} -> ${narrow.toFixed(0)} px)`)

  // And it does so by exactly the magnification, not approximately.
  const magnification =
    Math.tan((70 * Math.PI) / 360) / Math.tan((30 * Math.PI) / 360)
  truthy(
    Math.abs(narrow / wide - magnification) < 1e-9,
    `by exactly the magnification (${magnification.toFixed(2)}x)`,
  )

  // Across the cockpit view's whole zoom range it stays a sane size.
  // Across the cockpit view's whole zoom range it stays a usable size. Zoomed
  // all the way out the glass is small, which is correct and is exactly what
  // pulling back to a fish-eye view of your own cockpit would do.
  const [lo, hi] = VIEW_SETUP.cockpit.fovRange
  for (const fov of [lo, 58, hi]) {
    const f = (2 * hudRadiusPx(fov, H)) / H
    truthy(f > 0.14 && f < 0.9, `at ${fov} deg of view the HUD is ${(f * 100).toFixed(0)}% of the window`)
  }
}

console.log('\n--- the symbology fits on the glass ---')
{
  const r = hudRadiusPx(58, H)
  const rect = combinerRect(r)
  const box = layoutBox(rect)

  // The layout box is what the tapes and the heading scale are laid out in. Its
  // corners are allowed outside the circle — HUD symbology is trimmed by the
  // glass, not inscribed in it — but the places symbols actually sit must be
  // inside, or the airspeed is clipped in half and nobody can read it.
  //
  // The airspeed tape line sits at 28% of the box width from centre, and its
  // readout window hangs 54 px outboard of that at full scale.
  const scale = Math.min(Math.max(box.h / 380, 0.8), 1)
  const tapeX = box.w * 0.28 + 54 * scale
  truthy(
    tapeX < rect.halfW,
    `the airspeed readout stays on the glass (${tapeX.toFixed(0)} px inside ${rect.halfW.toFixed(0)})`,
  )

  // The heading tape sits at 40% of the box height above centre and is ~22 px
  // tall above its baseline.
  const hdgY = box.h * 0.4 + 22 * scale
  truthy(
    hdgY < rect.halfH,
    `the heading tape stays on the glass (${hdgY.toFixed(0)} px inside ${rect.halfH.toFixed(0)})`,
  )

  // Type has to shrink with the glass, or the labels come out larger than the
  // instrument they belong to — but not below legibility.
  truthy(scale >= 0.8 && scale <= 1, `and the type scales to ${(scale * 100).toFixed(0)}%`)

  // A HUD character is about a thirtieth of the combiner's diameter. Much
  // smaller and it is not legible at a glance, which is the only way anyone
  // reads a HUD; much larger and the symbology crowds the view it overlays.
  const charPx = 14 * scale
  const ratio = (2 * r) / charPx
  truthy(
    ratio > 20 && ratio < 34,
    `the value readout is 1/${ratio.toFixed(0)} of the glass (${charPx.toFixed(1)} px; want 1/20 to 1/34)`,
  )
}

console.log('\n--- the frame is a rounded rectangle, traced by hand ---')
{
  // `CanvasRenderingContext2D.roundRect` is recent enough that a browser one
  // release behind would throw and take the whole HUD with it, so the path is
  // traced explicitly. Explicit means it can be wrong, so: record the calls and
  // check the shape closes and stays inside its own bounds.
  const calls = []
  const stub = new Proxy(
    {},
    { get: (_t, k) => (...args) => calls.push([k, ...args]) },
  )
  const rect = combinerRect(hudRadiusPx(58, H))
  roundedRectPath(stub, 500, 400, rect.halfW, rect.halfH, rect.corner)

  truthy(calls[0][0] === 'beginPath', 'it starts a path')
  truthy(calls[calls.length - 1][0] === 'closePath', 'and closes it')
  truthy(calls.filter((c) => c[0] === 'arcTo').length === 4, 'with four rounded corners')

  // Every coordinate the path touches has to be inside the rectangle it is
  // describing, or the clip lets symbology out past the frame.
  let worst = 0
  for (const [, ...args] of calls) {
    for (let i = 0; i + 1 < args.length; i += 2) {
      const dx = Math.abs(args[i] - 500) - rect.halfW
      const dy = Math.abs(args[i + 1] - 400) - rect.halfH
      worst = Math.max(worst, dx, dy)
    }
  }
  truthy(worst <= 1e-9, `and never strays outside its own bounds (worst ${worst.toFixed(3)} px)`)

  // A corner radius bigger than the box would invert the path into knots.
  const squat = { halfW: 10, halfH: 4 }
  const c2 = []
  roundedRectPath(
    new Proxy({}, { get: (_t, k) => (...a) => c2.push([k, ...a]) }),
    0, 0, squat.halfW, squat.halfH, 999,
  )
  let bad2 = 0
  for (const [, ...args] of c2) {
    for (let i = 0; i + 1 < args.length; i += 2) {
      bad2 = Math.max(bad2, Math.abs(args[i]) - squat.halfW, Math.abs(args[i + 1]) - squat.halfH)
    }
  }
  truthy(bad2 <= 1e-9, 'an absurd corner radius is clamped, not honoured')
}

console.log('\n--- the glass hangs below the boresight ---')
{
  // A combiner is not centred on the aircraft's waterline and should not be.
  // A carrier approach is flown at nearly eight degrees nose up on a three and
  // a half degree flight path, so the flight path marker — the one symbol you
  // are actually flying — sits about eleven degrees BELOW the boresight.
  const rect = combinerRect(hudRadiusPx(58, H))
  truthy(rect.centreDy > 0, `the glass centre is below the boresight (${rect.centreDy.toFixed(1)} px)`)

  const pxPerDeg = (2 * rect.halfH) / HUD_FOV_DEG
  const belowBoresight = (rect.halfH + rect.centreDy) / pxPerDeg
  const aboveBoresight = (rect.halfH - rect.centreDy) / pxPerDeg
  console.log(
    `  ${aboveBoresight.toFixed(1)} deg of glass above the boresight, ` +
      `${belowBoresight.toFixed(1)} below`,
  )

  // More glass below the nose than above it, which is the point of depressing
  // the axis: everything a HUD is used for is below the nose.
  truthy(belowBoresight > aboveBoresight, 'there is more glass below the nose than above')
  truthy(aboveBoresight > 3, `and the boresight is still on it (${aboveBoresight.toFixed(1)} deg above)`)
  truthy(HUD_DEPRESSION_DEG > 0 && HUD_DEPRESSION_DEG < 5, 'the depression is a tilt, not a relocation')

  // THE APPROACH MARKER DOES NOT FIT, and that is a fact about the aeroplane
  // rather than a bug in the numbers. On speed the Tomcat carries 7.8 degrees
  // of pitch on a 3.5 degree flight path, so the flight path marker sits eleven
  // degrees below the nose — off the bottom of a 17.8 degree combiner however
  // it is aimed. It is why an F-14 approach is flown on the indexer and the
  // ball. This check exists so that if someone later widens the glass until it
  // does fit, they find out they have invented an aeroplane.
  const FPM_BELOW_BORESIGHT_DEG = 7.8 + 3.5
  truthy(
    belowBoresight < FPM_BELOW_BORESIGHT_DEG,
    `the on-speed flight path marker is off the bottom, as it is in the aeroplane ` +
      `(${FPM_BELOW_BORESIGHT_DEG.toFixed(1)} deg down, ${belowBoresight.toFixed(1)} of glass)`,
  )
  // Which is only acceptable because the display says so — a marker silently
  // parked against the frame still reads as "this is where you are going".
  const hudSrc = readFileSync(join(ROOT, 'src/hud/HUD.js'), 'utf8')
  truthy(/caged\s*=/.test(hudSrc) && /setLineDash\(caged/.test(hudSrc),
    'and the marker is drawn dashed when it is caged, not silently parked')
}

console.log('\n--- it belongs to the aeroplane, not the screen ---')
{
  const rect = combinerRect(hudRadiusPx(58, H))
  const W = 1800

  // Looking straight ahead: on screen.
  truthy(combinerOnScreen(W / 2, H / 2, rect, W, H), 'looking ahead, the HUD is there')

  // Looking over your shoulder in the break: the glass has gone off the side of
  // the windscreen and the HUD must go with it, rather than leaving a tape
  // stranded at the edge of the canopy.
  truthy(!combinerOnScreen(-rect.halfW - 40, H / 2, rect, W, H), 'looking hard left, it is gone')
  truthy(!combinerOnScreen(W + rect.halfW + 40, H / 2, rect, W, H), 'and hard right')
  truthy(!combinerOnScreen(W / 2, -rect.halfH - 40, rect, W, H), 'and looking up over the canopy bow')

  // Partly on is still on: a HUD half off the side of the screen shows its
  // other half, which is exactly what happens as you turn away from it.
  truthy(
    combinerOnScreen(-rect.halfW * 0.5, H / 2, rect, W, H),
    'and halfway off, half of it is still drawn',
  )
}

console.log('\n--- what is on the glass and what is off it ---')
{
  // The pitch ladder runs to 40 degrees; the glass sees 10 either side of
  // boresight. Everything past that has to be trimmed rather than drawn, which
  // is the clip's job — but the arithmetic that decides it is worth stating.
  truthy(offBoresightFraction(0) === 0, 'boresight is dead centre')
  truthy(offBoresightFraction(HUD_FOV_DEG / 2) === 1, 'the edge of the glass is 1.0')
  truthy(offBoresightFraction(40) > 1, 'a 40 degree ladder bar is off the glass, as it should be')

  // The horizon bar is drawn 2.2x the ladder half-width either side of the
  // nose, so it runs off both edges — which is right: the horizon does not stop
  // at the HUD.
  truthy(offBoresightFraction(14) > 1, 'and the horizon bar runs off both edges')

  // The ladder bars themselves are on, and so are their labels — the label
  // hangs about a dozen pixels further out than the bar it belongs to, and it
  // is the label that collides with the airspeed, not the bar.
  const r = hudRadiusPx(58, H)
  const pxPerDeg = (2 * r) / HUD_FOV_DEG
  const box = layoutBox(combinerRect(r))
  const scale = Math.min(Math.max(box.h / 380, 0.8), 1)
  const labelOuterPx = 3.2 * pxPerDeg + 6 * scale + 13 * scale
  const tapeInnerPx = box.w * 0.28
  truthy(
    labelOuterPx < tapeInnerPx,
    `the ladder labels stop inboard of the airspeed ` +
      `(${labelOuterPx.toFixed(0)} px vs the tape at ${tapeInnerPx.toFixed(0)})`,
  )
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall HUD checks passed\n')
process.exit(fails ? 1 : 0)
