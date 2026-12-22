import { AIRCRAFT } from '../config/constants.js'
import { autoSweepDeg } from '../rails/aero.js'
import { clamp, deltaDeg, wrapDeg360 } from '../util/units.js'
import { aoaLamps } from './indexer.js'
import { LIVE_SLOTS } from './pitMaterial.js'

/**
 * What every needle, drum, tape and lamp in the pit is showing.
 *
 * The scale functions here are used twice: once to print the dial and once to
 * drive the needle. An instrument whose needle is not where its own numbers say
 * it is would be worse than no instrument, and this is how that cannot happen.
 */

const names = [
  'IAS', 'MACHR', 'ALT', 'ALT10K', 'ALT1K', 'ALT100', 'VVI', 'RALT', 'L_RALTOFF', 'AOA', 'SWEEP', 'SWEEP_CMD',
  'RPM_L', 'RPM_R', 'EGT_L', 'EGT_R', 'FF_L', 'FF_R', 'FUEL10K', 'FUEL1K', 'FUEL100', 'FUEL_L', 'FUEL_R',
  'CARD', 'SHIP', 'DME100', 'DME10', 'DME1', 'ROLL', 'PITCH', 'COMPASS', 'GEAR_N', 'GEAR_M', 'FLAP', 'SLAT', 'BRAKE', 'HOOK',
  'SEC', 'MIN', 'HOUR', 'HYD_C', 'HYD_F', 'OIL_L', 'OIL_R', 'NOZ_L', 'NOZ_R', 'CABIN', 'G', 'G_MAX', 'G_MIN',
  'TURN', 'SLIP', 'STAB_L', 'STAB_R', 'RUDDER', 'SPLR_LO', 'SPLR_LI', 'SPLR_RI', 'SPLR_RO',
  'L_GEAR', 'L_WHEELS', 'L_SLOW', 'L_ON', 'L_FAST', 'L_SASP', 'L_SASR', 'L_SASY', 'L_FLAP', 'L_RATS', 'L_MASTER', 'L_HOOK',
  'L_ATHR', 'L_SCREEN', 'L_LOWALT', 'L_REDUCE', 'SW_SAS', 'SW_ISOL',
]
/** Slot number of each live value. Slot 0 is spare so that "none" is harmless. */
export const ID = Object.fromEntries(names.map((n, i) => [n, i + 1]))
if (names.length + 1 > LIVE_SLOTS) throw new Error('too many live values for the shader array')

/** Piecewise-linear dial law from [value, degrees] pairs. */
const law = (pts) => (v) => {
  if (v <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    if (v <= pts[i][0]) {
      const [a, x] = pts[i - 1]
      const [b, y] = pts[i]
      return x + ((v - a) / (b - a)) * (y - x)
    }
  }
  return pts[pts.length - 1][1]
}

/** Knots of calibrated airspeed at Mach one, sea level. */
const A0 = 661.47
/** Degrees of dial for each e-fold of speed, on the logarithmic part of it. */
const LOG = 163

export const SCALE = {
  /**
   * Airspeed. An open scale down where the aeroplane lands, 80 to 200 knots,
   * and from there round it is logarithmic - which is the trick of the
   * instrument: on a log scale, Mach number is airspeed plus a constant, so one
   * pointer can read both if the Mach ring is simply turned under it.
   */
  ias: (v) => (v <= 200 ? law([[0, 0], [60, 8], [80, 22], [100, 38], [120, 54], [150, 80], [200, 123]])(v) : 123 + LOG * Math.log(v / 200)),
  /** Where a Mach number is printed on its ring, with the ring at sea level. */
  mach: (m) => 123 + LOG * Math.log((m * A0) / 200),
  /** How far the ring has turned: nothing at sea level, backwards as you climb. */
  machRing: (kcas, m) => clamp(LOG * Math.log(Math.max(kcas, 60) / (Math.max(m, 0.09) * A0)), -170, 6),
  alt: (ft) => ((ft % 1000) / 1000) * 360,
  vvi: (fpm) => -90 + Math.sign(fpm) * law([[0, 0], [500, 39], [1000, 73], [2000, 111], [4000, 148], [6000, 172]])(Math.abs(fpm)),
  /** Radar altitude: half the dial for the last three hundred feet. */
  ralt: law([[0, 0], [100, 47], [200, 86], [300, 125], [400, 156], [500, 174], [600, 190], [800, 212], [1000, 233], [2000, 255], [3000, 274], [4000, 294], [5000, 316], [5400, 334]]),
  /** The two hydraulic needles are mirror images and meet at 3,000. */
  hyd: (psi) => 180 - (clamp(psi, 0, 4200) / 1000) * 30,
  oil: (psi) => 152 + clamp(psi, 0, 100) * 2.68,
  /** Nozzle area, per cent: the F110's gauge, not the TF30's nought to five. */
  noz: (pc) => 255 + clamp(pc, 0, 100) * 2.1,
  cabin: (kft) => 180 + clamp(kft, 0, 50) * 6,
  g: (g) => 270 + (clamp(g, -5, 10) - 1) * 22.4,
  /** Stabilizer, degrees trailing edge up. */
  stab: (up) => 96 - clamp(up, -15, 35) * 2.2,
}

const steps = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s)

/**
 * What is printed on the airspeed dial, and the two edges that decide how much
 * of it can be seen: millimetres from the middle, and degrees of dial.
 */
export const IAS_DIAL = {
  /** Knots with a mark, on the rim and then behind the mask; and those with a figure there. */
  low: steps(80, 200, 10),
  // The real scale goes on to 850. It is wound right round the dial, though, and
  // up there the window is only ever open when the pointer is back at nothing:
  // the one place it could be read from is stopped on the deck, as 800 knots.
  high: steps(200, 650, 10),
  fifties: steps(200, 650, 50),
  figures: steps(200, 600, 100),
  mach: [...steps(0.3, 1, 0.02), ...steps(1.05, 2.4, 0.05)],
  // The figures start at .4: a .3 would be at two hundred knots at sea level,
  // half under the end of the fixed rim, and all that shows of it is a hook.
  machFigures: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4],
  /**
   * Edge of the mask, and half the window in it: wide enough that there is
   * always a figure to read from, and not so wide that half of the next one is
   * showing as well.
   */
  mask: 22.6,
  window: 35,
  /** Inside edge of the Mach ring, and the fixed part of the rim that lies over it. */
  ring: 25,
  edge: [-7, 124.2],
}

/** Tape instruments: value to fraction of the scale's length. */
export const TAPE = {
  aoa: (u) => clamp(u, 0, 30) / 30,
  sweep: (d) => (clamp(d, 20, 68) - 20) / 48,
  // The bottom of each of these is squeezed up: nobody flies on 0 to 60 per cent.
  rpm: law([[0, 0], [60, 0.18], [70, 0.334], [80, 0.494], [90, 0.654], [100, 0.828], [110, 1]]),
  egt: law([[0, 0], [600, 0.181], [700, 0.335], [800, 0.494], [900, 0.655], [1000, 0.825], [1100, 1]]),
  ff: law([[0, 0], [1, 0.111], [2, 0.226], [3, 0.343], [4, 0.463], [5, 0.585], [17, 1]]),
  fuel: (lbs) => clamp(lbs / 7000, 0, 0.998),
}

/** Pounds in each group: forward and aft fuselage, then the two feed tanks. */
const [FWD, AFT, FEED_L, FEED_R] = AIRCRAFT.RESET_FUEL_LBS
const FULL_LBS = FWD + AFT + FEED_L + FEED_R
/**
 * Radar altitude, feet: how far the WHEELS are from what is under them. The
 * state measures from the aeroplane's reference point, which is eight feet up
 * when it is parked, and the real set is adjusted to read nothing on the deck.
 */
export const radarAltFt = (s) => Math.max((Number.isFinite(s.aglFt) ? s.aglFt : s.altFt || 0) - AIRCRAFT.GEAR_STATIC_HEIGHT_FT, 0)

/** What the pilot has set: bingo on the fuel gauge, the bug on the radar altimeter. */
export const SET = { bingoLbs: 4000, lowAltFt: 200, feedLbs: [FEED_L, FEED_R] }

/** A counter wheel: rolls smoothly, and the wheels above it only as it passes 9. */
function drum(value, place) {
  const v = Math.max(value, 0) / place
  const d = Math.floor(v) % 10
  if (place <= 1) return v % 10
  const below = v - Math.floor(v)
  return d + clamp((below - 0.9) * 10, 0, 1)
}

/**
 * Fill the live array.
 *
 * @param {Float32Array} out
 * @param {object} ctx what SceneRoot hands the cockpit each frame
 * @param {{t: number, blink: boolean, lag: object}} mem
 */
export function readLive(out, ctx, mem) {
  const { state: s, systems = {} } = ctx
  const set = (id, v) => {
    out[ID[id]] = v
  }
  const D = Math.PI / 180
  const n = (v) => (Number.isFinite(v) ? v : 0)

  const kcas = n(s.kcas)
  set('IAS', SCALE.ias(kcas) * D)
  set('MACHR', SCALE.machRing(kcas, n(s.mach) || kcas / A0) * D)

  const alt = Math.max(n(s.altFt), 0)
  set('ALT', SCALE.alt(alt) * D)
  set('ALT10K', drum(alt, 10000))
  set('ALT1K', drum(alt, 1000))
  set('ALT100', drum(alt, 100))
  set('VVI', SCALE.vvi(clamp(n(s.vsFpm), -6000, 6000)) * D)
  const agl = radarAltFt(s)
  set('RALT', SCALE.ralt(agl) * D)
  // Out of range it says so, and hides its pointer behind the mask.
  set('L_RALTOFF', agl > 5000 ? 1 : 0)
  set('AOA', TAPE.aoa(n(s.aoaUnits)))
  // The bar stands on the aft end of the scale: spread wings, long bar.
  const bar = (deg) => clamp(1 - TAPE.sweep(deg), 0.03, 0.998)
  set('SWEEP', bar(n(s.sweepDeg)))
  // Where the computer wants them. The screwjacks take seconds to catch up, and
  // while they do the two bars stand apart: that is how you know they are coming.
  set('SWEEP_CMD', bar(autoSweepDeg(n(s.mach))))

  // The two engines are never quite the same engine.
  const thr = clamp(n(systems.throttleLever ?? s.throttleNorm), 0, 1)
  const burner = !!systems.afterburner
  const tape = (id, f, v) => set(id, clamp(f(v), 0, 0.998))
  const n2 = n(s.n2)
  tape('RPM_L', TAPE.rpm, n2)
  tape('RPM_R', TAPE.rpm, n2 - 0.7)
  const egt = 450 + thr * 400 + (burner ? 30 : 0)
  tape('EGT_L', TAPE.egt, egt)
  tape('EGT_R', TAPE.egt, egt - 9)
  // Basic engine only: the gauge has never shown what the burner drinks.
  const ff = 1.1 + thr ** 3 * 9
  tape('FF_L', TAPE.ff, ff)
  tape('FF_R', TAPE.ff, ff * 0.985)
  const fuel = Math.max(n(s.fuelLbs) || FULL_LBS, 0)
  set('FUEL10K', drum(fuel, 10000))
  set('FUEL1K', drum(fuel, 1000))
  set('FUEL100', drum(fuel, 100))
  set('FUEL_L', TAPE.fuel((fuel * (AFT + FEED_L)) / FULL_LBS))
  set('FUEL_R', TAPE.fuel((fuel * (FWD + FEED_R)) / FULL_LBS))
  // The nozzle stands open at idle once the wheels are down, to spill thrust
  // without letting the engine spool away; it shuts toward MIL and opens again
  // in burner.
  const idle = (1 - thr) ** 2
  const noz = burner ? 62 : 4 + idle * (n(s.gearNorm) > 0.5 ? 92 : 30)
  set('NOZ_L', SCALE.noz(noz) * D)
  set('NOZ_R', SCALE.noz(noz + 1.5) * D)
  set('OIL_L', SCALE.oil(29 + thr * 24) * D)
  set('OIL_R', SCALE.oil(28 + thr * 24) * D)
  const demand = Math.abs((systems.gearNorm ?? 0) - (mem.gear ?? systems.gearNorm ?? 0)) + Math.abs((systems.flapNorm ?? 0) - (mem.flap ?? systems.flapNorm ?? 0))
  mem.gear = systems.gearNorm ?? 0
  mem.flap = systems.flapNorm ?? 0
  mem.hyd += ((demand > 1e-5 ? 2750 : 3000) - mem.hyd) * Math.min(1, n(ctx.dt) * 3)
  set('HYD_C', SCALE.hyd(mem.hyd) * D)
  set('HYD_F', -SCALE.hyd(mem.hyd * 0.99 + 20) * D)
  // The cabin climbs with the aeroplane to 8,000 feet and is held there.
  set('CABIN', SCALE.cabin(Math.min(alt, 8000) / 1000) * D)
  const g = n(s.nz ?? 1)
  mem.gMax = Math.max(mem.gMax ?? 1, g)
  mem.gMin = Math.min(mem.gMin ?? 1, g)
  set('G', SCALE.g(g) * D)
  set('G_MAX', SCALE.g(mem.gMax) * D)
  set('G_MIN', SCALE.g(mem.gMin) * D)
  // One needle's width is a four-minute turn, a degree and a half a second.
  set('TURN', clamp(n(s.yawRateDegS) / 1.5, -2.4, 2.4) * 11 * D)
  set('SLIP', clamp(-n(s.betaDeg) / 6, -1, 1))

  const hdg = wrapDeg360(n(s.headingDeg))
  set('CARD', -hdg * D)
  set('SHIP', deltaDeg(n(ctx.bearingToShipDeg), hdg) * D)
  const at = ctx.carrier?.position
  const nm = at && s.position ? Math.hypot(at.x - s.position.x, at.y - s.position.y, at.z - s.position.z) / 1852 : 0
  set('DME100', drum(nm, 100))
  set('DME10', drum(nm, 10))
  set('DME1', nm % 10)
  set('ROLL', -n(s.rollDeg) * D)
  set('PITCH', clamp(n(s.pitchDeg), -55, 55))
  set('COMPASS', hdg / 360)

  // Position indicators: 0 up, 1 on its way, 2 down.
  const flag = (v) => (v > 0.98 ? 2 : v < 0.02 ? 0 : 1)
  set('GEAR_N', flag(clamp(n(s.gearNorm) * 1.12, 0, 1)))
  set('GEAR_M', flag(n(s.gearNorm)))
  set('FLAP', clamp(n(s.flapNorm), 0, 1))
  set('SLAT', flag(clamp(n(s.flapNorm) * 1.6, 0, 1)))
  set('BRAKE', flag(n(s.speedbrakeNorm)))
  set('HOOK', flag(n(s.hookNorm)))
  // The two halves of the tail move together for pitch and apart for roll.
  const rolling = clamp(n(s.rollRateDegS) / 30, -1, 1)
  const up = -n(s.elevatorDeg)
  set('STAB_L', SCALE.stab(up - rolling * 5) * D)
  set('STAB_R', SCALE.stab(up + rolling * 5) * D)
  set('RUDDER', (180 - n(s.rudderDeg) * 1.6) * D)
  // Spoilers: 0 flush, 1 up, 2 drooped. Up on the side the wing is going down.
  // With the flaps past twenty-five of their thirty-five degrees the rest hang
  // a little below the wing, to keep the slot over the flap open; and with
  // direct lift engaged the inboard pair ride half up so that they can go
  // either way.
  const rest = n(s.flapNorm) * 35 > 25 ? 2 : 0
  const wing = (dir) => (dir * rolling > 0.25 ? 1 : rest)
  set('SPLR_LO', wing(-1))
  set('SPLR_RO', wing(1))
  set('SPLR_LI', systems.dlcArmed ? 1 : wing(-1))
  set('SPLR_RI', systems.dlcArmed ? 1 : wing(1))

  const t = mem.t
  set('SEC', ((t % 60) / 60) * Math.PI * 2)
  set('MIN', (((t / 60 + 24) % 60) / 60) * Math.PI * 2)
  set('HOUR', (((t / 3600 + 10.4) % 12) / 12) * Math.PI * 2)

  const lit = (id, on, v = 1) => set(id, on ? v : 0)
  const gear = n(s.gearNorm)
  const transit = gear > 0.02 && gear < 0.98
  lit('L_GEAR', transit || (systems.gearDown ? gear < 0.98 : gear > 0.02))
  // The real warning: flaps out past ten degrees of their thirty-five, power
  // back for a landing, and the wheels not down and locked for one.
  lit('L_WHEELS', n(s.flapNorm) * 35 > 10 && gear < 0.98 && n2 < 85 && mem.blink)
  // The indexer needs the gear down, and with the hook bypass switch in CARRIER
  // it flashes at you until the hook is down as well.
  const lamps = aoaLamps(n(s.aoaUnits))
  const live = gear > 0.98 && !s.weightOnWheels && (n(s.hookNorm) > 0.98 || mem.blink)
  lit('L_SLOW', live && lamps.slow)
  lit('L_ON', live && lamps.on)
  lit('L_FAST', live && lamps.fast)
  // AUTO THROT is not a light that says it is on. It comes up for ten seconds
  // when the system lets go other than by its own switch: the levers forced
  // against it, the wheels coming up, the weight coming on them. Only the
  // controls know which it was and how long ago, so they say both. Counted in
  // here it would start late, because this stands still in the outside views.
  lit('L_ATHR', !!systems.apcDropped && n(systems.apcDroppedS) < 10)
  lit('L_SASP', !systems.sasOn)
  lit('L_SASR', !systems.sasOn)
  lit('L_SASY', !systems.sasOn)
  // Flaps out above their limit is a caution on this aeroplane, not a placard.
  // The same thing lights REDUCE SPEED, up beside the VDI where you are looking.
  const overspeed = n(s.flapNorm) > 0.02 && kcas > 225
  lit('L_FLAP', overspeed)
  lit('L_REDUCE', overspeed)
  // Thrust is held back for the wire once there is weight on the wheels. That one
  // is an advisory, so it leaves MASTER CAUTION alone.
  lit('L_RATS', !!s.weightOnWheels && !systems.afterburner)
  // MASTER CAUTION flashes for a caution that was not there before, and goes on
  // flashing until it is dealt with. There is nothing here to press it with, so
  // dealing with it means putting right whatever lit it.
  const cautions = ['L_SASP', 'L_FLAP'].reduce((m, id, i) => m | (out[ID[id]] ? 1 << i : 0), 0)
  lit('L_MASTER', cautions && mem.blink)
  lit('L_HOOK', systems.hookDown ? n(s.hookNorm) < 0.98 : n(s.hookNorm) > 0.02)
  // Under the bug is under the bug, on the deck as well: the set has no way to
  // know what the wheels are doing.
  lit('L_LOWALT', agl < SET.lowAltFt)
  set('L_SCREEN', 1)
  const ease = (key, to) => {
    mem.sw[key] = (mem.sw[key] ?? to) + (to - (mem.sw[key] ?? to)) * Math.min(1, n(ctx.dt) * 18)
    set(key, mem.sw[key])
  }
  ease('SW_SAS', systems.sasOn ? 1 : -1)
  // Moving the handle down throws this one over for you.
  ease('SW_ISOL', systems.gearDown ? -1 : 1)
}

export const newMemory = () => ({ t: 0, blink: true, hyd: 3000, sw: {} })
