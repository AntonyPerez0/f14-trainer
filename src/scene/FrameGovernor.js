/**
 * Keeps it smooth on whatever it is running on.
 *
 * What a machine says about itself is a poor guide to what it can draw, so the
 * tier in util/device.js is only where this starts. After that it watches the
 * clock: if frames are consistently late it renders fewer pixels, and gives
 * them back when there is room.
 *
 * Judged on the MEDIAN of a window, because one long frame while a texture
 * uploads says nothing about the next thousand.
 *
 * WHAT A LATE FRAME DOES NOT PROVE
 * A browser on battery saver draws thirty frames a second whatever it is asked
 * to draw, and a busy processor is late for reasons that have nothing to do with
 * pixels. Both look exactly like a slow graphics card, and turning the
 * resolution down for them costs the picture and buys nothing. So a reduction is
 * an experiment: if the bottom of the ladder is no faster than the top was, the
 * pixels were not the problem, they all go back, and that frame time is taken as
 * what this machine does until it changes.
 */
export const STEPS = [1, 0.85, 0.72, 0.6, 0.5]

/** Frames in a window, and the least number of seconds it has to cover. */
const WINDOW = 30
const WINDOW_MS = 700
/** Slower than this, ms, is worth doing something about (under ~43 a second). */
const LATE = 23
/** Fast enough to consider giving pixels back: any display at 48 or better. */
const EASY = 21.5
/** An experiment has to win at least this much to be worth its pixels. */
const GAIN = 0.88
const PATIENCE = 8
const MAX_PATIENCE = 500

export class FrameGovernor {
  /**
   * @param {{quality:object, atmosphere:{done:boolean}, resize:Function, renderScale?:number}} root
   */
  constructor(root) {
    this.root = root
    this.times = []
    this.sum = 0
    this.step = 0
    this.last = 0
    this.good = 0
    /** Quiet windows wanted before trying more pixels. Doubles when that fails. */
    this.patience = PATIENCE
    /** Median at full size when the experiment began, or 0 if none is running. */
    this.before = 0
    /** A frame time that fewer pixels have been shown not to improve, or 0. */
    this.capped = 0
    this.climbed = false
    // Shader compilation and the sky being drawn are not the steady state.
    this.settle = 90
    /** Very long frames in a row. */
    this.slow = 0
  }

  tick(now = performance.now()) {
    const dt = now - this.last
    this.last = now
    if (this.root.quality.fixedResolution) return
    if (dt <= 0) return
    // One very long gap is a hidden tab, or the first frame. Four in a row is a
    // machine that is really that slow, and the one that needs this most.
    if (dt > 250 && ++this.slow < 4) return
    if (dt <= 250) this.slow = 0
    else this.settle = Math.min(this.settle, 4)
    if (!this.root.atmosphere.done) return
    if (this.settle > 0) {
      this.settle--
      return
    }
    this.times.push(dt)
    this.sum += dt
    if (this.times.length < (this.slow ? 5 : WINDOW) || this.sum < WINDOW_MS) return
    const median = this.times.sort((a, b) => a - b)[this.times.length >> 1]
    this.times.length = 0
    this.sum = 0
    this._judge(median)
  }

  _judge(median) {
    const bottom = STEPS.length - 1

    // Taken as given, unless it has clearly got better (the charger went in) or
    // clearly got worse (now it may be the pixels after all).
    if (this.capped) {
      if (median > this.capped * 0.8 && median < this.capped * 1.3) return
      this.capped = 0
    }

    if (median > LATE) {
      this.good = 0
      if (this.climbed) {
        // The last pixels handed back were too many. Wait longer next time, or
        // the picture changes sharpness every ten seconds for ever.
        this.climbed = false
        this.patience = Math.min(this.patience * 2, MAX_PATIENCE)
        this._go(this.step + 1)
        return
      }
      if (this.step === bottom) {
        if (!this.before) return
        if (median > this.before * GAIN) {
          this.capped = median
          this._go(0)
        }
        // Otherwise it helped, and this is the best there is.
        this.before = 0
        return
      }
      // Straight to about where the arithmetic says, rather than one rung at a
      // time: cost goes as the square of the scale. A frame time locked to the
      // display hides any gain smaller than a whole refresh, so if the first
      // jump shows nothing the next goes to the bottom, where it must.
      const first = !this.before
      if (first) this.before = median
      const want = STEPS[this.step] * Math.sqrt(16 / median)
      let to = this.step + 1
      if (!first && median > this.before * GAIN) to = bottom
      else while (to < bottom && STEPS[to] > want) to++
      this._go(to)
      return
    }

    this.before = 0
    this.climbed = false
    if (median < EASY && this.step > 0) {
      // A display caps at 60, so "fast enough" looks the same with a little room
      // to spare or a lot.
      if (++this.good >= this.patience) {
        this.good = 0
        this._go(this.step - 1)
        this.climbed = true
      }
    } else this.good = 0
  }

  _go(step) {
    if (step === this.step) return
    this.step = Math.max(0, Math.min(STEPS.length - 1, step))
    this.root.renderScale = STEPS[this.step]
    this.root.resize()
    this.settle = 12
  }
}
