import { COCKPIT } from '../config/constants.js'
import { HUD_ASPECT, HUD_CORNER, HUD_DEPRESSION_DEG, HUD_FOV_DEG } from '../hud/combiner.js'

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

/** The instrument panel's own frame: origin top centre, leaning away at the top. */
export const PANEL = {
  origin: [0, 1.035, -7.66],
  tiltDeg: 18.3,
  halfW: 0.4,
  height: 0.5,
}

/** Height of the glareshield's rolled lip, highest in the middle. */
export function lipY(x) {
  const t = Math.min(Math.max((Math.abs(x) - 0.14) / 0.28, 0), 1)
  return 1.049 - 0.1 * t * Math.sqrt(t)
}
export const LIP_Z = -7.62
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
  { name: 'glareshield lip', size: [0.44, 0.03, 0.08], pos: [0, 1.035, -7.655] },
  { name: 'glareshield middle', size: [0.56, 0.03, 0.14], pos: [0, 1.0, -7.765] },
  { name: 'glareshield forward', size: [0.5, 0.03, 0.2], pos: [0, 0.955, -7.94] },
  { name: 'glareshield left', size: [0.17, 0.03, 0.4], pos: [-0.33, 0.95, -7.82] },
  { name: 'glareshield right', size: [0.17, 0.03, 0.4], pos: [0.33, 0.95, -7.82] },
  { name: 'instrument panel, upper', size: [0.8, 0.16, 0.05], pos: [0, 0.93, -7.665] },
  { name: 'instrument panel, middle', size: [0.8, 0.16, 0.05], pos: [0, 0.77, -7.61] },
  { name: 'instrument panel, lower', size: [0.8, 0.18, 0.05], pos: [0, 0.6, -7.555] },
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
 *  The combiner glass                                                 *
 * ------------------------------------------------------------------ */

/**
 * The plate of glass the symbology appears on.
 *
 * combiner.js says what ANGLE it subtends; this puts a real piece of glass
 * there. The plate leans back at the top the way the real one does, and its
 * outline is the eye's rounded rectangle projected onto that lean, so from the
 * seat it is exactly the shape the HUD clips to.
 */
export const HUD_GLASS = {
  distM: 0.58,
  leanDeg: 24,
  halfV: tan(HUD_FOV_DEG / 2),
  get halfU() {
    return this.halfV * HUD_ASPECT
  },
  get centreV() {
    return -(HUD_DEPRESSION_DEG * 2 * this.halfV) / HUD_FOV_DEG
  },
  corner: HUD_CORNER,
}

/** A point of the glass, from its angular position (tangents, right and up). */
export function onHudGlass(u, v) {
  const g = HUD_GLASS
  const cv = v - g.centreV
  // Plane through the glass centre, tipped so that its top edge is nearer.
  const t = g.distM / (1 + cv * tan(g.leanDeg))
  return [VIEW_EYE_M.x + u * t, VIEW_EYE_M.y + v * t, VIEW_EYE_M.z - t]
}

/** Centre of the plate, aircraft frame. HUD.js hangs the symbology's edge here. */
export const HUD_GLASS_CENTRE = onHudGlass(0, HUD_GLASS.centreV)

/** The AoA indexer, just outboard of the glass: see HUD._indexer(). */
export const INDEXER = {
  u: -HUD_GLASS.halfU * 1.2,
  v: HUD_GLASS.centreV + HUD_GLASS.halfV * 0.78,
  /** One of HUD.js's drawing units, as a tangent. */
  unit: HUD_GLASS.halfV / 150,
}
