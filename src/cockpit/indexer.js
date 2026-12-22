import { AIRCRAFT } from '../config/constants.js'

/**
 * Which angle-of-attack lamps are lit, from the units.
 *
 * One rule for the unit in front of the pilot, for the lights on the nose gear
 * that show the LSO the same thing, and for the copy in the outside views.
 *
 *   over 16        slow chevron            green approach light
 *   15.5 to 16     slow chevron, doughnut  amber
 *   14.5 to 15.5   doughnut                amber
 *   14 to 14.5     fast chevron, doughnut  amber
 *   under 14       fast chevron            red
 *
 * @returns {{slow: boolean, on: boolean, fast: boolean, light: 'green'|'amber'|'red'}}
 */
export function aoaLamps(units) {
  const err = units - AIRCRAFT.ONSPEED_AOA_UNITS
  const slow = err > AIRCRAFT.AOA_DONUT_BAND
  const fast = err < -AIRCRAFT.AOA_DONUT_BAND
  const on = Math.abs(err) <= AIRCRAFT.AOA_CHEVRON_BAND
  return { slow, on, fast, light: on ? 'amber' : slow ? 'green' : 'red' }
}
