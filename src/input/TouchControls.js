import { BINDS } from './DcsKeymap.js'
import { THROTTLE_TRAVEL_S } from '../procedures/PilotControls.js'
import { observedTouch, roomForDesktopPanels } from '../util/device.js'

/**
 * On-screen controls, for the aeroplanes that are flown on a phone.
 *
 * WHY THIS EXISTS
 * The whole trainer is keyboard-driven, deliberately: every command is a DCS
 * World default binding so the muscle memory transfers, and the one thing the
 * README calls unforgivable is teaching a keystroke that does nothing in the
 * simulator you are training for. A phone has no keyboard, so on a phone the
 * trainer previously could not be used at all — it flew the pattern, told you
 * to lower the gear, and gave you no way to do it.
 *
 * WHAT THIS IS NOT
 * It is not a virtual keyboard, and it is not a joystick. Both would be worse
 * than useless: a tiny QWERTY nobody can hit, or a control the aeroplane does
 * not accept because it is flying itself.
 *
 * WHAT IT IS
 * The trainer already knows exactly what it wants next — that is its entire
 * subject. So the primary control is one large button showing the step you are
 * being asked for, and pressing it does that step. Around it sits a compact pad
 * of the aircraft commands for working ahead or undoing something.
 *
 * EVERY BUTTON CARRIES ITS DCS KEY.
 * That is the part that keeps this a procedures trainer rather than a game. You
 * cannot build keyboard muscle memory on a touchscreen — but you can learn the
 * flow, the order, and what each item is CALLED, and arriving at DCS knowing
 * that the gear is LShift+G is most of the value. So the label is always there,
 * on the big button and on every key in the pad.
 */

/**
 * The drawer is ONE grid, eight across and three down, and the order below is
 * what makes it line up: a row of views and trainer controls, a row of the
 * paired switches with each pair side by side, and a row of everything else
 * with the two reset buttons parked at the far end, away from the throttles.
 *
 * Twenty-four buttons fill it exactly. Add or remove one and the last row goes
 * ragged — scripts/test-touch.mjs checks the count for that reason.
 */
export const GRID_COLUMNS = 8

/** Switches: one tap, one action. In the order a pilot works down the chart. */
const PAD = [
  // `hook` is a toggle, not a pair — LCtrl+H both lowers and raises it, which
  // is what DCS does and therefore what this has to say.
  { bind: 'hook', short: 'HOOK' },
  { bind: 'sas', short: 'SAS' },
  { bind: 'brakeOut', short: 'BOARDS\nOUT' },
  { bind: 'brakeIn', short: 'BOARDS\nIN' },
  { bind: 'gearDown', short: 'GEAR\nDOWN' },
  { bind: 'gearUp', short: 'GEAR\nUP' },
  { bind: 'flapsDown', short: 'FLAPS\nDOWN' },
  { bind: 'flapsUp', short: 'FLAPS\nUP' },
  { bind: 'dlc', short: 'DLC' },
  { bind: 'autoThrottle', short: 'AUTO\nTHR' },
  { bind: 'comms', short: 'CALL\nTHE BALL' },
]

/** Held controls: press and hold, exactly like the keys they stand for. */
const HELD = [
  { bind: 'throttleUp', short: 'THR\n▲' },
  { bind: 'throttleDown', short: 'THR\n▼' },
  { bind: 'wheelBrakes', short: 'WHEEL\nBRAKE' },
]

const VIEWS = [
  { bind: 'view1', short: 'PIT' },
  { bind: 'view2', short: 'CHASE' },
  { bind: 'view3', short: 'ORBIT' },
  { bind: 'view4', short: 'LSO' },
  { bind: 'view5', short: 'PLAT' },
  { bind: 'view6', short: 'TWR' },
]

/**
 * The trainer's own commands. A phone has no R, C, P or Num 5, so without these
 * the only way to fly a second pass was to reload the page.
 */
const SYSTEM = [
  { bind: 'recentre', short: 'RE-\nCENTRE' },
  { bind: 'pause', short: 'PAUSE' },
]
const RESETS = [
  { bind: 'startGroove', short: 'START IN\nGROOVE' },
  { bind: 'restart', short: 'RESTART' },
]

/**
 * The one control that is on the glass and not in the drawer, because it is used
 * several times a pass. In the corner opposite CONTROLS and the same size as it.
 */
const GLANCE = { bind: 'glance', short: 'GAUGES' }

export class TouchControls {
  /**
   * @param {HTMLElement} container
   * @param {(bindId: string) => void} onPress
   * @param {(bindId: string) => void} onRelease
   */
  constructor(container, onPress, onRelease) {
    this.onPress = onPress
    this.onRelease = onRelease
    this.enabled = false
    this._currentBind = null
    this._lit = {}
    /** Bind id to how many fingers are on it, across every button that has it. */
    this._holds = new Map()
    /** Buttons with a finger on them, so they can all be let go at once. */
    this._releases = new Set()

    this.root = document.createElement('div')
    this.root.id = 'touch'
    this.root.setAttribute('aria-hidden', 'true')

    // ---- the primary action ---------------------------------------------
    this.primary = document.createElement('button')
    this.primary.id = 'touchdo'
    this.primary.type = 'button'
    this.primary.innerHTML =
      '<span class="lbl">DO THIS</span><span class="ttl">—</span><span class="key">—</span>'
    // A second tap that lands just as the step changes was aimed at the step
    // before. Without this a double tap on HOOK DOWN also threw the SAS switch.
    let lastTap = { bind: null, at: -Infinity }
    this._bindButton(this.primary, () => {
      const now = performance.now()
      const bind = this._currentBind
      if (bind !== lastTap.bind && now - lastTap.at < 300) return null
      lastTap = { bind, at: now }
      return bind
    })
    this.root.appendChild(this.primary)

    // ---- the drawer -------------------------------------------------------
    // Views and controls in ONE container, spanning the full width along the
    // bottom. As three separately-positioned floating groups they landed on top
    // of the checklist and the jet strip on any phone in landscape, which is
    // every phone this will be used on.
    this.drawer = document.createElement('div')
    this.drawer.id = 'touchdrawer'

    this.pad = document.createElement('div')
    this.pad.id = 'touchpad'
    this.pad.style.setProperty('--cols', String(GRID_COLUMNS))
    /** @type {Record<string, HTMLButtonElement>} */
    this.keys = {}
    for (const item of [...VIEWS, ...SYSTEM]) this.pad.appendChild(this._makeKey(item, 'sys'))
    for (const item of [...PAD, ...HELD]) this.pad.appendChild(this._makeKey(item))
    for (const item of RESETS) this.pad.appendChild(this._makeKey(item, 'sys'))
    this.drawer.appendChild(this.pad)

    // The aircraft model's licence requires its author to be credited wherever
    // it is shown, and the corner that credit sits in on a desktop is under the
    // buttons here. Guidance.setCredit fills in every .credit there is.
    const credit = document.createElement('div')
    credit.className = 'credit'
    this.drawer.appendChild(credit)

    this.root.appendChild(this.drawer)

    // ---- the drawer handle ------------------------------------------------
    // The pad covers a third of a phone screen, and the whole point of the
    // trainer is watching the aeroplane. So it folds away, and the primary
    // button stays — which is all you need for a clean pass.
    this.toggle = document.createElement('button')
    this.toggle.id = 'touchtoggle'
    this.toggle.type = 'button'
    this.toggle.textContent = 'CONTROLS'
    this.toggle.setAttribute('aria-expanded', 'false')
    // On the pointer, like every other button here. A browser does not send a
    // click for a second finger, so with a thumb on the throttle the drawer
    // could not be opened or closed at all.
    this.toggle.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.setOpen(!this.root.classList.contains('open'))
    })
    this.toggle.addEventListener('mousedown', (e) => e.preventDefault())
    this.toggle.addEventListener('click', (e) => {
      if (e.detail === 0) this.setOpen(!this.root.classList.contains('open'))
    })
    this.root.appendChild(this.toggle)

    this.glance = document.createElement('button')
    this.glance.id = 'touchglance'
    this.glance.type = 'button'
    this.glance.textContent = GLANCE.short
    this._bindButton(this.glance, () => GLANCE.bind)
    this.keys[GLANCE.bind] = this.glance
    this.root.appendChild(this.glance)

    container.appendChild(this.root)
    this._onResize = () => this._fit()
    globalThis.window?.addEventListener('resize', this._onResize)
  }

  setOpen(open) {
    this.root.classList.toggle('open', open)
    this.toggle.classList.toggle('on', open)
    this.toggle.setAttribute('aria-expanded', String(open))
    // The reference panels step aside while the drawer is up. On a 390 px
    // tall phone there is not room for both, and when you are reaching for a
    // control you are not reading the checklist.
    document.body.classList.toggle('padopen', open)
  }

  /** Held commands with a finger on them right now. */
  get heldBinds() {
    return [...this._holds.keys()].filter((id) => BINDS[id]?.held)
  }

  /** Let go of everything. For when the screen has been taken away mid-press. */
  releaseAll() {
    for (const release of [...this._releases]) release()
  }

  _press(bind) {
    this._holds.set(bind, (this._holds.get(bind) ?? 0) + 1)
    this.onPress(bind)
  }

  _release(bind) {
    const left = (this._holds.get(bind) ?? 0) - 1
    if (left > 0) return void this._holds.set(bind, left)
    this._holds.delete(bind)
    this.onRelease(bind)
  }

  _makeKey({ bind, short }, extra = '') {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = ['kbtn', BINDS[bind]?.held ? 'held' : '', extra].filter(Boolean).join(' ')
    const label = BINDS[bind]?.label ?? '?'
    b.innerHTML =
      `<span class="t">${short.replace(/\n/g, '<br>')}</span>` +
      `<span class="k">${escapeHtml(label)}</span>`
    if (BINDS[bind]?.noDcsDefault) b.classList.add('nodcs')
    this._bindButton(b, () => bind)
    this.keys[bind] = b
    return b
  }

  /**
   * Wire one button.
   *
   * Pointer events rather than click, for two reasons. A held control has to
   * know about down and up separately — the throttle is a key you hold, and a
   * click has no duration. And `click` on a touchscreen fires about 300 ms
   * after the finger lands on some browsers, which on a trainer that grades you
   * on when you pressed something is a real error rather than a nicety.
   *
   * THE RELEASE BELONGS TO THE PRESS. The bind is remembered when the finger
   * lands and that same bind is released when it lifts, whatever the button
   * says by then. The primary button changes what it is under your finger —
   * hold it for THROTTLES IDLE and it has become SPEEDBRAKE IN before you let
   * go — so asking it again at release time let go of the wrong command. And it
   * was never told that some of its steps are held at all, so one tap on
   * THROTTLES IDLE pulled the levers back for the rest of the pattern, and the
   * downwind then waited forever for power that could not be added.
   */
  _bindButton(el, bindOf) {
    let active = null
    let pointer = null
    const release = () => {
      if (!active) return
      const bind = active
      active = null
      pointer = null
      this._releases.delete(release)
      el.classList.remove('down')
      this._release(bind)
      // Do not keep the focus: on a laptop with a touchscreen the next press of
      // the space bar would otherwise work this button again.
      el.blur()
    }
    const down = (e) => {
      e.preventDefault()
      e.stopPropagation()
      // One finger per button. A second one landing on it is not a second press.
      if (active) return
      const bind = bindOf()
      if (!bind) return
      active = bind
      pointer = e.pointerId
      this._releases.add(release)
      el.classList.add('down')
      // Captured, so a thumb that drifts off the edge of a throttle button is
      // still holding it. `lostpointercapture` is the browser taking it away.
      el.setPointerCapture?.(e.pointerId)
      this._press(bind)
    }
    const up = (e) => {
      if (e.pointerId !== pointer) return
      e.preventDefault()
      e.stopPropagation()
      release()
    }
    el.addEventListener('pointerdown', down)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(type, up)
    }
    // Reached with Tab and pressed with Enter, or worked by a screen reader: a
    // click with no pointer behind it. Such a click has no duration, so a lever
    // gets a full throw of it. Holding Enter down repeats, and must not flip a
    // toggle back and forth.
    let lastClick = -Infinity
    el.addEventListener('click', (e) => {
      if (e.detail !== 0) return
      const repeat = performance.now() - lastClick < 250
      lastClick = performance.now()
      const bind = repeat || active ? null : bindOf()
      if (!bind) return
      this._press(bind)
      setTimeout(() => this._release(bind), BINDS[bind]?.held ? THROTTLE_TRAVEL_S * 1000 : 0)
    })
  }

  /**
   * Turn the controls on the moment a finger touches the screen.
   *
   * The detection in util/device.js is a prediction and predictions are wrong
   * sometimes — `pointer: coarse` is false on Android in "Desktop site" mode
   * and in some in-app webviews. When it is wrong the result is the worst
   * possible failure for this particular app: a phone showing a trainer that
   * asks you to lower the gear, with nothing on screen to do it with and no
   * indication anything is missing.
   *
   * A pointer event that says `touch` is not a guess. So: listen once, and if
   * one ever arrives, switch the controls on regardless of what the device
   * claimed about itself at boot.
   */
  watchForTouch(target) {
    const on = (e) => {
      if (!observedTouch(e) || this.enabled) return
      console.info('[touch] a finger arrived — enabling the on-screen controls')
      this.setEnabled(true)
    }
    // Capture phase, because the buttons themselves stop propagation — and
    // passive, because this only ever reads.
    target.addEventListener('pointerdown', on, { capture: true, passive: true })
    this._watch = () => target.removeEventListener('pointerdown', on, { capture: true })
  }

  /** Show or hide the whole layer. */
  setEnabled(on) {
    this.enabled = on
    this.root.classList.toggle('show', on)
    this.root.setAttribute('aria-hidden', String(!on))
    // A hook for the stylesheet. Some of the layout has to move whenever these
    // controls exist, regardless of screen size — a tablet is wide enough to
    // miss every width query and still needs the big card out of the way of
    // the buttons.
    document.body.classList.toggle('touch', on)
    this._fit()
    if (!on) this.setOpen(false)
  }

  /**
   * Touch says the buttons exist. Compact says they are INSTEAD of a keyboard
   * and a big screen. A 15-inch laptop with a touchscreen has all three, and
   * hiding its key list left F1 doing nothing on a machine full of keys.
   */
  _fit() {
    document.body.classList.toggle('compact', this.enabled && !roomForDesktopPanels(window))
  }

  /**
   * Point the primary button at whatever the trainer is asking for now.
   *
   * @param {object|null} step the snapshot's `current`
   * @param {boolean} holding whether the pattern has stopped to wait
   * @param {Record<string, boolean>|null} lit bind id to "is this the current
   *        state" — which view you are in, whether the hook is down. Half of
   *        the pad is toggles, and a toggle that does not show which way it is
   *        set is a guess.
   * @param {number|null} throttle lever position, 0 to 1. THE JET is hidden while
   *        the drawer is open, so without it on the button you are moving a
   *        lever with nothing to say how far.
   */
  update(step, holding, lit = null, throttle = null) {
    // The ACTION is recorded whether or not the layer is showing; only the DOM
    // work is skipped. Bailing out entirely left the primary button holding a
    // stale action from before it was enabled — so a device that switched the
    // controls on late, which is exactly the case `watchForTouch` exists for,
    // got a button that looked correct and pressed nothing until the next
    // frame happened to come round.
    // `bindId` is the identifier; `key` is the label a person reads. The
    // snapshot carries both under deliberately different names, and crossing
    // them gives a button that looks perfect and presses nothing.
    const bind = step?.bindId ?? null
    this._currentBind = bind

    const hasKey = !!bind
    if (!this.enabled) return

    if (lit) {
      for (const [id, on] of Object.entries(lit)) {
        const el = this.keys[id]
        if (!el || this._lit[id] === on) continue
        this._lit[id] = on
        el.classList.toggle('on', on)
        el.setAttribute('aria-pressed', String(on))
      }
    }

    const pct = throttle == null ? null : `${Math.round(throttle * 100)}%`
    if (pct !== null && pct !== this._lastPct) {
      this._lastPct = pct
      for (const id of ['throttleUp', 'throttleDown']) this.keys[id].dataset.pct = pct
    }

    this.primary.classList.toggle('optional', !!step?.optional)
    this.primary.classList.toggle('idle', !hasKey)
    this.primary.classList.toggle('holding', !!holding && hasKey)
    // Never while a finger is on it: some browsers stop sending events to a
    // disabled button, and the release would be lost along with them.
    this.primary.disabled = !hasKey && !this.primary.classList.contains('down')

    const title = step?.title ?? 'NOTHING TO DO'
    const key = hasKey ? step.key ?? BINDS[bind]?.label ?? '' : 'watch'
    // Only touch the DOM when something actually changed. This runs every
    // frame, and innerHTML on every frame is how a trainer that renders a
    // carrier at 60 fps ends up dropping frames because of a text label.
    if (title !== this._lastTitle || key !== this._lastKey) {
      this.primary.querySelector('.ttl').textContent = title
      this.primary.querySelector('.key').textContent = key
      this._lastTitle = title
      this._lastKey = key
    }
    // Say HOLD when it is a hold. The big button is the only instruction some
    // people will read, and a tap on a throttle step moves the lever a
    // hair's breadth and appears to do nothing.
    const verb = BINDS[bind]?.held ? 'PRESS AND HOLD' : 'DO THIS'
    const lbl = holding
      ? `WAITING — ${verb}`
      : step?.optional
        ? `IF DESIRED${BINDS[bind]?.held ? ' — PRESS AND HOLD' : ''}`
        : hasKey
          ? verb
          : step
            ? 'NOTICE THIS'
            : 'ON RAILS'
    if (lbl !== this._lastLbl) {
      this.primary.querySelector('.lbl').textContent = lbl
      this._lastLbl = lbl
    }
  }

  dispose() {
    this._watch?.()
    globalThis.window?.removeEventListener('resize', this._onResize)
    this.root.remove()
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`)
}

/** The drawer. Exported so a test can check every button names a real binding. */
export const TOUCH_BINDS = [...VIEWS, ...SYSTEM, ...PAD, ...HELD, ...RESETS].map((i) => i.bind)
export { PAD, HELD, VIEWS, GLANCE }
