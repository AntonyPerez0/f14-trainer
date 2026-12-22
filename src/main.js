import { Carrier } from './world/Carrier.js'
import { RailsFlight } from './rails/RailsFlight.js'
import { PilotControls } from './procedures/PilotControls.js'
import { ProcedureTrainer } from './procedures/ProcedureTrainer.js'
import { DcsKeymap, BINDS } from './input/DcsKeymap.js'
import { SceneRoot } from './scene/SceneRoot.js'
import { VIEWS, VIEW_NAMES } from './scene/CameraRig.js'
import { MouseLook } from './input/MouseLook.js'
import { TouchControls } from './input/TouchControls.js'
import { detect } from './util/device.js'
import { HUD } from './hud/HUD.js'
import { Guidance } from './ui/Guidance.js'
import { bus } from './util/events.js'
import { AIRFRAME_MODEL, SIM } from './config/constants.js'
import { RAD } from './util/units.js'

/**
 * F-14B CASE 1 procedures trainer.
 *
 * The aeroplane flies the pattern. You run the checklist.
 *
 * That is the whole design, and it is a deliberate inversion of what a flight
 * simulator normally does. Learning to fly a Tomcat around the boat and
 * learning the CASE 1 flow are two different skills, and trying to acquire
 * them simultaneously means failing at both: you spend the downwind fighting
 * the aeroplane and never once think about the gear. So here the flying is
 * taken away entirely — the path is commanded, the ball is always centred —
 * and every ounce of attention goes on what to do and when.
 *
 * FRAME ORDER, AND WHY IT IS THIS ORDER
 *
 *   1. the trainer's time scale, from the previous frame's hold state
 *   2. the world advances by the SCALED dt: ship and aeroplane together, so
 *      their relative geometry never diverges
 *   3. your controls advance by the REAL dt — the throttle still moves and the
 *      gear still travels while the world is stopped, because otherwise you
 *      could not perform the step you are being held for
 *   4. the trainer looks at what you have done and decides whether to hold
 *   5. render, then HUD, then the DOM
 *
 * Step 3 is the one that is easy to get wrong and impossible to spot in a
 * screenshot: freeze the controls along with the world and the hold becomes a
 * deadlock you can only escape by reloading.
 */

const guidance = new Guidance()
guidance.onCommand = (id) => onPress(id)
const container = document.getElementById('app')

const carrier = new Carrier()
const controls = new PilotControls()
const trainer = new ProcedureTrainer(bus)
const rails = new RailsFlight(carrier, (legId) => trainer.canLeaveLeg(legId), {
  // The aerodynamics reads the flap position off the PILOT'S handle, not off
  // the leg schedule. Otherwise the indexer shows a lit on-speed doughnut the
  // moment you roll out downwind, flaps up, and the trainer contradicts the
  // reason it just gave you for lowering them.
  flapSource: () => controls.flapNorm,
})

let scene = null
let hud = null
let keymap = null
let mouse = null
let touch = null
let device = null

let running = false
let paused = false
/** The world is stopped for a reason that is not yours: see `suspended()`. */
let contextLost = false
let turnedAway = false
let lastTime = 0
let accumulator = 0
let debriefShown = false

/* ===================================================================== *
 *  RESET                                                                *
 * ===================================================================== */

/** Move it, and say where it got to: against the stop, nowhere. */
function moveSeat(by) {
  const was = scene.rig.seatOffset[1]
  const now = scene.rig.adjustSeat(by)
  return Math.abs(scene.rig.seatOffset[1] - was) < 0.001 ? 'SEAT AT THE STOP' : `SEAT ${now.toFixed(2)} m`
}

function restart(fromLeg = 'INITIAL') {
  // R while paused has to un-pause. Otherwise the pattern goes back to the
  // initial, says so, and then sits there frozen looking broken.
  setPaused(false)
  carrier.reset?.()
  rails.reset(fromLeg)
  scene?.rig.lookOut()
  scene?.rig.snap()
  controls.reset({ dirty: fromLeg === 'GROOVE' })
  trainer.reset(fromLeg)

  // Re-arm anything still physically held. R and C are exactly what you reach
  // for while stuck holding Page Down, and a reset that forgot the key was
  // down left the throttle dead until you released and pressed it again.
  rearmHeld()
  guidance.hideDebrief()
  debriefShown = false
  accumulator = 0
  guidance.toast(fromLeg === 'GROOVE' ? 'IN THE GROOVE' : 'AT THE INITIAL')
}

const VIEW_BINDS = {
  view1: VIEWS.COCKPIT,
  view2: VIEWS.CHASE,
  view3: VIEWS.ORBIT,
  view4: VIEWS.LSO,
  view5: VIEWS.PLAT,
  view6: VIEWS.TOWER,
}

function setPaused(on) {
  if (paused === on) return
  paused = on
  guidance.setPaused(on)
  // A lever key pressed while the world was stopped was ignored. If it is still
  // down, it counts from now.
  if (!on) rearmHeld()
}

function rearmHeld() {
  for (const id of [...(keymap?.heldBinds ?? []), ...(touch?.heldBinds ?? [])]) {
    if (BINDS[id]?.held) controls.hold(id, true)
  }
}

/**
 * Stopped, but not paused: the graphics have gone, or the phone is upright and
 * the TURN YOUR PHONE card is covering everything. Flying on behind either one
 * marked you late for steps you could not see.
 */
const suspended = () => contextLost || turnedAway

function checkOrientation() {
  // Ask the overlay itself, so this can never disagree with the media query.
  const el = document.getElementById('rotate')
  turnedAway = !!el && getComputedStyle(el).display !== 'none'
  if (turnedAway) touch?.releaseAll()
}

/* ===================================================================== *
 *  INPUT                                                                *
 * ===================================================================== */

/**
 * Trainer commands are handled here; everything else is an aircraft command
 * and goes to PilotControls. The split matters: the aircraft commands are DCS
 * bindings that are supposed to transfer, and they must behave the same way
 * whatever the trainer thinks of them.
 */
function onPress(id) {
  switch (id) {
    case 'view1':
    case 'view2':
    case 'view3':
    case 'view4':
    case 'view5':
    case 'view6':
      scene.rig.setView(VIEW_BINDS[id])
      guidance.setView(scene.rig.isCockpit)
      return guidance.toast(VIEW_NAMES[VIEW_BINDS[id]], 0.9)
    case 'recentre':
      scene.rig.recentreLook()
      return guidance.toast('VIEW RECENTRED', 0.9)
    case 'glance':
      if (!scene.rig.isCockpit) return guidance.toast('GAUGES — COCKPIT VIEW ONLY', 1.4, true)
      return void scene.rig.toggleGlance()
    // Three centimetres a press. The whole usable range is about twenty, and
    // the difference between seeing over the nose and seeing the top of the
    // instrument panel is under ten — so a coarse step would step straight
    // over the answer.
    case 'seatUp':
    case 'seatDown':
      if (!scene.rig.isCockpit) return guidance.toast('SEAT — COCKPIT VIEW ONLY', 1.4, true)
      return guidance.toast(moveSeat(id === 'seatUp' ? 0.03 : -0.03))
    case 'restart': return restart('INITIAL')
    case 'startGroove': return restart('GROOVE')
    case 'help': return guidance.toggleHelp()
    // Nothing left to pause once the results are up.
    case 'pause': return trainer.complete && !paused ? undefined : setPaused(!paused)
    default: {
      // Nothing in the aeroplane moves while it is paused, so a switch thrown
      // now would announce itself and then visibly not happen.
      if (paused) return guidance.toast('PAUSED — RESUME FIRST', 1.4, true)
      const message = controls.press(id, {
        simTime: rails.time,
        inGroove: rails.leg.id === 'GROOVE',
      })
      if (message) guidance.toast(message)
      if (BINDS[id]?.held) controls.hold(id, true)
    }
  }
}

function onRelease(id) {
  if (BINDS[id]?.held) controls.hold(id, false)
}

/**
 * A key that is not bound, or is bound but was pressed with the wrong
 * modifiers.
 *
 * This is where the most useful message in the program gets produced. Every
 * other simulator puts the tailhook on H. DCS puts it on LCtrl+H. Someone
 * pressing H and getting silence would reasonably conclude the trainer is
 * broken, so instead they get told exactly what the command is.
 */
function onUnbound(code, heldMods) {
  // Nothing is being asked of you while it is stopped or finished, so nothing
  // you press then is a wrong key.
  if (paused || trainer.complete) return
  const message = trainer.noteUnbound(code, heldMods)
  if (message) guidance.toast(message, 2.6, true)
}

/** Which buttons on the touch pad describe the way things are right now. */
function litKeys(sys) {
  const lit = {
    hook: sys.hookDown,
    sas: sys.sasOn,
    brakeOut: sys.speedbrake,
    brakeIn: !sys.speedbrake,
    gearDown: sys.gearDown,
    gearUp: !sys.gearDown,
    flapsDown: sys.flapCmd > 0.5,
    flapsUp: sys.flapCmd < 0.5,
    dlc: sys.dlcArmed,
    autoThrottle: sys.apcEngaged,
    comms: sys.ballCalled,
    pause: paused,
    glance: scene.rig.glancing,
  }
  for (const [id, view] of Object.entries(VIEW_BINDS)) lit[id] = scene.rig.view === view
  return lit
}

/* ===================================================================== *
 *  FRAME                                                                *
 * ===================================================================== */

function frame(now) {
  requestAnimationFrame(frame)
  if (!running) return

  const t = now / 1000
  const dt = Math.min(lastTime ? t - lastTime : 1 / 60, 0.25)
  lastTime = t

  if (!paused && !suspended()) {
    // The world advances on scaled time; you advance on real time.
    const scaled = dt * trainer.timeScale

    // Fixed steps so the pattern is identical on a 60 Hz laptop and a 144 Hz
    // monitor. The guidance is graded on where the aeroplane is, so "where the
    // aeroplane is" must not depend on the display.
    accumulator += scaled
    let steps = 0
    while (accumulator >= SIM.DT && steps < SIM.MAX_SUBSTEPS) {
      carrier.update(SIM.DT)
      rails.step(SIM.DT)
      accumulator -= SIM.DT
      steps++
    }
    if (steps === 0) {
      // Fully held. The rails still get a look so the hold can lift the
      // instant the step is done, rather than on the next unfrozen frame.
      rails.step(0)
    }
    if (accumulator > SIM.DT * SIM.MAX_SUBSTEPS) accumulator = 0

    controls.update(dt, rails.state.weightOnWheels)
    const note = controls.takeNote()
    if (note) guidance.toast(note, 2.2, true)
    controls.writeInto(rails.state)
    trainer.update(dt, rails, controls)
  }

  const g = trainer.snapshot(rails, controls)
  const approach = rails.approach()
  // `snapshot` is a getter that builds a fresh object; read it once a frame
  // rather than once per consumer.
  const systems = controls.snapshot

  scene.update({
    state: rails.state,
    carrier,
    dt,
    worldDt: paused || suspended() ? 0 : dt * trainer.timeScale,
    wire: rails.wire,
    systems,
    // The stick in the cockpit is not yours, but it should still move — a
    // control column sitting dead centre through a 60 degree break is the
    // single most obvious tell that the aeroplane is on rails. Derived from the
    // attitude it is actually holding, so it leads and trails the way a stick
    // does.
    inputs: {
      roll: Math.max(-1, Math.min(1, rails.bankDeg / 55)),
      pitch: Math.max(-1, Math.min(1, (rails.state.alphaDeg - 6) / 8)),
      yaw: 0,
      throttle: controls.throttle,
    },
    bearingToShipDeg:
      Math.atan2(
        carrier.position.x - rails.state.position.x,
        -(carrier.position.z - rails.state.position.z),
      ) * RAD,
    ballNorm: approach.ballNorm,
    ballInRange: rails.leg.id === 'GROOVE' || rails.leg.id === 'APPROACH_TURN',
    waveoff: false,
    cut: false,
  })

  // Render before the HUD: the HUD projects the pitch ladder through the
  // camera's world matrix, and that matrix is only current after a render.
  scene.render()

  hud.draw({
    state: rails.state,
    camera: scene.camera,
    cockpit: scene.rig.isCockpit,
    tower: scene.rig.view === VIEWS.TOWER,
    approach: rails.leg.id === 'GROOVE' || rails.leg.id === 'APPROACH_TURN' ? approach : null,
  })

  guidance.update(g, rails.state)
  // The trainer always knows what it wants next, which is what makes a single
  // large button a workable control surface on a phone.
  guidance.setGlance(scene.rig.glancing)
  touch?.update(g.current, g.overdue, litKeys(systems), systems.throttleLever)

  if (g.complete && !debriefShown) {
    debriefShown = true
    guidance.showDebrief(trainer.debrief(rails))
  }
}

/* ===================================================================== *
 *  BOOT                                                                 *
 * ===================================================================== */

/**
 * Let the browser draw the progress bar before the next blocking stage. Raced
 * against a timer, because a background tab never gets an animation frame and
 * would wait here until somebody looked at it.
 */
const painted = () =>
  new Promise((done) => {
    requestAnimationFrame(() => setTimeout(done, 0))
    setTimeout(done, 120)
  })

async function boot() {
  try {
    // What is this running on? The answer changes two things: how hard the
    // scene may push the GPU, and whether there is a keyboard to press any of
    // this with. See util/device.js.
    device = detect(window)
    console.info(
      `[device] ${device.tier} tier, ${device.touch ? 'touch' : 'keyboard'}` +
        `${device.touchForced ? ' (forced by ?touch=)' : ''}, ` +
        `dpr ${device.env.pixelRatio}, ${device.env.cores} cores, ` +
        `short side ${device.env.shortSideCss} css px`,
    )

    guidance.progress(0.15, 'building the world')
    await painted()
    scene = new SceneRoot(container, device.settings)

    guidance.progress(0.6, 'wiring the controls')
    await painted()
    hud = new HUD(container)

    keymap = new DcsKeymap({ onPress, onRelease, onUnbound }).attach(window)
    mouse = new MouseLook(scene.canvas, scene.rig)

    // On-screen controls. The keyboard stays live either way — a tablet with a
    // keyboard should be able to use both, and nothing here disables anything.
    touch = new TouchControls(container, onPress, onRelease)
    touch.setEnabled(device.touch)
    // And switch them on anyway if a finger ever appears. See watchForTouch:
    // the boot-time guess is a prediction, this is evidence.
    //
    // Unless `?touch=0` said otherwise. That flag exists to force the keyboard
    // path on a machine that has both, and a flag that cannot survive being
    // touched is no use for testing the thing it was added to test.
    if (!device.touchLocked) touch.watchForTouch(window)

    // On the release, not on the step. With three items outstanding the first
    // one done is not caught up, and the world is still stopped to prove it.
    bus.on('released', ({ legId }) => {
      if (legId !== 'ROLLOUT') guidance.toast('CAUGHT UP', 0.9, true)
    })

    // three.js restores its own state when the context comes back. What it
    // cannot do is tell anybody why the world went white.
    scene.canvas.addEventListener('webglcontextlost', () => {
      contextLost = true
      guidance.notice('GRAPHICS INTERRUPTED — RELOAD THE PAGE IF THIS STAYS')
    })
    scene.canvas.addEventListener('webglcontextrestored', () => {
      contextLost = false
      guidance.notice('')
    })

    window.addEventListener('resize', checkOrientation)
    checkOrientation()

    guidance.setView(scene.rig.isCockpit)
    guidance.progress(0.85, 'setting up the pattern')
    restart('INITIAL')

    // Attribution for the aircraft model. Required by its licence.
    guidance.setCredit('Loading the detailed aircraft…')
    scene.modelsReady
      ?.then(({ airframeLoaded }) => {
        guidance.setCredit(airframeLoaded ? AIRFRAME_MODEL.credit : '')
        if (!airframeLoaded) guidance.toast('DETAILED AIRCRAFT UNAVAILABLE — USING THE SIMPLE ONE', 4, true)
      })
      .catch(() => guidance.setCredit(''))

    guidance.progress(1, 'ready')
    guidance.bootComplete()

    running = true
    lastTime = 0
    requestAnimationFrame(frame)

    // Handy for poking at the trainer from the console.
    Object.assign(window, { __sim: { rails, carrier, controls, trainer, scene, restart, device, touch } })
  } catch (err) {
    console.error(err)
    guidance.bootError(err)
  }
}

boot()

void keymap
void mouse
