import { clamp } from '../util/units.js'

/**
 * Everything the pilot can actually change, and how long it takes to happen.
 *
 * On rails the aeroplane's *path* is not yours, but its *configuration* is
 * entirely yours — and configuration is the whole subject of a procedures
 * trainer. So this is deliberately not a set of booleans. Gear takes six
 * seconds to come down, flaps four, the hook two, and the throttle is a lever
 * you move rather than a switch you flip.
 *
 * That matters for teaching. If the gear snapped down the instant you pressed
 * G, "gear down at the abeam" would feel like a formality. Six seconds of
 * travel is why you do it early, and why the checklist is ordered the way it
 * is.
 */

/** Seconds from commanded to fully travelled. */
export const TRAVEL_S = {
  gear: 6.0,
  flaps: 4.0,
  hook: 2.0,
  speedbrake: 1.6,
}

/** Throttle lever travel, idle to military, in seconds. */
export const THROTTLE_TRAVEL_S = 2.4

/** Engine speed at a lever position, per cent. Idle in flight is 62. */
export const rpmAt = (throttle) => 62 + throttle * 38

/** The auto throttle can only be put in, and only stays in, between these. */
export const APC_RPM = [75, 90]

/** Levers at the military stop. */
export const MIL_THROTTLE = 0.97

/** 1 if the auto throttle needs more power than this, -1 for less, 0 for neither. */
export const apcWants = (throttle) =>
  rpmAt(throttle) < APC_RPM[0] ? 1 : rpmAt(throttle) > APC_RPM[1] ? -1 : 0

export class PilotControls {
  constructor() {
    this.reset()
  }

  reset({ dirty = false } = {}) {
    this.gearCmd = dirty ? 1 : 0
    this.flapCmd = dirty ? 1 : 0
    this.hookCmd = dirty ? 1 : 0
    this.speedbrakeCmd = 0

    this.gearNorm = this.gearCmd
    this.flapNorm = this.flapCmd
    this.hookNorm = this.hookCmd
    this.speedbrakeNorm = 0

    /** 0 is idle, 1 is military. The AB detent is above 0.98. */
    this.throttle = dirty ? 0.68 : 0.62
    this.wheelBrakes = false

    /**
     * Direct lift control. The F-14's spoilers, used as a fine vertical trim
     * on approach: the thumbwheel moves the aeroplane up and down without
     * changing attitude or power, which is why it is armed on the downwind and
     * why an F-14 flies the ball differently to everything else on the boat.
     */
    this.dlcArmed = dirty
    this.dlcNorm = 0

    /** Approach power compensator — the autothrottle. "If desired". */
    this.apcEngaged = false
    /** It let go by itself, or was forced. What the AUTO THROT light is for. */
    this.apcDropped = false
    /** Seconds since it did. Counted here because this runs in every view. */
    this.apcDroppedS = 0
    /** Something that switched itself off, for `takeNote`. */
    this._note = null

    /** Stability augmentation. On before the break, per the chart. */
    this.sasOn = dirty

    /** Set the moment the ball is called. There is only one call in a pass. */
    this.ballCalled = false
    this.ballCallAt = null

    /** Weight on the wheels. The aeroplane says so, see update(). */
    this.onDeck = false

    this._held = new Set()
  }

  /* =================================================================== *
   *  BIND HANDLING                                                      *
   * =================================================================== */

  /**
   * @param {string} bindId a key from src/input/DcsKeymap.js
   * @param {object} ctx    { simTime, inGroove }
   * @returns {string|null} a short message worth flashing, or null
   */
  press(bindId, ctx = {}) {
    switch (bindId) {
      case 'gearToggle':
        this.gearCmd = this.gearCmd > 0.5 ? 0 : 1
        this._interlocks()
        return this.gearCmd ? 'GEAR DOWN' : 'GEAR UP'
      case 'gearDown':
        this.gearCmd = 1
        return 'GEAR DOWN'
      case 'gearUp':
        this.gearCmd = 0
        this._interlocks()
        return 'GEAR UP'

      case 'flapsToggle':
        this.flapCmd = this.flapCmd > 0.5 ? 0 : 1
        this._interlocks()
        return this.flapCmd ? 'FLAPS DOWN' : 'FLAPS UP'
      case 'flapsDown':
        this.flapCmd = 1
        return 'FLAPS DOWN'
      case 'flapsUp':
        this.flapCmd = 0
        this._interlocks()
        return 'FLAPS UP'

      case 'brakeToggle':
        this.speedbrakeCmd = this.speedbrakeCmd > 0.5 ? 0 : 1
        return this.speedbrakeCmd ? 'SPEEDBRAKE OUT' : 'SPEEDBRAKE IN'
      case 'brakeOut':
        this.speedbrakeCmd = 1
        return 'SPEEDBRAKE OUT'
      case 'brakeIn':
        this.speedbrakeCmd = 0
        return 'SPEEDBRAKE IN'

      case 'hook':
        this.hookCmd = this.hookCmd > 0.5 ? 0 : 1
        return this.hookCmd ? 'HOOK DOWN' : 'HOOK UP'

      case 'dlc':
        // Arming needs the flaps out — the spoilers are the DLC surfaces and
        // they are not available clean.
        if (this.onDeck) return 'NOT ON DECK'
        if (this.flapCmd < 0.5) return 'FLAPS FIRST'
        if (!this.dlcArmed && this.throttle >= MIL_THROTTLE) return 'LESS POWER FIRST'
        this.dlcArmed = !this.dlcArmed
        if (!this.dlcArmed) this.dlcNorm = 0
        return this.dlcArmed ? 'DLC ARMED' : 'DLC OFF'

      case 'autoThrottle':
        if (this.gearCmd < 0.5) return 'GEAR FIRST'
        if (this.onDeck) return 'NOT ON DECK'
        if (!this.apcEngaged) {
          // Which way to move them, because the lever and the engine do not read
          // the same number and only the lever is on the strip.
          const wants = apcWants(this.throttle)
          if (wants) return `${wants > 0 ? 'MORE' : 'LESS'} POWER FIRST — 75 TO 90% RPM`
          if (this._leversMoving) return 'LET GO OF THE LEVERS FIRST'
        }
        this.apcEngaged = !this.apcEngaged
        this.apcDropped = false
        return this.apcEngaged ? 'AUTO THROTTLE ENGAGED' : 'AUTO THROTTLE OFF'

      case 'sas':
        this.sasOn = !this.sasOn
        return this.sasOn ? 'SAS ON' : 'SAS OFF'

      case 'comms':
        if (this.ballCalled) return 'BALL ALREADY CALLED'
        // There is no ball to call until you are looking at one. Accepting it
        // on the downwind used up the only call of the pass, and the groove
        // then went by without ever asking for it.
        if (ctx.inGroove === false) return 'NO BALL YET — CALL IT IN THE GROOVE'
        this.ballCalled = true
        this.ballCallAt = ctx.simTime ?? 0
        return 'BALL CALL'

      default:
        return null
    }
  }

  /**
   * What cannot stay on without the thing it depends on. Arming DLC needs the
   * flaps and the APC needs the gear, so taking either away takes them off too
   * — otherwise the panel says ARMED for spoilers that are not available.
   */
  _interlocks() {
    if (this.flapCmd < 0.5) {
      this.dlcArmed = false
      this.dlcNorm = 0
    }
    if (this.gearCmd < 0.5) this._dropApc()
  }

  _dropApc(why = null) {
    if (!this.apcEngaged) return
    this.apcEngaged = false
    this.apcDropped = true
    this.apcDroppedS = 0
    this._note = why
  }

  /** What has switched itself off since the last time of asking, in words. */
  takeNote() {
    const note = this._note
    this._note = null
    return note
  }

  get _leversMoving() {
    return this._held.has('throttleUp') || this._held.has('throttleDown')
  }

  hold(bindId, down) {
    if (down) this._held.add(bindId)
    else this._held.delete(bindId)
    if (bindId === 'wheelBrakes') this.wheelBrakes = down
  }

  isHeld(id) {
    return this._held.has(id)
  }

  /* =================================================================== *
   *  TRAVEL                                                             *
   * =================================================================== */

  /** Whatever is on its way arrives. */
  settle() {
    this.gearNorm = this.gearCmd
    this.flapNorm = this.flapCmd
    this.hookNorm = this.hookCmd
  }

  /**
   * @param {number} dt
   * @param {boolean} [onDeck] weight on the wheels
   */
  update(dt, onDeck = false) {
    // A solenoid holds the throttle mode switch in AUTO, and weight on the
    // wheels cuts it: the switch springs back to BOOST and the levers are yours,
    // which is as well, because the next thing you do is push them to the stop.
    this.onDeck = onDeck
    if (this.apcDropped) this.apcDroppedS += dt
    if (onDeck) {
      this._dropApc()
      this.dlcArmed = false
      this.dlcNorm = 0
    }

    const move = (now, cmd, seconds) => {
      const rate = dt / Math.max(seconds, 0.01)
      return clamp(now + clamp(cmd - now, -rate, rate), 0, 1)
    }

    this.gearNorm = move(this.gearNorm, this.gearCmd, TRAVEL_S.gear)
    this.flapNorm = move(this.flapNorm, this.flapCmd, TRAVEL_S.flaps)
    this.hookNorm = move(this.hookNorm, this.hookCmd, TRAVEL_S.hook)
    this.speedbrakeNorm = move(this.speedbrakeNorm, this.speedbrakeCmd, TRAVEL_S.speedbrake)

    const throttleRate = dt / THROTTLE_TRAVEL_S
    if (this._held.has('throttleUp')) this.throttle = clamp(this.throttle + throttleRate, 0, 1)
    if (this._held.has('throttleDown')) this.throttle = clamp(this.throttle - throttleRate, 0, 1)

    // The same solenoid lets go if you push the levers against it, and the
    // spoilers go flat at military power: both of them are how the aeroplane
    // gives you everything it has when you ask for it by hand.
    if (this._leversMoving) this._dropApc('AUTO THROTTLE OFF — YOU MOVED THE LEVERS')
    if (this.dlcArmed && this.throttle >= MIL_THROTTLE) {
      this.dlcArmed = false
      this.dlcNorm = 0
      this._note = 'DLC OFF — MILITARY POWER'
    }
  }

  /** Copy the configuration into the state object the scene reads. */
  writeInto(state) {
    state.gearNorm = this.gearNorm
    state.flapNorm = this.flapNorm
    state.flapDeg = this.flapNorm * 35
    state.hookNorm = this.hookNorm
    state.speedbrakeNorm = this.speedbrakeNorm
    state.dlcNorm = this.dlcNorm
    state.throttleNorm = this.throttle
    state.augmenting = this.throttle > 0.985
    state.n2 = rpmAt(this.throttle)
    state.thrustLbs = this.throttle * 27000
    // W is advertised as the wheel brakes because that is what DCS binds it
    // to. It has nothing to slow down here — the wire does that — but it must
    // at least be visible somewhere, or the key list is promising something
    // that does not exist.
    state.wheelBrakes = this.wheelBrakes
    return state
  }

  get snapshot() {
    return {
      throttleLever: this.throttle,
      afterburner: this.throttle > 0.985,
      gearDown: this.gearCmd > 0.5,
      gearNorm: this.gearNorm,
      flapCmd: this.flapCmd,
      flapNorm: this.flapNorm,
      hookDown: this.hookCmd > 0.5,
      hookNorm: this.hookNorm,
      speedbrake: this.speedbrakeCmd > 0.5,
      speedbrakeNorm: this.speedbrakeNorm,
      wheelBrakes: this.wheelBrakes,
      ballCalled: this.ballCalled,
      dlc: this.dlcNorm,
      dlcArmed: this.dlcArmed,
      sasOn: this.sasOn,
      sweepManual: false,
      apcEngaged: this.apcEngaged,
      apcDropped: this.apcDropped,
      apcDroppedS: this.apcDroppedS,
      pitchTrim: 0,
    }
  }
}
