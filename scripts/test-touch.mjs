#!/usr/bin/env node
/**
 * Touch button behaviour, and the procedure rules that go with it.
 *
 *   node scripts/test-touch.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * test-mobile.mjs checks that every button NAMES something real. That was true
 * all along of a trainer no phone could finish: the big button pressed Page
 * Down for THROTTLES IDLE and never let it go, so the levers were pulled back
 * for good, and the downwind waited for power that could not be added.
 *
 * So this presses the buttons. The DOM is a stand-in, just enough of one to
 * carry the listeners; the buttons, the controls, the trainer and the pattern
 * are the real ones.
 */

/* ---- the least DOM that will do ---------------------------------------- */

function element() {
  const classes = new Set()
  const listeners = {}
  const children = {}
  const el = {
    dataset: {},
    style: { setProperty() {} },
    disabled: false,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle(c, on = !classes.has(c)) {
        on ? classes.add(c) : classes.delete(c)
        return on
      },
    },
    setAttribute() {},
    appendChild() {},
    remove() {},
    blur() {},
    setPointerCapture() {},
    querySelector: (sel) => (children[sel] ??= element()),
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    fire(type, props = {}) {
      const e = { pointerId: 1, detail: 1, preventDefault() {}, stopPropagation() {}, ...props }
      for (const fn of listeners[type] ?? []) fn(e)
    },
  }
  return el
}
globalThis.document = { createElement: element, body: element() }
globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 844, innerHeight: 390 }

const { readFileSync } = await import('node:fs')
const { TouchControls, TOUCH_BINDS, GRID_COLUMNS } = await import('../src/input/TouchControls.js')
const { DcsKeymap, BINDS } = await import('../src/input/DcsKeymap.js')
const { Carrier } = await import('../src/world/Carrier.js')
const { RailsFlight } = await import('../src/rails/RailsFlight.js')
const { PilotControls } = await import('../src/procedures/PilotControls.js')
const { ProcedureTrainer } = await import('../src/procedures/ProcedureTrainer.js')

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))
const DT = 1 / 60

// The buttons time taps on the real clock and this runs a pass in a fraction of
// a second, so the clock has to keep pace with the frames.
let clockMs = 0
performance.now = () => clockMs

/** The app, minus the graphics. The frame order is main.js's. */
function rig(startLeg = 'INITIAL') {
  const carrier = new Carrier()
  const controls = new PilotControls()
  const trainer = new ProcedureTrainer()
  const rails = new RailsFlight(carrier, (id) => trainer.canLeaveLeg(id))
  rails.reset(startLeg)
  controls.reset({ dirty: startLeg === 'GROOVE' })
  trainer.reset(startLeg)

  const pressed = []
  const press = (id) => {
    pressed.push(id)
    const message = controls.press(id, { simTime: rails.time, inGroove: rails.leg.id === 'GROOVE' })
    if (BINDS[id]?.held) controls.hold(id, true)
    return message
  }
  const touch = new TouchControls(element(), press, (id) => {
    if (BINDS[id]?.held) controls.hold(id, false)
  })
  touch.setEnabled(true)

  const r = { carrier, controls, trainer, rails, touch, press, pressed }
  r.frame = () => {
    clockMs += DT * 1000
    const scaled = DT * trainer.timeScale
    carrier.update(scaled)
    rails.step(scaled)
    controls.update(DT, rails.state.weightOnWheels)
    controls.writeInto(rails.state)
    trainer.update(DT, rails, controls)
    const g = trainer.snapshot(rails, controls)
    touch.update(g.current, g.overdue)
    return g
  }
  /** Frames until `when` is true, or false if it never is. */
  r.until = (when, seconds = 400, each = () => {}) => {
    for (let i = 0; i < seconds / DT; i++) {
      const g = r.frame()
      if (when(g)) return g
      each(g)
    }
    return false
  }
  return r
}

console.log('\n--- a whole pass on the big button and nothing else ---')
{
  // A thumb with half a second of reaction time, that reads HOLD and holds.
  const r = rig()
  let cooldown = 0
  let down = false
  const done = r.until(
    () => r.rails.isComplete,
    600,
    (g) => {
      const held = BINDS[g.current?.bindId]?.held
      if (down) {
        // Let go once the button has moved on to something else.
        if (g.current?.bindId !== down) {
          r.touch.primary.fire('pointerup')
          down = false
          cooldown = 30
        }
      } else if (g.current?.bindId && !g.current.optional && --cooldown < 0) {
        r.touch.primary.fire('pointerdown')
        if (held) down = g.current.bindId
        else r.touch.primary.fire('pointerup')
        cooldown = 30
      }
    },
  )
  truthy(done, 'lands — no keyboard, no drawer')
  if (down) r.touch.primary.fire('pointerup')
  truthy(r.controls._held.size === 0, 'with nothing left held down behind it')
  const d = r.trainer.debrief(r.rails)
  truthy(d.missed.length === 0 && d.late.length === 0, `on time for ${d.onTime} of ${d.total}`)
  truthy(d.grade === 'AHEAD OF THE JET', `so the top grade can be earned by reading the card ("${d.grade}")`)
}

console.log('\n--- the release belongs to the press ---')
{
  const r = rig()
  r.touch._currentBind = 'throttleDown'
  r.touch.primary.fire('pointerdown')
  truthy(r.controls.isHeld('throttleDown'), 'finger down on THROTTLES IDLE holds the lever')
  r.touch._currentBind = 'brakeIn'
  r.touch.primary.fire('pointerup')
  truthy(!r.controls.isHeld('throttleDown'), 'and lets go of it, whatever the button says by then')

  const key = r.touch.keys.throttleUp
  key.fire('pointerdown', { pointerId: 1 })
  key.fire('pointerdown', { pointerId: 2 })
  key.fire('pointerup', { pointerId: 2 })
  truthy(r.controls.isHeld('throttleUp'), 'a second finger brushing it does not drop it')
  key.fire('pointerup', { pointerId: 1 })
  truthy(!r.controls.isHeld('throttleUp'), 'the first finger lifting does')

  key.fire('pointerdown')
  r.touch.releaseAll()
  truthy(!r.controls.isHeld('throttleUp'), 'and turning the phone away lets go of everything')
}

console.log('\n--- one tap is one item ---')
{
  const r = rig()
  r.touch._currentBind = 'hook'
  r.touch.primary.fire('pointerdown')
  r.touch.primary.fire('pointerup')
  r.touch._currentBind = 'sas'
  r.touch.primary.fire('pointerdown')
  r.touch.primary.fire('pointerup')
  truthy(r.pressed.join() === 'hook', 'a double tap on HOOK DOWN does not also throw the SAS switch')

  r.touch.keys.gearDown.fire('click', { detail: 0 })
  truthy(r.controls.gearCmd === 1, 'a button works from a keyboard or a screen reader')
  r.touch.keys.gearUp.fire('click', { detail: 1 })
  truthy(r.controls.gearCmd === 1, 'and the click after a real tap is not a second press')
}

console.log('\n--- the gauges button ---')
{
  const r = rig()
  r.touch.glance.fire('pointerdown')
  r.touch.glance.fire('pointerup')
  truthy(r.pressed.join() === 'glance', 'one tap is one glance')
  truthy(r.controls.press('glance') === null, 'which the aeroplane knows nothing about')
}

console.log('\n--- with nothing to press it is a label ---')
{
  const r = rig()
  const idle = () => r.touch.primary.classList.contains('idle')
  r.touch.update({ bindId: 'throttleUp', title: 'POWER', key: 'Page Up' }, false)
  truthy(!idle() && !r.touch.primary.disabled, 'a step to do is a button')
  r.touch.primary.fire('pointerdown')
  r.touch.update({ bindId: null, title: 'CROSS CHECK', informational: true }, false)
  truthy(idle() && r.touch.primary.classList.contains('down'), 'a check comes up with the thumb still on it')
  truthy(!r.touch.primary.disabled && r.controls.isHeld('throttleUp'), 'and it keeps the lever until the thumb lifts')
  r.touch.primary.fire('pointerup')
  r.touch.update({ bindId: null, title: 'CROSS CHECK', informational: true }, false)
  truthy(r.touch.primary.disabled && !r.controls.isHeld('throttleUp'), 'which is when it lets go')
  // The stylesheet has the shape: small only when both of these are so, and a
  // moment late, so a second tap does not land on the view behind.
  const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const rule = css.match(/#touchdo\.idle:not\(\.down\) \{[^}]*\}/)?.[0] ?? ''
  truthy(/width: 196px/.test(rule) && /transition: width [\d.]+s 0\.6s/.test(rule), 'and only then does it shrink')
}

console.log('\n--- the drawer is a grid ---')
{
  truthy(
    TOUCH_BINDS.length % GRID_COLUMNS === 0,
    `${TOUCH_BINDS.length} buttons fill ${TOUCH_BINDS.length / GRID_COLUMNS} rows of ${GRID_COLUMNS} exactly`,
  )
  truthy(new Set(TOUCH_BINDS).size === TOUCH_BINDS.length, 'and none is there twice')
  const need = ['restart', 'startGroove', 'pause', 'recentre']
  truthy(need.every((b) => TOUCH_BINDS.includes(b)), 'a phone can restart, pause and recentre')
}

console.log('\n--- done has to stay done ---')
{
  const r = rig()
  const auto = (g) => {
    const id = g.current?.bindId
    for (const h of ['throttleUp', 'throttleDown']) if (h !== id) r.controls.hold(h, false)
    if (id) r.press(id)
  }
  r.until((g) => g.legId === 'APPROACH_TURN', 400, auto)
  truthy(r.trainer.progress['dw-gear'].done, 'gear down on the downwind is ticked')
  for (const id of ['gearUp', 'flapsUp', 'hook']) r.press(id)
  const g = r.frame()
  truthy(!r.trainer.progress['dw-gear'].done, 'raise it in the turn and the tick comes off')
  truthy(!r.controls.dlcArmed, 'and DLC does not stay armed with the flaps up')
  truthy(g.current.id === 'initial-hook', `the card asks again, first thing first (${g.current.title})`)
  truthy(g.checklist.some((c) => c.id === 'dw-gear'), 'and the item is back on the list')

  const stuck = r.until((s) => s.holding, 200)
  truthy(stuck && r.rails.leg.id === 'APPROACH_TURN', 'nobody gets into the groove like that')
  truthy(!!r.until(() => r.rails.isComplete, 400, auto), 'put them back and it carries on to the wires')
  truthy(r.controls.gearNorm > 0.98, 'on its wheels')
}

console.log('\n--- the ball is called in the groove ---')
{
  const r = rig()
  r.frame()
  truthy(/GROOVE/.test(r.press('comms')), 'calling it at the initial says when to call it')
  truthy(!r.controls.ballCalled, 'and does not use up the call')

  // Late, so the pattern has to stop for it at the ramp.
  const g = rig('GROOVE')
  g.until((s) => s.holding)
  for (let i = 0; i < 120; i++) g.frame()
  g.press('comms')
  g.until(() => g.rails.leg.id === 'TOUCHDOWN', 10)
  truthy(g.rails.wire === 3, `a late call still catches the ${g.rails.wire} wire, not one it coasted to`)
}

console.log('\n--- checks are shown before they are ticked ---')
{
  const r = rig()
  const shown = new Set()
  r.until(
    (g) => {
      if (g.current?.informational) shown.add(g.current.id)
      return g.legId === 'GROOVE'
    },
    400,
    (g) => {
      const id = g.current?.bindId
      for (const h of ['throttleUp', 'throttleDown']) if (h !== id) r.controls.hold(h, false)
      if (id) r.press(id)
      if (g.legId === 'DOWNWIND' && r.controls.gearCmd < 0.5 && r.trainer.progress['dw-checklist'].done) {
        bad('LANDING CHECKLIST ticked with the gear up')
      }
    },
  )
  truthy(shown.size === 5, `all five reach the card (${[...shown].join(', ')})`)
}

console.log('\n--- keyboards that are not American ---')
{
  const pressed = []
  const unbound = []
  const km = new DcsKeymap({ onPress: (id) => pressed.push(id), onUnbound: (c) => unbound.push(c) })
  const ev = (key, mods = {}) => {
    const e = {
      key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false,
      prevented: false, preventDefault() { this.prevented = true }, ...mods,
    }
    return e
  }

  km.keyDown('Minus', false, ev('\\', { ctrlKey: true, altKey: true }))
  truthy(pressed.at(-1) === 'comms', 'AltGr + ß on a German keyboard calls the ball')
  km.keyDown('Backslash', false, ev('\\', { ctrlKey: true }))
  truthy(unbound.at(-1) === 'Backslash', 'LCtrl + \\ on an American one is still nothing')
  km.keyDown('KeyQ', false, ev('a'))
  truthy(pressed.at(-1) === 'autoThrottle', 'the key printed A on a French keyboard is A')

  const save = ev('s', { ctrlKey: true })
  km.keyDown('KeyS', false, save)
  truthy(save.prevented, 'LCtrl + S straight after the hook does not open Save Page')
  const reload = ev('r', { ctrlKey: true })
  km.keyDown('KeyR', false, reload)
  truthy(!reload.prevented, 'and LCtrl + R still reloads')

  // Shift still down from the boards when Page Down lands.
  km.keyDown('PageDown', false, ev('PageDown', { shiftKey: true }))
  truthy(!km.isHeld('throttleDown'), 'LShift + Page Down is nothing')
  km.keyDown('PageDown', true, ev('PageDown'))
  truthy(km.isHeld('throttleDown'), 'until Shift comes up, and then the lever moves')
  km.keyDown('KeyG', true, ev('g'))
  truthy(pressed.at(-1) !== 'gearToggle', 'a toggle never wakes up like that')

  const t = new ProcedureTrainer()
  t.noteUnbound('KeyT', ['ctrl'])
  t.noteUnbound('KeyC', ['meta'])
  truthy(t.fumbles === 0, 'browser shortcuts are not wrong keys')
  truthy(!!t.noteUnbound('KeyJ', []) && t.fumbles === 1, 'and a key that is counted always says so')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall touch checks passed\n')
process.exit(fails ? 1 : 0)
