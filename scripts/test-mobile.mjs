#!/usr/bin/env node
/**
 * Mobile: device tiering, and the on-screen controls.
 *
 *   node scripts/test-mobile.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * A phone cannot fail loudly here. If the tier logic sends a handset down the
 * desktop path it does not error — it renders a 115,000-triangle wave tile at
 * three times the CSS resolution and runs at nine frames a second, which reads
 * as "the site is slow" rather than as a bug with a cause. And if the touch
 * layer names a binding that does not exist, the button is drawn, styled, sized
 * for a finger, and does nothing at all when pressed.
 *
 * Both are checkable without a browser, so they are checked here.
 */

import {
  TIER,
  detect,
  TIER_SETTINGS,
  needsTouchControls,
  observedTouch,
  pickTier,
  touchOverride,
} from '../src/util/device.js'
import { GLANCE, HELD, PAD, TOUCH_BINDS, VIEWS } from '../src/input/TouchControls.js'
import { BINDS } from '../src/input/DcsKeymap.js'
import { STEPS } from '../src/procedures/steps.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

/** Devices, as their browsers describe themselves. */
const DEVICES = {
  'iPhone 15': { coarsePointer: true, maxTouchPoints: 5, pixelRatio: 3, shortSideCss: 393, cores: 6, memoryGb: null },
  'Pixel 8': { coarsePointer: true, maxTouchPoints: 5, pixelRatio: 2.6, shortSideCss: 412, cores: 8, memoryGb: 8 },
  'budget Android': { coarsePointer: true, maxTouchPoints: 5, pixelRatio: 2, shortSideCss: 360, cores: 4, memoryGb: 4 },
  'iPad Pro': { coarsePointer: true, maxTouchPoints: 5, pixelRatio: 2, shortSideCss: 834, cores: 8, memoryGb: null },
  'MacBook Pro': { coarsePointer: false, maxTouchPoints: 0, pixelRatio: 2, shortSideCss: 1050, cores: 10, memoryGb: 8 },
  'desktop 1080p': { coarsePointer: false, maxTouchPoints: 0, pixelRatio: 1, shortSideCss: 1080, cores: 8, memoryGb: 8 },
  'touchscreen laptop': { coarsePointer: false, maxTouchPoints: 10, pixelRatio: 1.5, shortSideCss: 900, cores: 8, memoryGb: 8 },
}

/* ------------------------------------------------------------------ */

console.log('\n--- who gets on-screen controls ---')
{
  // The failure that matters is one-directional. Giving a laptop buttons it
  // does not need costs a corner of the screen; withholding them from a phone
  // means the trainer asks for the gear and offers no way to lower it.
  for (const name of ['iPhone 15', 'Pixel 8', 'budget Android', 'iPad Pro']) {
    truthy(needsTouchControls(DEVICES[name]), `${name} gets them`)
  }
  truthy(!needsTouchControls(DEVICES['MacBook Pro']), 'a trackpad laptop does not')
  truthy(!needsTouchControls(DEVICES['desktop 1080p']), 'nor a desktop')

  // A touchscreen laptop gets them too, deliberately: they fold away and the
  // keyboard is untouched.
  truthy(needsTouchControls(DEVICES['touchscreen laptop']), 'a touchscreen laptop does, and that is fine')
}

console.log('\n--- and when the guess is wrong ---')
{
  // `pointer: coarse` is false on Android in "Desktop site" mode, on a few
  // Windows tablets, and in some in-app webviews. When the prediction misses,
  // the result is the worst failure this app has: a phone showing a trainer
  // that asks you to lower the gear, nothing on screen to do it with, and no
  // hint that anything is missing. So there are two corrections.

  // ONE: a device that emits a touch event IS a touch device. Not a guess.
  const lying = { coarsePointer: false, maxTouchPoints: 0, pixelRatio: 3, shortSideCss: 393, cores: 6, memoryGb: null }
  truthy(!needsTouchControls(lying), 'a phone claiming to be a desktop fools the prediction')
  truthy(observedTouch({ pointerType: 'touch' }), 'but the first finger gives it away')
  truthy(observedTouch({ pointerType: 'pen' }), 'and so does a stylus')
  truthy(!observedTouch({ pointerType: 'mouse' }), 'while a mouse does not')
  truthy(!observedTouch(undefined), 'and nothing at all is not a finger')

  // TWO: an explicit override, so a device this file is wrong about is one
  // query string away from working rather than one deploy.
  truthy(touchOverride('?touch=1') === true, '?touch=1 forces them on')
  truthy(touchOverride('?touch=0') === false, '?touch=0 forces them off')
  truthy(touchOverride('?a=1&touch=off') === false, 'and it is found among other parameters')
  truthy(touchOverride('') === null, 'no parameter means no opinion')
  truthy(touchOverride('?touching=1') === null, 'and a similar-looking one is not mistaken for it')

  // And OFF has to mean off. The first version let the next tap turn them back
  // on through the observation path, so the one flag whose entire job is to
  // force the keyboard path on a machine with a touchscreen could not survive
  // being touched.
  const off = detect({ location: { search: '?touch=0' }, matchMedia: () => ({ matches: true }),
    navigator: { maxTouchPoints: 5, hardwareConcurrency: 6 }, devicePixelRatio: 3,
    innerWidth: 844, innerHeight: 390 })
  truthy(off.touch === false, '?touch=0 on a real phone still reports no touch controls')
  truthy(off.touchLocked === true, 'and locks, so a finger cannot undo it')

  const on = detect({ location: { search: '' }, matchMedia: () => ({ matches: true }),
    navigator: { maxTouchPoints: 5, hardwareConcurrency: 6 }, devicePixelRatio: 3,
    innerWidth: 844, innerHeight: 390 })
  truthy(on.touchLocked === false, 'while an ordinary phone is not locked either way')
}

console.log('\n--- how hard each device is pushed ---')
{
  for (const [name, env] of Object.entries(DEVICES)) {
    const tier = pickTier(env)
    const s = TIER_SETTINGS[tier]
    console.log(
      `  ${name.padEnd(20)} ${tier.padEnd(7)} ` +
        `${String(s.oceanSegments).padStart(3)}² sea grids, ` +
        `dpr <=${s.maxPixelRatio}, shadows ${s.shadows ? 'on' : 'off'}`,
    )
  }

  truthy(pickTier(DEVICES['iPhone 15']) === TIER.LOW, 'a phone gets the cheap tier')
  truthy(pickTier(DEVICES['budget Android']) === TIER.LOW, 'and so does a cheap one')
  truthy(pickTier(DEVICES['desktop 1080p']) === TIER.HIGH, 'a desktop gets everything')
  truthy(pickTier(DEVICES['MacBook Pro']) === TIER.HIGH, 'and so does a real laptop')

  // A tablet is not a phone and not a desktop, and the middle tier exists so it
  // does not have to be treated as either.
  truthy(pickTier(DEVICES['iPad Pro']) !== TIER.HIGH, 'a tablet is not pushed like a desktop')

  // Core count alone is a weak signal: a desktop in a VM reports the same 4 as
  // a cheap handset. A big screen driven by a mouse should not be dropped to
  // the bottom tier on that number.
  const vm = { coarsePointer: false, maxTouchPoints: 0, pixelRatio: 1, shortSideCss: 1080, cores: 4, memoryGb: 8 }
  truthy(pickTier(vm) !== TIER.LOW, `a four-core desktop is not treated as a phone (${pickTier(vm)})`)
  const cheapPhone = { coarsePointer: true, maxTouchPoints: 5, pixelRatio: 2, shortSideCss: 360, cores: 4, memoryGb: 4 }
  truthy(pickTier(cheapPhone) === TIER.LOW, 'but a four-core phone still is')
}

console.log('\n--- the cheap tier is actually cheap ---')
{
  const hi = TIER_SETTINGS[TIER.HIGH]
  const lo = TIER_SETTINGS[TIER.LOW]

  // The sea is the heaviest thing in the frame and its cost is the SQUARE of the
  // segment count, which is the whole reason this knob is worth having.
  const saving = 1 - (lo.oceanSegments / hi.oceanSegments) ** 2
  truthy(saving > 0.7, `the sea drops ${(saving * 100).toFixed(0)}% of its triangles (want 70%+)`)

  // Pixels are the other multiplier, and on a phone it is the bigger one: a
  // handset reports a ratio of 3, so "native" is nine times a 1x display.
  const pixels = (lo.maxPixelRatio / 3) ** 2
  truthy(pixels < 0.3, `and asks for ${(pixels * 100).toFixed(0)}% of the pixels a 3x screen would (want <30%)`)

  truthy(lo.shadows === false, 'no shadow pass')
  truthy(hi.shadows === true, 'but a desktop keeps it')

  // Thinning the sky must not empty it — the clouds overhead in the break are
  // the ones that make the pattern feel like it is moving.
  truthy(lo.cloudClumps >= 8, `and the sky keeps ${lo.cloudClumps} clumps, not none`)
}

console.log('\n--- every on-screen button presses something real ---')
{
  // A button naming a binding that does not exist is drawn, styled, sized for a
  // finger, and silent. Exactly the bug the keyboard has a test for.
  for (const bind of TOUCH_BINDS) {
    if (!BINDS[bind]) bad(`the touch pad has a button for "${bind}", which is not a binding`)
  }
  ok(`all ${TOUCH_BINDS.length} touch buttons name a real DCS binding`)

  // Held buttons must be bindings the keyboard also treats as held, or the
  // throttle latches open the first time somebody taps it.
  for (const { bind } of HELD) {
    truthy(!!BINDS[bind]?.held, `"${bind}" is a hold-to-act binding on the keyboard too`)
  }
  // And the tap-once buttons must NOT be, or every press latches.
  for (const { bind } of PAD) {
    if (BINDS[bind]?.held) bad(`"${bind}" is a held binding but is on the tap pad`)
  }
  ok('and no held binding is on the tap-once pad')

  // On the glass, not in the drawer: a look at the airspeed that takes three taps
  // is not a glance.
  truthy(!!BINDS[GLANCE.bind] && !BINDS[GLANCE.bind].held, 'the gauges button is a real binding, and a tap')
  truthy(!TOUCH_BINDS.includes(GLANCE.bind), 'and is not in the drawer as well')

  truthy(VIEWS.length === 6, `all six camera views are reachable (${VIEWS.length})`)
}

console.log('\n--- you can complete a pattern with the controls provided ---')
{
  // The real test of the touch layer: every step the trainer will ever ASK for
  // has to be doable. The primary button covers this by construction — it
  // presses whatever the current step names — but the pad is what you use to
  // work ahead or to undo, so a step whose key is missing from it is a step you
  // cannot take early.
  const needed = [...new Set(STEPS.map((s) => s.key).filter(Boolean))]
  const missing = needed.filter((k) => !TOUCH_BINDS.includes(k))

  console.log(`  ${needed.length} distinct commands across the whole checklist`)
  if (missing.length) {
    bad(`not on the pad: ${missing.join(', ')} — reachable only via the primary button`)
  } else {
    ok('every command the checklist asks for is on the pad as well')
  }

  // The ball call is the one that would be most embarrassing to leave out: it
  // is a permanent hold at the ramp if you cannot press it.
  truthy(TOUCH_BINDS.includes('comms'), 'including the ball call, which otherwise holds you at the ramp')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall mobile checks passed\n')
process.exit(fails ? 1 : 0)
