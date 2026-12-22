import { COCKPIT } from '../config/constants.js'
import { OPENING, outline } from '../hud/combiner.js'

/**
 * Where everything in the front cockpit is, as numbers.
 *
 * No meshes in here. The same figures place the geometry, block the skylight
 * when the corners are darkened, and are what `npm test` casts its rays
 * against, so the picture and the promise about the picture cannot drift apart.
 *
 * Metres, aircraft frame: -Z nose, +Y up, +X right.
 */

/** Pilot design eye. Must match EYE_LOCAL in F14Model.js. */
export const EYE_LOCAL_M = { x: 0, y: COCKPIT.DESIGN_EYE_Y, z: -7.05 }

/** Where the pilot's eyes actually are: the design eye with the seat adjusted. */
export const VIEW_EYE_M = {
  x: EYE_LOCAL_M.x + COCKPIT.seatOffsetM[0],
  y: EYE_LOCAL_M.y + COCKPIT.seatOffsetM[1],
  z: EYE_LOCAL_M.z + COCKPIT.seatOffsetM[2],
}

const tan = (deg) => Math.tan((deg * Math.PI) / 180)

/**
 * The window: within this cone, seen from the pilot's eyes, nothing solid may
 * sit in the way for at least `clearRangeM`.
 *
 * Fourteen degrees of look-down, because that is what an approach needs and not
 * a degree of it is spare: on speed the jet carries 7.8 degrees of pitch on a
 * 3.5 degree flight path, so the spot where the wheels will meet the deck is
 * 11.3 degrees below the nose. The coaming has to be under that, with room left
 * for the ramp to slide beneath you.
 */
export const SIGHTLINE = {
  maxDepressionDeg: 14,
  maxElevationDeg: 25,
  halfAzimuthDeg: 35,
  clearRangeM: 5,
}

/** Sill of the canopy: the height at which the walls stop and the glass starts. */
export const SILL = { y: 0.85, halfW: 0.42, zFwd: -8.2, zAft: -5.9 }

/**
 * The faces everything is bolted to: origin at the middle of the top edge,
 * leaning away at the top by `tiltDeg`.
 *
 * The two instrument panels hang under the coaming either side of a narrow
 * stack - weapons panel, VDI, HSD - that stands a hand's breadth proud of them.
 * The knee panels carry on down from the instrument panels, and the vertical
 * consoles slope from there to the side consoles.
 */
export const PANEL = { origin: [0, 1.012, -7.75], tiltDeg: 9, halfW: 0.4, height: 0.292 }
export const KNEE = { origin: [0, 0.722, -7.7], tiltDeg: 4 }
export const VDI_FACE = { origin: [0, 0.957, -7.648], tiltDeg: 16 }
export const HSD_FACE = { origin: [0, 0.796, -7.608], tiltDeg: 27 }
export const PEDESTAL = { origin: [0, 0.612, -7.545], tiltDeg: 14 }
/**
 * The vertical consoles: where the slope meets the side console, and how long
 * it is. Forward of `z` belongs to the slope, aft of it to the console.
 */
export const SLOPE = { x: 0.387, y: 0.622, z: -7.42, len: 0.287, riseDeg: 29.2, rollDeg: 5, halfW: 0.102 }

/**
 * The weapons panel in its housing, straight under the windscreen. Its top is
 * as high as the look-down allows and no higher.
 */
export const HOUSING = { w: 0.264, aft: -7.638, fwd: -7.79, yLow: 0.954, yHigh: 1.06, leanDeg: 11 }

/**
 * Height of the coaming's rolled lip. Level across the middle, then it drapes
 * away on either side right down to the canopy sill, which is what gives the
 * Tomcat its view down past the nose on both quarters.
 */
export function lipY(x) {
  const t = Math.min(Math.max((Math.abs(x) - 0.185) / 0.225, 0), 1)
  return 1.066 - 0.211 * Math.pow(t, 1.25)
}
export const LIP_Z = -7.66
/** Its crest, a third of a metre further on: the line you look over. */
export const CREST = { y: 0.978, z: -8.0 }

/**
 * The solids that make up the shell, as `[size, position]` boxes.
 *
 * They began as a list because the first cockpit here was a single box with the
 * camera inside it, and a box has a front face. They are still a list for the
 * same reason, and now also because these are what the skylight is tested
 * against when the pit's corners are darkened.
 */
export const STRUCTURE_PANELS = [
  { name: 'floor', size: [1.1, 0.06, 2.6], pos: [0, 0.06, -7.0] },
  { name: 'left wall', size: [0.08, 0.8, 2.6], pos: [-0.53, 0.44, -7.0] },
  { name: 'right wall', size: [0.08, 0.8, 2.6], pos: [0.53, 0.44, -7.0] },
  { name: 'rear bulkhead', size: [1.1, 0.86, 0.06], pos: [0, 0.5, -6.05] },
  { name: 'forward shroud', size: [1.1, 0.8, 0.06], pos: [0, 0.45, -8.1] },
  { name: 'left console', size: [0.23, 0.52, 1.35], pos: [-0.385, 0.35, -6.8] },
  { name: 'right console', size: [0.23, 0.52, 1.35], pos: [0.385, 0.35, -6.8] },
  { name: 'left vertical console, upper', size: [0.2, 0.06, 0.13], pos: [-0.387, 0.68, -7.6] },
  { name: 'left vertical console, lower', size: [0.2, 0.06, 0.13], pos: [-0.387, 0.61, -7.48] },
  { name: 'right vertical console, upper', size: [0.2, 0.06, 0.13], pos: [0.387, 0.68, -7.6] },
  { name: 'right vertical console, lower', size: [0.2, 0.06, 0.13], pos: [0.387, 0.61, -7.48] },
  { name: 'glareshield lip', size: [0.4, 0.02, 0.08], pos: [0, 1.04, -7.705] },
  { name: 'glareshield middle', size: [0.42, 0.03, 0.12], pos: [0, 1.0, -7.8] },
  { name: 'glareshield forward', size: [0.5, 0.03, 0.2], pos: [0, 0.955, -7.94] },
  { name: 'glareshield left', size: [0.17, 0.03, 0.36], pos: [-0.3, 0.915, -7.85] },
  { name: 'glareshield right', size: [0.17, 0.03, 0.36], pos: [0.3, 0.915, -7.85] },
  { name: 'instrument panel, upper', size: [0.44, 0.1, 0.03], pos: [0, 0.955, -7.768] },
  { name: 'instrument panel, middle', size: [0.66, 0.1, 0.03], pos: [0, 0.855, -7.752] },
  { name: 'instrument panel, lower', size: [0.8, 0.1, 0.03], pos: [0, 0.76, -7.737] },
  { name: 'weapons panel', size: [0.264, 0.1, 0.08], pos: [0, 1.003, -7.69] },
  { name: 'VDI', size: [0.22, 0.15, 0.1], pos: [0, 0.875, -7.7] },
  { name: 'HSD', size: [0.21, 0.16, 0.1], pos: [0, 0.71, -7.63] },
  { name: 'knee panels', size: [0.6, 0.12, 0.03], pos: [0, 0.66, -7.72] },
]

/** Things that shade the pit but that the pilot brought in with him. */
export const SOFT_OCCLUDERS = [
  { name: 'seat pan', size: [0.42, 0.2, 0.5], pos: [0, 0.34, -6.6] },
  { name: 'seat back', size: [0.4, 0.9, 0.16], pos: [0, 0.8, -6.42] },
  { name: 'pilot', size: [0.32, 0.42, 0.2], pos: [0, 0.66, -6.72] },
  { name: 'left leg', size: [0.13, 0.13, 0.5], pos: [-0.13, 0.52, -7.0] },
  { name: 'right leg', size: [0.13, 0.13, 0.5], pos: [0.13, 0.52, -7.0] },
]

/* ------------------------------------------------------------------ *
 *  The windscreen's flat centre pane                                    *
 * ------------------------------------------------------------------ */

/**
 * The pane the HUD is thrown on, as the plane it lies in.
 *
 * It meets the canopy bow at the top and runs down and forward to the deck in
 * front of the glareshield. combiner.js says what ANGLE the opening in its frame
 * subtends from the seat; `onPane` puts those angles on the glass, so the metal
 * you see and the edge the symbology is trimmed to are one shape.
 */
export const PANE = { top: [0, 1.405, -7.535], down: [0, -0.505, -0.67] }

/**
 * A point of the pane from the seat, by its tangents right and up. `near` below
 * one brings it back along the same line toward the pilot.
 */
export function onPane(u, v, near = 1) {
  const [, dy, dz] = PANE.down
  // Normal to a plane that is level from side to side.
  const t = ((PANE.top[1] - VIEW_EYE_M.y) * -dz + (PANE.top[2] - VIEW_EYE_M.z) * dy) / (v * -dz - dy)
  return [VIEW_EYE_M.x + u * t * near, VIEW_EYE_M.y + v * t * near, VIEW_EYE_M.z - t * near]
}

/** The rim of the opening, aircraft frame: what HUD.js trims the symbology to. */
export const openingPoints = (n) =>
  Array.from({ length: n }, (_, i) => onPane(...outline(OPENING, (i / n) * Math.PI * 2)))

/**
 * What is bolted to the frame round it: where each sits seen from the seat, in
 * degrees right and up of the datum line, and how far toward the pilot it stands
 * from the glass.
 */
export const INDEXER = { az: -19.2, el: -4, near: 0.82 }
export const CAUTIONS = { az: -14.2, el: -4, near: 0.885 }
export const THREATS = { az: 14.2, el: -3, near: 0.895 }
export const STALLS = { az: 14, el: 4.2, near: 0.91 }
