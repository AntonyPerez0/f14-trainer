/**
 * Where the head-up display is, how big it is, and where each thing on it goes.
 *
 * The F-14A and B have no combiner glass. The projector sits under the
 * glareshield and throws the picture straight onto the flat centre pane of the
 * windscreen, so two edges trim what the pilot sees: the round field of view of
 * the projector's lens, and the opening in the heavy frame round the pane.
 * Whatever is outside either one is simply not there.
 *
 * TWO PROPERTIES FALL OUT OF THAT
 *
 * It moves when you look around. The pane is bolted to the aeroplane, so
 * turning your head slides the symbology across the view and eventually out of
 * it. Look over your shoulder at the boat in the break and there is no HUD,
 * which is exactly the situation a real pilot is in.
 *
 * It scales when you zoom, because every size in here is an angle.
 *
 * No three.js in here: these are numbers, and `npm test` checks them without a
 * GPU. Angles are degrees, right and up; `[u, v]` pairs are tangents.
 */

import { strokeWidth } from './strokeFont.js'

const RAD = Math.PI / 180
/** How wide a heading is, in heights. */
const TWO_FIGURES = strokeWidth('23')
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** The projector's field of view: a circle, this many degrees across. */
export const HUD_FIELD_DEG = 20

/**
 * How far the aircraft symbol, and the middle of the field with it, sit below
 * the aeroplane's datum line.
 *
 * Five degrees, and this is the number that makes an F-14 HUD an F-14 HUD. The
 * pitch lines are measured from the SYMBOL, so symbol and lines come down
 * together: against each other they read true pitch, but the horizon line on the
 * glass lies five degrees under the horizon outside. It is an attitude
 * indicator held up in front of you, not a ladder painted on the world. The
 * velocity vector is the exception - it is laid on the real point you are going
 * to - and because the field is tipped down with the symbol, the vector is
 * comfortably on the glass on an approach, eleven degrees below the nose.
 *
 * Set this to zero and the lines become conformal, and the aeroplane something
 * other than a Tomcat.
 */
export const HUD_DEPRESSION_DEG = 5

/**
 * The hole in the windscreen frame, seen from the seat: a tall, nearly round
 * opening whose foot is out of sight behind the glareshield and whose head runs
 * up to the canopy bow, with only a finger of metal between the two. It is widest
 * just above the ship on an approach, and that is what keeps the lens in the pane
 * until half a second before the ramp.
 */
export const OPENING = { centreDeg: -5, halfWDeg: 12.4, halfHDeg: 21.6, power: 2.5 }

/**
 * The outside of the same frame: legs as wide as a hand, a head hardly there.
 * The legs draw in as they go down the nose.
 */
export const FRAME = { centreDeg: -5, halfWDeg: 17.2, halfHDeg: 25, power: 2.7 }

/**
 * A point on one of those two outlines, as tangents. `a` runs from 0 at the
 * right, up over the top, to 2 pi.
 */
export function outline(shape, a) {
  const c = Math.cos(a)
  const s = Math.sin(a)
  const p = 2 / shape.power
  let x = Math.sign(c) * Math.pow(Math.abs(c), p) * shape.halfWDeg
  const y = shape.centreDeg + Math.sign(s) * Math.pow(Math.abs(s), p) * shape.halfHDeg
  if (shape === FRAME && y < -3) x *= 1 - 0.011 * Math.min(-3 - y, 12)
  // Nothing of the pane goes on down past the deck it stands on.
  return [Math.tan(x * RAD), Math.tan(Math.max(y, -16.5) * RAD)]
}

/** Is a direction (degrees from the datum line) inside the opening? */
export function inOpening(azDeg, elDeg, grow = 0) {
  const x = Math.abs(azDeg) / (OPENING.halfWDeg + grow)
  const y = Math.abs(elDeg - OPENING.centreDeg) / (OPENING.halfHDeg + grow)
  return Math.pow(x, OPENING.power) + Math.pow(y, OPENING.power) < 1
}

/** Is a direction inside the projector's field? */
export const inField = (azDeg, elDeg) => Math.hypot(azDeg, elDeg + HUD_DEPRESSION_DEG) < HUD_FIELD_DEG / 2

/* ------------------------------------------------------------------ *
 *  The landing format                                                  *
 * ------------------------------------------------------------------ */

/**
 * Where everything sits, in degrees from the aircraft symbol, right and up.
 *
 * There is no airspeed on this display and no barometric altitude, and that is
 * not an omission: the F-14 put those on dials. LDG gives you heading, attitude,
 * where you are going, how the wing is doing, how fast you are sinking and how
 * high the radar says you are.
 */
export const LDG = {
  /** Height of a figure, and of the smaller ones on the pitch lines. */
  digit: 0.85,
  small: 0.5,
  heading: { y: 5.4, labelY: 6.25, caretY: 4.95, perDeg: 0.232, marks: 7, stepDeg: 5 },
  /** Three thousand feet a minute, up at the top, in thousands. */
  vsi: { x: -5.2, labelX: -5.85, perThousand: 1.73, dots: 7, stepFpm: 500, maxFpm: 1500 },
  /** Fourteen hundred feet of it; 1 is level with the symbol. */
  ralt: { x: 5.2, labelX: 5.75, perThousand: 4.3, dots: 8, stepFt: 200, level: 1000, maxFt: 2000 },
  /** Pitch lines: from the gap in the middle out to the figures. */
  line: { inner: 0.5, outer: 3.85 },
  symbol: { inner: 0.55, outer: 1.75, leg: 0.55 },
  /** The E, under the left wing, and how far it moves for a unit of AoA. */
  bracket: { x: -1.1, arm: 0.32, half: 0.58, perUnit: 0.3, max: 2 },
  vector: { r: 0.32, wing: 0.95, tail: 0.75 },
}

/**
 * Degrees of the seven heading marks: every five, nearest the nose first out.
 * `every` is how many degrees apart the figures are: see `fitting`.
 */
export function headingMarks(headingDeg, every = 10) {
  const { marks, stepDeg, perDeg } = LDG.heading
  const near = Math.round(headingDeg / stepDeg) * stepDeg
  const half = (marks - 1) / 2
  return Array.from({ length: marks }, (_, i) => {
    const deg = near + (i - half) * stepDeg
    const x = (deg - headingDeg) * perDeg
    const hdg = ((deg % 360) + 360) % 360
    // Only the figures that fit on the scale whole: past that they run into the
    // ones on the end of a pitch line.
    return { deg: hdg, x, label: hdg % every === 0 && Math.abs(deg - headingDeg) < 12.5 ? String(hdg / 10) : null }
  })
}

/**
 * The parts of the glass that belong to the heading scale, each as [left, bottom,
 * right, top] in degrees from the symbol: the scale, and the caret hanging under
 * it. Pitch lines stop at the edge of them.
 *
 * Something is always coming through there: a line every five degrees of nose,
 * and in level flight and again in the groove one of them lies right across the
 * figures. The aeroplane lets it, and a pilot has the eyes for it; at the size
 * a window gives it, 23 24 25 turns into a smear, so here the scale wins.
 */
export function headingBand({ spread, digitPx, smallPx, headingY }, ppd) {
  const H = LDG.heading
  // Never less than a couple of beam widths, whatever a degree is worth here.
  const air = Math.max(0.22, 3 / ppd)
  const x = (H.marks / 2) * H.stepDeg * H.perDeg * spread + air
  // Above the scale there is room for the figures under a line as well, so that
  // a line coming down the glass goes out with its number and not after it.
  const y = (H.y - 0.2) * spread - air
  const c = 0.27 * spread + air
  return [[-x, y, x, headingY + (digitPx / 2 + smallPx) / ppd + 0.18 + air], [-c, (H.caretY - 0.5) * spread - air, c, y]]
}

/**
 * What is left of the line from a to b outside a box, as [from, to] fractions of
 * its length: all of it, one end, both ends, or nothing.
 */
export function outside([ax, ay], [bx, by], [l, b, r, t]) {
  let from = 0
  let to = 1
  for (const [p, d, lo, hi] of [[ax, bx - ax, l, r], [ay, by - ay, b, t]]) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return [[0, 1]]
      continue
    }
    const k = [(lo - p) / d, (hi - p) / d]
    from = Math.max(from, Math.min(...k))
    to = Math.min(to, Math.max(...k))
  }
  if (from >= to) return [[0, 1]]
  return [[0, from], [to, 1]].filter(([a, c]) => c - a > 1e-6)
}

/** Height of the vertical speed caret, degrees from the symbol. */
export const vsiY = (fpm) => (clamp(fpm, -LDG.vsi.maxFpm, LDG.vsi.maxFpm) / 1000) * LDG.vsi.perThousand

/** Height of the radar altitude caret, degrees from the symbol. */
export const raltY = (ft) => ((clamp(ft, 0, LDG.ralt.maxFt) - LDG.ralt.level) / 1000) * LDG.ralt.perThousand

/**
 * Where the middle bar of the E is, degrees from the aircraft symbol's wing.
 *
 * Against the WING, not the velocity vector: level with it is on speed. Slow -
 * too many units - and the E sinks, so the wing stands above it and the nose
 * wants to come down.
 */
export const bracketY = (units, onSpeed) => clamp((onSpeed - units) * LDG.bracket.perUnit, -LDG.bracket.max, LDG.bracket.max)

/** The pitch lines: every five degrees to thirty, then every ten. */
export const PITCH_LINES = [
  ...[-90, -80, -70, -60, -50, -40],
  ...Array.from({ length: 13 }, (_, i) => -30 + i * 5),
  ...[40, 50, 60, 70, 80, 90],
]

/* ------------------------------------------------------------------ *
 *  On screen                                                           *
 * ------------------------------------------------------------------ */

/**
 * Pixels to a degree at the middle of the view.
 *
 * Straight perspective, so it goes through the tangent of the half angle.
 * Dividing the window's height by the field of view is the tempting shortcut,
 * and it is wrong.
 */
export function pxPerDeg(cameraFovDeg, screenH) {
  return ((screenH / 2) * Math.tan(RAD)) / Math.tan((cameraFovDeg * RAD) / 2)
}

/**
 * What the size of the window does to the format.
 *
 * On a desk nothing: every angle is the aeroplane's. On a telephone a figure at
 * its true size is five pixels tall, so the fixed scales are spread about the
 * symbol until they fill the field, and the figures are allowed to grow a little
 * more than the spaces between them. The pitch lines and the velocity vector are
 * measurements, and are never touched.
 *
 * @param {number} ppd pixels to a degree
 */
export function fitting(ppd) {
  const spread = clamp(8.6 / (LDG.digit * ppd), 1, 1.27)
  const digitPx = Math.max(LDG.digit * spread * ppd, 8)
  const H = LDG.heading
  return {
    spread,
    digitPx,
    // Figures on every ten degrees, as the aeroplane has them, for as long as
    // there is a clear gap between one number and the next. On the smallest
    // telephones there is not, and 23 24 25 is one long number.
    headingEvery: 10 * H.perDeg * spread * ppd - TWO_FIGURES * digitPx > digitPx / 2 ? 10 : 20,
    // Where the heading figures go, in degrees on the glass: where they belong,
    // or a pixel and a half clear of the marks if they have had to grow.
    headingY: Math.max(H.labelY * spread, (H.y + 0.2) * spread + (digitPx / 2 + 1.5) / ppd),
    smallPx: Math.max(LDG.small * ppd, 6.4),
    linePx: clamp(0.115 * ppd, 1.25, 3),
  }
}
