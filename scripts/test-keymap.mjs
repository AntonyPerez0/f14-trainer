#!/usr/bin/env node
/**
 * DCS key binding tests.
 *
 *   node scripts/test-keymap.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * The single promise this trainer makes is that the keys transfer. Learn
 * LCtrl+H here and the hook comes down in DCS. Break that and the trainer is
 * worse than nothing, because it will have taught confident wrong habits.
 *
 * The dangerous failure is not a missing bind — you would notice that in five
 * seconds. It is a bind that is too *generous*: accept plain H for the hook
 * and everyone learns plain H, which does nothing in the aeroplane they are
 * training for. So most of what is below is checking that the wrong keystroke
 * is rejected, not that the right one is accepted.
 */

import {
  BINDS,
  DcsKeymap,
  bindsForKey,
  isModifier,
  modRole,
  resolveBind,
} from '../src/input/DcsKeymap.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))
const eq = (got, want, m) => (got === want ? ok(m) : bad(`${m} — got ${got}, want ${want}`))

/* ------------------------------------------------------------------ */

console.log('\n--- the stock DCS bindings are what they should be ---')
{
  const expected = [
    ['gearToggle', 'KeyG', [], 'G'],
    ['gearDown', 'KeyG', ['shift'], 'LShift + G'],
    ['gearUp', 'KeyG', ['ctrl'], 'LCtrl + G'],
    ['flapsDown', 'KeyF', ['shift'], 'LShift + F'],
    ['flapsUp', 'KeyF', ['ctrl'], 'LCtrl + F'],
    ['brakeOut', 'KeyB', ['shift'], 'LShift + B'],
    ['brakeIn', 'KeyB', ['ctrl'], 'LCtrl + B'],
    ['hook', 'KeyH', ['ctrl'], 'LCtrl + H'],
    ['wheelBrakes', 'KeyW', [], 'W'],
    ['throttleUp', 'PageUp', [], 'Page Up'],
    ['throttleDown', 'PageDown', [], 'Page Down'],
    ['comms', 'Backslash', [], '\\'],
  ]
  for (const [id, code, mods, label] of expected) {
    const b = BINDS[id]
    const good =
      b && b.code === code && b.label === label && b.mods.length === mods.length &&
      mods.every((m) => b.mods.includes(m))
    good ? ok(`${label} -> ${id}`) : bad(`${label} -> ${id} (got ${JSON.stringify(b)})`)
  }
}

console.log('\n--- the hook is LCtrl+H and nothing else ---')
{
  // The one everybody gets wrong, and the reason the resolver matches
  // modifiers exactly rather than loosely.
  eq(resolveBind('KeyH', ['ctrl']), 'hook', 'LCtrl + H is the hook')
  eq(resolveBind('KeyH', []), null, 'plain H is NOT the hook')
  eq(resolveBind('KeyH', ['shift']), null, 'LShift + H is not the hook either')
  eq(resolveBind('KeyH', ['ctrl', 'shift']), null, 'LCtrl + LShift + H is not the hook')

  // And the hint that gets shown when someone presses plain H.
  const near = bindsForKey('KeyH')
  truthy(near.length === 1 && near[0].label === 'LCtrl + H', 'H maps to exactly one command, and we can name it')
}

console.log('\n--- a modifier never silently widens a bind ---')
{
  eq(resolveBind('KeyG', []), 'gearToggle', 'G alone toggles the gear')
  eq(resolveBind('KeyG', ['ctrl']), 'gearUp', 'LCtrl + G is gear UP, not the toggle')
  eq(resolveBind('KeyG', ['shift']), 'gearDown', 'LShift + G is gear DOWN')
  eq(resolveBind('KeyG', ['alt']), null, 'LAlt + G is nothing')
  eq(resolveBind('KeyG', ['ctrl', 'shift']), null, 'both modifiers is nothing')

  eq(resolveBind('KeyB', ['shift']), 'brakeOut', 'LShift + B puts the boards out')
  eq(resolveBind('KeyB', ['ctrl']), 'brakeIn', 'LCtrl + B brings them in')
  truthy(
    resolveBind('KeyB', ['shift']) !== resolveBind('KeyB', ['ctrl']),
    'and those are genuinely different commands, not the same toggle twice',
  )
}

console.log('\n--- right-hand modifiers work where left ones are bound ---')
{
  eq(modRole('ControlRight'), 'ctrl', 'RCtrl folds to ctrl')
  eq(modRole('ShiftRight'), 'shift', 'RShift folds to shift')
  eq(modRole('KeyH'), null, 'a letter is not a modifier')
  truthy(isModifier('ControlLeft') && !isModifier('KeyH'), 'modifier detection')
}

console.log('\n--- the listener tracks state the way a keyboard does ---')
{
  const pressed = []
  const released = []
  const unbound = []
  const km = new DcsKeymap({
    onPress: (id) => pressed.push(id),
    onRelease: (id) => released.push(id),
    onUnbound: (code, mods) => unbound.push(`${code}+${mods.join()}`),
  })

  km.keyDown('KeyH')
  eq(unbound.length, 1, 'plain H is reported as unbound rather than swallowed')
  eq(pressed.length, 0, 'and fires no command')

  km.keyDown('ControlLeft')
  km.keyDown('KeyH')
  eq(pressed.at(-1), 'hook', 'Ctrl then H drops the hook')

  km.keyUp('KeyH')
  km.keyUp('ControlLeft')
  eq(released.at(-1), 'hook', 'and releases cleanly')

  // Held commands.
  km.keyDown('PageDown')
  truthy(km.isHeld('throttleDown'), 'Page Down is held')
  km.keyDown('PageDown', true)
  eq(pressed.filter((p) => p === 'throttleDown').length, 1, 'auto-repeat does not re-fire it')
  km.keyUp('PageDown')
  truthy(!km.isHeld('throttleDown'), 'and released')

  // The bug that bites in every browser game: alt-tab away mid-press and the
  // key is still down forever, so the throttle runs to the stop on its own.
  km.keyDown('PageUp')
  truthy(km.isHeld('throttleUp'), 'Page Up held')
  km.clear()
  truthy(!km.isHeld('throttleUp'), 'losing focus releases everything')
  eq(released.at(-1), 'throttleUp', 'and tells the handler it happened')
}

console.log('\n--- releasing a key releases the command it started ---')
{
  // Ctrl+G is gear up. If the release were resolved by looking up the bind
  // again AFTER Ctrl was let go, it would resolve to gearToggle and release
  // the wrong command.
  const released = []
  const km = new DcsKeymap({ onRelease: (id) => released.push(id) })
  km.keyDown('ControlLeft')
  km.keyDown('KeyG')
  km.keyUp('ControlLeft')
  km.keyUp('KeyG')
  eq(released.at(-1), 'gearUp', 'the release is the command that was pressed, not what the key means now')
}

console.log('\n--- the seat keys on a European keyboard ---')
{
  const pressed = []
  const km = new DcsKeymap({ onPress: (id) => pressed.push(id) })
  km.keyDown('Slash', false, { key: '-', preventDefault() {} })
  eq(pressed.at(-1), 'seatDown', 'the key that types - lowers the seat, wherever it is')
  km.keyUp('Slash')
  km.keyDown('Slash', false, { key: '/', preventDefault() {} })
  eq(pressed.at(-1), 'help', 'and / is still the key list')
}

console.log('\n--- nothing collides ---')
{
  const seen = new Map()
  let collisions = 0
  for (const [id, b] of Object.entries(BINDS)) {
    const sig = `${b.code}|${[...b.mods].sort().join()}`
    if (seen.has(sig)) {
      bad(`${id} collides with ${seen.get(sig)} on ${b.label}`)
      collisions++
    }
    seen.set(sig, id)
  }
  if (!collisions) ok(`all ${Object.keys(BINDS).length} bindings are distinct`)

  // W is wheel brakes in DCS. It must not have been left as "pitch down" from
  // when this was a flyable simulator, or every rollout would pitch the nose.
  eq(resolveBind('KeyW', []), 'wheelBrakes', 'W is the wheel brakes, as in DCS')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall keymap checks passed\n')
process.exit(fails ? 1 : 0)
