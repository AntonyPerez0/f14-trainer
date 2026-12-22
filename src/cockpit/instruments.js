import { AIRCRAFT } from '../config/constants.js'
import { clamp, deltaDeg, wrapDeg360 } from '../util/units.js'
import { LIVE_SLOTS } from './pitMaterial.js'

/**
 * What every needle, drum, tape and lamp in the pit is showing.
 *
 * The scale functions here are used twice: once to print the dial and once to
 * drive the needle. An instrument whose needle is not where its own numbers say
 * it is would be worse than no instrument, and this is how that cannot happen.
 */

const names = [
  'IAS', 'MACH0', 'MACH1', 'MACH2', 'ALT', 'ALT10K', 'ALT1K', 'ALT100', 'VVI', 'RALT', 'AOA', 'SWEEP', 'SWEEPCMD',
  'RPM_L', 'RPM_R', 'TIT_L', 'TIT_R', 'FF_L', 'FF_R', 'FUEL10K', 'FUEL1K', 'FUEL100', 'FUEL10', 'FUEL_L', 'FUEL_R',
  'CARD', 'SHIP', 'ROLL', 'PITCH', 'COMPASS', 'GEAR_N', 'GEAR_M', 'FLAP', 'SLAT', 'BRAKE', 'HOOK',
  'SEC', 'MIN', 'HOUR', 'HYD_C', 'HYD_F', 'OIL_L', 'OIL_R', 'NOZ_L', 'NOZ_R', 'CABIN', 'G', 'STAB',
  'L_GEAR', 'L_WHEELS', 'L_SLOW', 'L_ON', 'L_FAST', 'L_DLC', 'L_APC', 'L_SASP', 'L_SASR', 'L_SASY', 'L_HOOK',
  'L_LDG', 'L_CRUISE', 'L_BRAKE', 'L_AB', 'L_SCREEN', 'L_BALL', 'L_LOWALT',
  'SW_SAS', 'SW_APC', 'SW_DLC', 'SW_BRAKE',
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

export const SCALE = {
  ias: law([[0, 0], [80, 22], [200, 142], [400, 246], [600, 306], [800, 342]]),
  alt: (ft) => ((ft % 1000) / 1000) * 360,
  vvi: (fpm) => -90 + Math.sign(fpm) * law([[0, 0], [1000, 62], [2000, 104], [4000, 144], [6000, 172]])(Math.abs(fpm)),
  ralt: law([[0, 0], [100, 60], [200, 110], [400, 160], [600, 190], [1000, 230], [5000, 312]]),
  hyd: law([[0, -140], [4000, 140]]),
  oil: law([[0, -130], [100, 130]]),
  noz: law([[0, -130], [5, 130]]),
  cabin: law([[0, -140], [50, 140]]),
}

/** Tape instruments: value to fraction of the scale's length. */
export const TAPE = {
  aoa: (u) => clamp(u, 0, 30) / 30,
  sweep: (d) => (clamp(d, 20, 75) - 20) / 55,
  rpm: (p) => clamp((p - 20) / 90, 0, 0.998),
  tit: (c) => clamp((c - 200) / 800, 0, 0.998),
  ff: (k) => clamp(k / 12, 0, 0.998),
}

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

  set('IAS', SCALE.ias(n(s.kcas)) * D)
  const mach = clamp(n(s.mach), 0, 2.4)
  set('MACH0', Math.floor(mach) % 10)
  set('MACH1', Math.floor(mach * 10) % 10)
  set('MACH2', Math.floor(mach * 100) % 10)

  const alt = Math.max(n(s.altFt), 0)
  set('ALT', SCALE.alt(alt) * D)
  set('ALT10K', drum(alt, 10000))
  set('ALT1K', drum(alt, 1000))
  set('ALT100', drum(alt, 100))
  set('VVI', SCALE.vvi(clamp(n(s.vsFpm), -6000, 6000)) * D)
  const agl = Math.max(n(s.aglFt ?? s.altFt), 0)
  set('RALT', SCALE.ralt(agl) * D)
  set('AOA', TAPE.aoa(n(s.aoaUnits)))
  set('SWEEP', TAPE.sweep(n(s.sweepDeg)))
  set('SWEEPCMD', TAPE.sweep(n(s.sweepDeg)))

  // The two engines are never quite the same engine.
  const thr = n(systems.throttleLever ?? s.throttleNorm)
  const n2 = n(s.n2)
  set('RPM_L', TAPE.rpm(n2))
  set('RPM_R', TAPE.rpm(n2 - 0.7))
  const tit = 480 + thr * 390 + (systems.afterburner ? 40 : 0)
  set('TIT_L', TAPE.tit(tit))
  set('TIT_R', TAPE.tit(tit - 9))
  const ff = 1.1 + thr * thr * 8.2 + (systems.afterburner ? 2 : 0)
  set('FF_L', TAPE.ff(ff))
  set('FF_R', TAPE.ff(ff * 0.985))
  const fuel = Math.max(n(s.fuelLbs) || AIRCRAFT.RESET_FUEL_LBS.reduce((a, b) => a + b, 0), 0)
  set('FUEL10K', drum(fuel, 10000))
  set('FUEL1K', drum(fuel, 1000))
  set('FUEL100', drum(fuel, 100))
  set('FUEL10', drum(fuel, 10))
  set('FUEL_L', clamp(fuel / 2 / 10000, 0, 0.998))
  set('FUEL_R', clamp(fuel / 2 / 10000 - 0.006, 0, 0.998))
  set('NOZ_L', SCALE.noz(systems.afterburner ? 3.4 : 4.4 - thr * 3.6) * D)
  set('NOZ_R', SCALE.noz(systems.afterburner ? 3.4 : 4.4 - thr * 3.6) * D)
  set('OIL_L', SCALE.oil(28 + thr * 26) * D)
  set('OIL_R', SCALE.oil(27 + thr * 26) * D)
  const demand = Math.abs((systems.gearNorm ?? 0) - (mem.gear ?? 0)) + Math.abs((systems.flapNorm ?? 0) - (mem.flap ?? 0))
  mem.gear = systems.gearNorm ?? 0
  mem.flap = systems.flapNorm ?? 0
  mem.hyd += ((demand > 1e-5 ? 2750 : 3000) - mem.hyd) * Math.min(1, n(ctx.dt) * 3)
  set('HYD_C', SCALE.hyd(mem.hyd) * D)
  set('HYD_F', SCALE.hyd(mem.hyd * 0.99 + 20) * D)
  set('CABIN', SCALE.cabin(alt < 5000 ? alt / 1000 : 5) * D)
  set('G', (clamp(n(s.nz ?? 1), -2, 8) - 1) * 36 * D)

  const hdg = wrapDeg360(n(s.headingDeg))
  set('CARD', -hdg * D)
  set('SHIP', deltaDeg(n(ctx.bearingToShipDeg), hdg) * D)
  set('ROLL', -n(s.rollDeg) * D)
  set('PITCH', clamp(n(s.pitchDeg), -55, 55))
  set('COMPASS', hdg / 360)

  // Position indicators: 0 up, 1 barber pole, 2 down.
  const flag = (v) => (v > 0.98 ? 2 : v < 0.02 ? 0 : 1)
  set('GEAR_N', flag(clamp(n(s.gearNorm) * 1.12, 0, 1)))
  set('GEAR_M', flag(n(s.gearNorm)))
  set('FLAP', clamp(n(s.flapNorm), 0, 1))
  set('SLAT', clamp(n(s.flapNorm) * 1.6, 0, 1))
  set('BRAKE', flag(n(s.speedbrakeNorm)))
  set('HOOK', flag(n(s.hookNorm)))
  set('STAB', clamp((n(s.elevatorDeg) + 10) / 30, 0, 1))

  const t = mem.t
  set('SEC', ((t % 60) / 60) * Math.PI * 2)
  set('MIN', (((t / 60 + 24) % 60) / 60) * Math.PI * 2)
  set('HOUR', (((t / 3600 + 10.4) % 12) / 12) * Math.PI * 2)

  const lit = (id, on, v = 1) => set(id, on ? v : 0)
  const gear = n(s.gearNorm)
  const transit = gear > 0.02 && gear < 0.98
  lit('L_GEAR', transit || (systems.gearDown ? gear < 0.98 : gear > 0.02))
  // The real warning: flaps coming down for a landing the wheels are not.
  lit('L_WHEELS', n(s.flapNorm) > 0.28 && !systems.gearDown && mem.blink)
  const err = n(s.aoaUnits) - AIRCRAFT.ONSPEED_AOA_UNITS
  const live = gear > 0.5 && !s.weightOnWheels
  lit('L_SLOW', live && err > AIRCRAFT.AOA_DONUT_BAND * 0.6)
  lit('L_ON', live && Math.abs(err) <= AIRCRAFT.AOA_DONUT_BAND)
  lit('L_FAST', live && err < -AIRCRAFT.AOA_DONUT_BAND * 0.6)
  lit('L_DLC', systems.dlcArmed)
  lit('L_APC', systems.apcEngaged)
  lit('L_SASP', !systems.sasOn)
  lit('L_SASR', !systems.sasOn)
  lit('L_SASY', !systems.sasOn)
  lit('L_HOOK', systems.hookDown && n(s.hookNorm) < 0.98)
  lit('L_LDG', gear > 0.5)
  lit('L_CRUISE', gear <= 0.5)
  lit('L_BRAKE', n(s.speedbrakeNorm) > 0.05)
  lit('L_AB', !!systems.afterburner)
  lit('L_BALL', !!systems.ballCalled)
  lit('L_LOWALT', agl < 200 && !s.weightOnWheels)
  set('L_SCREEN', 1)
  const ease = (key, to) => {
    mem.sw[key] = (mem.sw[key] ?? to) + (to - (mem.sw[key] ?? to)) * Math.min(1, n(ctx.dt) * 18)
    set(key, mem.sw[key])
  }
  ease('SW_SAS', systems.sasOn ? 1 : -1)
  ease('SW_APC', systems.apcEngaged ? 1 : -1)
  ease('SW_DLC', systems.dlcArmed ? 1 : -1)
  ease('SW_BRAKE', systems.speedbrake ? 1 : -1)
}

export const newMemory = () => ({ t: 0, blink: true, hyd: 3000, sw: {} })
