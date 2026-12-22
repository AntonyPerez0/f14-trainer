/**
 * The lettering of a display that draws with a beam.
 *
 * The HUD, the VDI and the HSD do not print characters, they steer a spot of
 * light round them, so a figure is a handful of straight strokes with round
 * ends and one weight throughout. A typeface next to that looks like a caption
 * somebody stuck on the glass.
 *
 * Each glyph is a list of polylines on a grid four wide and six high, y up.
 */
const G = {
  0: [[1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 1, 3, 0, 1, 0]],
  1: [[2, 0, 2, 6]],
  2: [[0, 5, 1, 6, 3, 6, 4, 5, 4, 4, 0, 0, 4, 0]],
  3: [[0, 6, 4, 6, 2, 3.6, 3, 3.6, 4, 2.6, 4, 1, 3, 0, 1, 0, 0, 1]],
  4: [[3, 0, 3, 6, 0, 2, 4, 2]],
  5: [[4, 6, 0, 6, 0, 3.4, 3, 3.4, 4, 2.4, 4, 1, 3, 0, 1, 0, 0, 0.8]],
  6: [[4, 5.2, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.4, 3, 3.4, 1, 3.4, 0, 2.4]],
  7: [[0, 6, 4, 6, 1.4, 0]],
  8: [[1, 3.2, 0, 4.2, 0, 5, 1, 6, 3, 6, 4, 5, 4, 4.2, 3, 3.2, 1, 3.2, 0, 2.2, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.2, 3, 3.2]],
  9: [[0, 0.8, 1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 3.6, 1, 2.6, 3, 2.6, 4, 3.6]],
  '+': [[0.4, 3, 3.6, 3], [2, 1.4, 2, 4.6]],
  '-': [[0.4, 3, 3.6, 3]],
  '.': [[2, 0, 2, 0.1]],
  C: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1]],
  E: [[4, 6, 0, 6, 0, 0, 4, 0], [0, 3, 3, 3]],
  G: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1, 4, 3, 2.4, 3]],
  I: [[2, 0, 2, 6]],
  N: [[0, 0, 0, 6, 4, 0, 4, 6]],
  R: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3], [2, 3, 4, 0]],
  S: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 4, 1, 3, 3, 3, 4, 2, 4, 1, 3, 0, 1, 0, 0, 1]],
  W: [[0, 6, 1, 0, 2, 4, 3, 0, 4, 6]],
}

/** Characters are four parts wide on a pitch of five and a half. */
const PITCH = 5.7
const ONE = 3.4 // a figure one is a single stroke, and does not need the room

const advance = (ch) => (ch === '1' || ch === '.' || ch === 'I' ? ONE : PITCH)

/** Width of a line of text, in heights. */
export function strokeWidth(s) {
  let w = 0
  for (const ch of s) w += advance(ch)
  return Math.max(w - (PITCH - 4), 0) / 6
}

/**
 * Trace a string as line segments.
 *
 * @param {string} s
 * @param {number} x  middle of the text (or its edge: see `align`), y up
 * @param {number} y  middle of its height
 * @param {number} h  height
 * @param {(x: number, y: number, start: boolean) => void} to pen: `start` lifts it
 * @param {-1|0|1} align which edge `x` is: left, middle, right
 */
export function strokeText(s, x, y, h, to, align = 0) {
  const k = h / 6
  const w = strokeWidth(s) * h
  let at = align < 0 ? x : align > 0 ? x - w : x - w / 2
  for (const ch of s) {
    const a = advance(ch)
    const shift = a === ONE ? -1.15 : 0
    for (const line of G[ch] ?? []) {
      for (let i = 0; i < line.length; i += 2) to(at + (line[i] + shift) * k, y + (line[i + 1] - 3) * k, i === 0)
    }
    at += a * k
  }
}
