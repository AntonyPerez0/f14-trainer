#!/usr/bin/env node
/**
 * Procedure trainer tests.
 *
 *   node scripts/test-procedures.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * The gating is the whole product. If a hold never lifts, the trainer bricks
 * itself in the break and the only escape is a page reload. If a hold never
 * *engages*, the aeroplane lands with the gear up and cheerfully awards you a
 * hundred per cent. Both failures are silent, both look like the program
 * working, and neither shows up in a screenshot.
 *
 * So three pilots are flown here: one who does everything correctly, one who
 * does nothing at all, and one who does everything but always a moment too
 * late. Between them they cover every branch that matters.
 */

import { Carrier } from '../src/world/Carrier.js'
import { RailsFlight } from '../src/rails/RailsFlight.js'
import { PilotControls } from '../src/procedures/PilotControls.js'
import { ProcedureTrainer } from '../src/procedures/ProcedureTrainer.js'
import { STEPS, STEPS_BY_LEG, radioFor } from '../src/procedures/steps.js'
import { LEG_IDS } from '../src/rails/legs.js'
import { BINDS, resolveBind } from '../src/input/DcsKeymap.js'

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

const DT = 1 / 60

/**
 * Fly a pass with a scripted pilot.
 *
 * @param {object} o
 * @param {'perfect'|'nothing'|'late'} o.style
 * @param {number} o.wallSeconds  real seconds to allow, so a deadlock is a
 *        failed assertion rather than a hung test run
 */
function fly({ style = 'perfect', wallSeconds = 600, startLeg = 'INITIAL' } = {}) {
  const carrier = new Carrier()
  const controls = new PilotControls()
  const trainer = new ProcedureTrainer()
  const rails = new RailsFlight(carrier, (legId) => trainer.canLeaveLeg(legId))

  rails.reset(startLeg)
  controls.reset({ dirty: startLeg === 'GROOVE' })
  trainer.reset(startLeg)

  let held = null
  let holdFrames = 0
  let apcInGroove = false
  let longestHold = 0
  let wallFrames = 0
  const legsSeen = []
  const holdsSeen = new Set()
  let lastLeg = null

  // The "late" pilot waits for the pattern to stop before doing anything.
  const willAct = (g) => {
    if (style === 'nothing') return false
    if (style === 'late') return g.holding
    // "required" declines anything the chart marks "if desired".
    if (style === 'required' && g.current?.optional) return false
    return true
  }

  for (let i = 0; i < wallSeconds / DT; i++) {
    wallFrames++
    const g = trainer.snapshot(rails)

    if (rails.leg.id !== lastLeg) {
      lastLeg = rails.leg.id
      legsSeen.push(lastLeg)
    }
    if (rails.leg.id === 'GROOVE') apcInGroove = controls.apcEngaged
    if (trainer.holding) {
      holdFrames++
      longestHold = Math.max(longestHold, holdFrames)
      if (trainer.holdStepId) holdsSeen.add(trainer.holdStepId)
    } else {
      holdFrames = 0
    }

    // The pilot.
    const act = willAct(g)
    const bindId = act ? g.current?.bindId : null
    if (bindId) {
      if (BINDS[bindId]?.held) {
        if (held && held !== bindId) controls.hold(held, false)
        controls.hold(bindId, true)
        held = bindId
      } else {
        if (held) {
          controls.hold(held, false)
          held = null
        }
        controls.press(bindId, { simTime: rails.time })
      }
    } else if (held && !bindId) {
      controls.hold(held, false)
      held = null
    }

    // The frame order from main.js: world on scaled time, hands on real time.
    const scaled = DT * trainer.timeScale
    carrier.update(scaled)
    rails.step(scaled)
    controls.update(DT, rails.state.weightOnWheels)
    controls.writeInto(rails.state)
    trainer.update(DT, rails, controls)

    if (rails.isComplete) break
  }

  return {
    rails,
    trainer,
    controls,
    apcInGroove,
    legsSeen,
    holdsSeen,
    longestHoldS: longestHold * DT,
    wallS: wallFrames * DT,
    debrief: trainer.debrief(rails),
  }
}

/* ------------------------------------------------------------------ */

console.log('\n--- the checklist itself hangs together ---')
{
  for (const step of STEPS) {
    if (step.key && !BINDS[step.key]) bad(`step "${step.id}" names a bind that does not exist`)
    if (!LEG_IDS.includes(step.leg)) bad(`step "${step.id}" is on a leg that does not exist`)
  }
  ok(`all ${STEPS.length} steps reference a real bind on a real leg`)

  // Every leg that can hold you must be reachable, or the trainer deadlocks
  // somewhere it can never recover from.
  const holdingLegs = [...new Set(STEPS.filter((s) => s.hold).map((s) => s.leg))]
  truthy(
    holdingLegs.every((l) => LEG_IDS.includes(l)),
    `${holdingLegs.length} legs can hold the pattern, and all of them are in it`,
  )

  const covered = LEG_IDS.filter((l) => (STEPS_BY_LEG[l] ?? []).length)
  console.log(`  legs with something to do: ${covered.join(', ')}`)
  truthy(covered.length >= 6, 'the pattern is not front-loaded into one leg')
}

console.log('\n--- a pilot who does everything ---')
const perfect = fly({ style: 'perfect' })
{
  truthy(perfect.rails.isComplete, 'gets to the end')
  truthy(perfect.longestHoldS < 0.1, `and is never held up (longest ${perfect.longestHoldS.toFixed(2)} s)`)
  truthy(perfect.debrief.missed.length === 0, 'misses nothing')
  truthy(perfect.debrief.late.length === 0, 'is late for nothing')
  truthy(
    perfect.debrief.scorePct === 100,
    `and scores ${perfect.debrief.scorePct}% — "${perfect.debrief.grade}"`,
  )
  truthy(perfect.rails.wire === 3, 'traps on the 3 wire')
  console.log(
    `  ${perfect.debrief.onTime}/${perfect.debrief.total} on time, ` +
      `${perfect.rails.time.toFixed(0)} s of pattern, ` +
      `${perfect.debrief.grooveTimeS.toFixed(1)} s groove`,
  )
}

console.log('\n--- a pilot who does nothing ---')
{
  const idle = fly({ style: 'nothing', wallSeconds: 300 })
  truthy(!idle.rails.isComplete, 'never lands, which is the point')
  truthy(idle.trainer.holding, 'and is being held')
  truthy(idle.rails.leg.id === 'INITIAL', `stopped at the first thing they had to do (${idle.rails.leg.id})`)
  truthy(
    idle.trainer.holdStepId === 'initial-hook',
    `waiting on "${idle.trainer.holdStepId}" — the chart puts the hook down before the break`,
  )
  truthy(idle.trainer.timeScale === 0, 'the world is fully stopped, not merely slow')

  // The aeroplane must not have crept on for five minutes of real time.
  truthy(
    idle.rails.time < 70,
    `and stayed put: ${idle.rails.time.toFixed(0)} s of pattern in ${idle.wallS.toFixed(0)} s of wall clock`,
  )
  truthy(idle.debrief.missed.length > 8, `the debrief says so: ${idle.debrief.missed.length} items never done`)
  truthy(idle.debrief.grade === 'INCOMPLETE', `graded "${idle.debrief.grade}"`)
}

console.log('\n--- a pilot who is always late ---')
{
  // Does nothing until the pattern stops for them. This is the branch that
  // proves a hold can actually LIFT — the failure mode where the world freezes
  // and then ignores you is invisible to the "perfect" pilot, who never
  // triggers a hold in the first place.
  const late = fly({ style: 'late', wallSeconds: 900 })
  truthy(late.rails.isComplete, 'still gets to the end — every hold released')
  truthy(late.holdsSeen.size > 0, `was held ${late.holdsSeen.size} times`)
  truthy(late.debrief.missed.length === 0, 'and eventually did everything')
  truthy(late.debrief.late.length > 0, `${late.debrief.late.length} of them marked late`)
  truthy(
    late.debrief.scorePct < perfect.debrief.scorePct,
    `so scores less than the pilot who was ready: ${late.debrief.scorePct}% vs ${perfect.debrief.scorePct}%`,
  )
  truthy(late.rails.wire === 3, 'the aeroplane still flies the same pattern and gets the same wire')

  // Every holding step must be capable of holding, or it is not really a gate.
  const holdIds = STEPS.filter((s) => s.hold).map((s) => s.id)
  const missed = holdIds.filter((id) => !late.holdsSeen.has(id))
  truthy(
    missed.length === 0,
    missed.length
      ? `these gates never actually held: ${missed.join(', ')}`
      : `all ${holdIds.length} gates held at least once`,
  )
}

console.log('\n--- a held pattern still lets you use your hands ---')
{
  // The deadlock that would make the whole design unusable: if the controls
  // were frozen along with the world, the throttle could never reach idle and
  // the break would hold forever.
  const carrier = new Carrier()
  const controls = new PilotControls()
  const trainer = new ProcedureTrainer()
  const rails = new RailsFlight(carrier, (legId) => trainer.canLeaveLeg(legId))

  // Run until it stops for the boards.
  for (let i = 0; i < 200 / DT && !trainer.holding; i++) {
    carrier.update(DT * trainer.timeScale)
    rails.step(DT * trainer.timeScale)
    controls.update(DT, rails.state.weightOnWheels)
    trainer.update(DT, rails, controls)
  }
  truthy(trainer.holding, 'the pattern stopped')
  const frozenAt = rails.time

  controls.press('brakeOut')
  const throttleBefore = controls.throttle
  controls.hold('throttleDown', true)
  for (let i = 0; i < 60; i++) {
    carrier.update(DT * trainer.timeScale)
    rails.step(DT * trainer.timeScale)
    controls.update(DT, rails.state.weightOnWheels)
    trainer.update(DT, rails, controls)
  }
  truthy(controls.throttle < throttleBefore - 0.3, 'the throttle still moves while the world is stopped')
  truthy(rails.time - frozenAt < 12, 'and the aeroplane has barely moved in that time')
}

console.log('\n--- working ahead is allowed and is not punished ---')
{
  // Drop the gear in the break, long before the downwind asks for it. It must
  // be credited on time when the downwind arrives, not treated as a fumble and
  // not silently forgotten.
  const carrier = new Carrier()
  const controls = new PilotControls()
  const trainer = new ProcedureTrainer()
  const rails = new RailsFlight(carrier, (legId) => trainer.canLeaveLeg(legId))

  let done = false
  for (let i = 0; i < 400 / DT; i++) {
    const g = trainer.snapshot(rails)
    if (rails.leg.id === 'BREAK' && !done) {
      controls.press('gearDown')
      controls.press('flapsDown')
      controls.press('hook')
      done = true
    }
    const bindId = g.current?.bindId
    if (bindId) {
      if (BINDS[bindId]?.held) controls.hold(bindId, true)
      else controls.press(bindId)
    }
    for (const h of ['throttleUp', 'throttleDown']) {
      if (h !== bindId) controls.hold(h, false)
    }

    carrier.update(DT * trainer.timeScale)
    rails.step(DT * trainer.timeScale)
    controls.update(DT, rails.state.weightOnWheels)
    controls.writeInto(rails.state)
    trainer.update(DT, rails, controls)
    if (rails.isComplete) break
  }

  const d = trainer.debrief(rails)
  truthy(trainer.progress['dw-gear'].done, 'the early gear was credited')
  truthy(!trainer.progress['dw-gear'].late, 'and not marked late')
  truthy(d.missed.length === 0, 'nothing was lost by doing it out of order')
}

console.log('\n--- nothing is credited before its time ---')
{
  // Half the checklist is trivially satisfied before its turn: "boards in" is
  // true until you put them out, "hook up" is true until you drop it, "flaps
  // up" is true for the whole first half of the pattern. Without arming, a
  // pilot who pressed nothing would collect four free items.
  const carrier = new Carrier()
  const controls = new PilotControls()
  const trainer = new ProcedureTrainer()
  const rails = new RailsFlight(carrier, (legId) => trainer.canLeaveLeg(legId))

  for (let i = 0; i < 40 / DT; i++) {
    carrier.update(DT * trainer.timeScale)
    rails.step(DT * trainer.timeScale)
    controls.update(DT, rails.state.weightOnWheels)
    trainer.update(DT, rails, controls)
  }

  const freebies = ['dw-boards-in', 'ro-hook', 'ro-flaps', 'ro-idle'].filter(
    (id) => trainer.progress[id].done,
  )
  truthy(
    freebies.length === 0,
    freebies.length ? `credited without being done: ${freebies.join(', ')}` : 'no free items before the break',
  )
}

console.log('\n--- the NAVAIR items that DCS leaves unbound ---')
{
  // DLC, the approach power compensator and the SAS switches are all in
  // NAVAIR fig 8-3 and none of them has a stock DCS keyboard binding — they
  // live on the HOTAS and on cockpit switches. Leaving them out would mean
  // teaching a Tomcat approach without DLC; pretending they were standard keys
  // would be worse. So they are bound and flagged, and the flag has to survive
  // all the way to the card the pilot reads.
  const unbound = ['dlc', 'autoThrottle', 'sas']
  for (const id of unbound) {
    truthy(BINDS[id]?.noDcsDefault === true, `${id} is flagged as having no DCS default`)
  }
  const stock = ['gearDown', 'flapsDown', 'hook', 'brakeOut', 'comms', 'throttleUp']
  truthy(
    stock.every((id) => !BINDS[id]?.noDcsDefault),
    'and the genuine DCS bindings are not flagged, so the warning means something',
  )

  const dlcStep = STEPS.find((s) => s.id === 'dw-dlc')
  truthy(!!dlcStep, 'DLC is on the checklist')
  truthy(dlcStep?.hold === true, 'and it holds the pattern — it is not decoration')
  truthy(STEPS.some((s) => s.id === 'initial-sas'), 'SAS is on the checklist, before the break')
  truthy(
    STEPS.findIndex((s) => s.id === 'initial-hook') <
      STEPS.findIndex((s) => s.id === 'break-boards'),
    'and the hook comes down BEFORE the break, where the chart puts it',
  )
}

console.log('\n--- "if desired" means exactly that ---')
{
  const apc = STEPS.find((s) => s.id === 'dw-apc')
  truthy(apc?.optional === true, 'the auto throttle step is marked optional')
  truthy(!apc?.hold, 'and cannot hold the pattern')

  // A pilot who declines it must score 100%, or "if desired" is a lie.
  const declined = fly({ style: 'required' })
  truthy(!declined.trainer.progress['dw-apc'].done, 'a pilot can decline it')
  truthy(declined.rails.isComplete, 'and still completes the pass')
  truthy(
    declined.debrief.scorePct === 100,
    `scoring ${declined.debrief.scorePct}% — declining an optional item costs nothing`,
  )
  truthy(
    !declined.debrief.missed.includes('AUTO THROTTLE — IF DESIRED'),
    'and it is not counted as missed',
  )
  truthy(
    declined.longestHoldS < 0.1,
    `and is never held for it (longest hold ${declined.longestHoldS.toFixed(2)} s)`,
  )

  // A pilot who takes it is noted, not rewarded — there is no way to score
  // above 100, and there should not be.
  const taken = fly({ style: 'perfect' })
  truthy(taken.trainer.progress['dw-apc'].done, 'a pilot who wants it is offered it')
  truthy(
    taken.debrief.optionalTaken.includes('AUTO THROTTLE — IF DESIRED'),
    'and the debrief records that they took it',
  )
  truthy(taken.debrief.scorePct === 100, 'same score either way')

  // A solenoid holds the switch, and weight on the wheels lets go of it. The
  // tick stays: you did take it, and it flew the approach.
  truthy(taken.apcInGroove, 'it is still engaged for the ball call')
  truthy(!taken.controls.apcEngaged, 'and has let go by itself on the deck')
  truthy(taken.controls.press('autoThrottle') === 'NOT ON DECK', 'where it cannot be put back in')
  truthy(taken.trainer.progress['td-power'].done, 'and full power at touchdown works without it')
}

console.log('\n--- the ball call says what kind of approach it is ---')
{
  // "Call side number, Tomcat, ball/clara, state, TYPE APPROACH." The type
  // depends on whether the auto throttle is in, so the words on the card have
  // to follow the switch.
  const step = STEPS.find((s) => s.id === 'ball-call')
  const manual = radioFor(step, { apcEngaged: false })
  const auto = radioFor(step, { apcEngaged: true })
  console.log(`  manual: "${manual}"`)
  console.log(`  auto:   "${auto}"`)
  truthy(/manual/.test(manual), 'hand-flown reads "manual"')
  truthy(/auto/.test(auto), 'auto throttle engaged reads "auto"')
  truthy(/Tomcat/.test(manual) && /ball/.test(manual), 'side number, type and ball are all in it')
  truthy(manual !== auto, 'and the call actually changes with the switch')
}

console.log('\n--- every gate is actually reachable from a keyboard ---')
{
  // A gate you cannot satisfy is a permanent freeze with no way out but a
  // restart, and the one that nearly shipped was the ball call: it is bound to
  // \\, whose KeyboardEvent.code names the US physical position. On a UK
  // keyboard the key with a backslash printed on it reports IntlBackslash, so
  // a British user would have followed the on-screen instruction exactly and
  // been frozen at the ramp forever.
  const gates = STEPS.filter((s) => s.hold)
  const unreachable = []
  for (const step of gates) {
    const bind = BINDS[step.key]
    if (!bind) {
      unreachable.push(`${step.id}: no bind`)
      continue
    }
    const codes = [bind.code, ...(bind.altCodes ?? [])]
    for (const code of codes) {
      if (resolveBind(code, bind.mods) !== step.key) {
        unreachable.push(`${step.id}: ${code} does not resolve back to ${step.key}`)
      }
    }
    // Punctuation moves between layouts; letters and page keys do not.
    const punctuation = /^(Backslash|Quote|Semicolon|Bracket|Comma|Period|Slash|Minus|Equal|Backquote)/
    if (punctuation.test(bind.code) && !(bind.altCodes ?? []).length) {
      unreachable.push(`${step.id}: ${bind.code} is punctuation with no layout alternate`)
    }
  }
  truthy(
    unreachable.length === 0,
    unreachable.length ? unreachable.join('; ') : `all ${gates.length} gates can be satisfied on any keyboard layout`,
  )

  // And the ball call specifically, on a UK keyboard.
  truthy(resolveBind('IntlBackslash', []) === 'comms', 'the ball call works on an ISO keyboard')
}

console.log('\n--- ordinary browser keys are not counted against you ---')
{
  const trainer = new ProcedureTrainer()
  for (const code of ['Tab', 'Escape', 'F5', 'F11', 'ArrowLeft', 'MetaLeft', 'CapsLock']) {
    trainer.noteUnbound(code, [])
  }
  truthy(trainer.fumbles === 0, `alt-tabbing and refreshing cost nothing (${trainer.fumbles} fumbles)`)

  // But a key someone might be flying with does count, and names the command.
  const msg = trainer.noteUnbound('KeyH', [])
  truthy(trainer.fumbles === 1, 'pressing H does count')
  truthy(
    msg?.includes('LCtrl + H'),
    `and says what the command actually is: "${msg}"`,
  )

  // The hint must reflect the modifiers actually held, not the first bind that
  // happens to share the key.
  const alt = trainer.noteUnbound('KeyG', ['alt'])
  truthy(
    alt?.startsWith('LAlt + G') && alt.includes('LShift + G'),
    `and reads sensibly for a key with several bindings: "${alt}"`,
  )
}

console.log('\n--- starting in the groove skips what you already did ---')
{
  const g = fly({ style: 'perfect', startLeg: 'GROOVE', wallSeconds: 300 })
  truthy(g.rails.isComplete, 'the short version completes')
  truthy(
    g.debrief.total < STEPS.filter((s) => !s.informational).length,
    `and grades only the ${g.debrief.total} items still ahead of you`,
  )
  truthy(g.debrief.missed.length === 0, 'with none missed')
  truthy(g.rails.wire === 3, 'and the same trap')
}

console.log('\n--- undoing something in a groove start costs you ---')
{
  const controls = new PilotControls()
  controls.reset({ dirty: true })
  const trainer = new ProcedureTrainer()
  trainer.reset('GROOVE')
  const p = trainer.progress['dw-gear']
  const rails = { leg: { id: 'GROOVE' }, isComplete: false, time: 1, state: {} }
  truthy(p.skipped, 'the gear is not on your list when you start in the groove')
  controls.gearUp?.() ?? (controls.gearCmd = 0)
  trainer.update(0.016, rails, controls)
  truthy(!p.done && !p.skipped, 'raise it and it is, so the debrief counts it')

  controls.gearCmd = 1
  controls.gearNorm = 0.2
  trainer.update(0.016, { ...rails, leg: { id: 'TOUCHDOWN' } }, controls)
  truthy(controls.gearNorm === 1, 'and the wheels are down by the time they are needed')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall procedure checks passed\n')
process.exit(fails ? 1 : 0)
