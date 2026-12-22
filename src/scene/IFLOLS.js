import * as THREE from 'three'

import { clamp } from '../util/units.js'
import { BLACK, DECK_DARK, GREY } from './ship/carrierHull.js'
import { MeshBuilder, paint, shade } from './ship/MeshBuilder.js'
import { Lamps } from './ship/shipMaterials.js'

/**
 * Improved Fresnel Lens Optical Landing System — "the ball".
 *
 * The whole recovery is flown off this object, so it gets two unusual
 * treatments:
 *
 *  1. IT IS MAGNIFIED WITH RANGE, as a whole. At three quarters of a mile the
 *     real lens is a pixel and a half tall on a monitor, and there is no such
 *     thing as a ball half way between two datums that are the same pixel. An
 *     eye resolves four times what a screen does, so beyond a few hundred
 *     metres the ball, the datums and the distance between them are all held to
 *     a least apparent size BY THE SAME FACTOR. What you read off it — how far
 *     the ball is from the datums, in units of the lens — is exact at every
 *     range, which would not be true if only the lamps grew.
 *
 *  2. The ball moves continuously rather than snapping between the twelve
 *     physical cells. For a trainer, a ball that visibly creeps is far more
 *     instructive than one that jumps a cell at a time.
 *
 * The bottom two cells are red, as they are on the ship.
 */

/** Centre of the lens above its base, metres. */
const CENTRE_Y = 1.9
/** Vertical travel of the ball for +/- full scale, metres. */
const RAIL = 1.25
/** The rail is never seen shorter than this, radians for a full-scale ball. */
const MIN_RAIL_RAD = 0.0036
const CELLS = 12

// Linear, and far brighter than sunlit paint: these are aimed at you.
const AMBER = [3.6, 0.72, 0.01]
const RED_CELL = [5, 0.12, 0.05]
const GREEN = [0.05, 2.2, 0.5]
const WAVEOFF = [10, 0.25, 0.12]
const CUT = [0.25, 6, 1.8]

export class IFLOLS {
  /** @param {THREE.Material} steel the ship's own paint */
  constructor(steel) {
    this.group = new THREE.Group()
    this.group.name = 'IFLOLS'

    this.ballNorm = 0
    this.ballVisible = true
    this.waveoff = false
    this.cut = false
    this._blink = 0
    this.railHalfHeight = RAIL

    this._buildHousing(steel)
    this._buildLights()
    this._world = new THREE.Vector3()
  }

  _buildHousing(steel) {
    const b = new MeshBuilder()
    const k = 1 / 0.3048 // authored in metres, to sit exactly round the lamps
    const box = (x, y, z, w, h, l, c, o) => b.box(x * k, y * k, z * k, w * k, h * k, l * k, c, o)
    const tube = (a, c, r, col, seg = 6) => b.tube(a.map((v) => v * k), c.map((v) => v * k), r * k, r * k, seg, col)
    const hood = paint(0x1c2023, 0.15)
    const stripe = paint(0xc89a18, 0.4)

    // Stabilised platform: a plinth on the deck, a turntable, a cross beam.
    b.house([[-3.1, -1.1], [3.1, -1.1], [3.1, 1], [-3.1, 1]].map((p) => p.map((v) => v * k)), 0, [[-3, -1], [3, -1], [3, 0.9], [-3, 0.9]].map((p) => p.map((v) => v * k)), 0.16 * k, GREY, { top: DECK_DARK })
    for (let i = 0; i < 12; i++) if (i % 2) box(-3.02 + i * 0.55, 0.09, 1.01, 0.5, 0.13, 0.03, stripe)
    tube([0, 0.16, 0], [0, 0.42, 0], 0.62, GREY, 14)
    for (const s of [-1, 1]) {
      box(s * 0.95, 0.72, -0.1, 0.2, 1.0, 0.5, GREY)
      tube([s * 0.95, 0.2, -0.75], [s * 0.75, 2.3, -0.5], 0.05, GREY)
      tube([s * 2.6, 0.16, -0.5], [s * 2.6, 1.75, -0.15], 0.05, GREY)
      tube([s * 1.0, 0.45, -0.5], [s * 2.6, 1.72, -0.15], 0.04, GREY)
    }

    // The lens stack: twelve cells behind their dividers, in a deep hood.
    const H = 1.52
    box(0, CENTRE_Y, -0.35, 1.0, H * 2 + 0.2, 0.7, hood)
    for (const s of [-1, 1]) box(s * 0.53, CENTRE_Y, 0.22, 0.05, H * 2 + 0.2, 0.55, hood)
    box(0, CENTRE_Y + H + 0.1, 0.24, 1.12, 0.05, 0.62, hood)
    box(0, CENTRE_Y - H - 0.1, 0.18, 1.12, 0.05, 0.45, hood)
    for (let i = 0; i < CELLS; i++) {
      const y = CENTRE_Y - H + ((i + 0.5) * 2 * H) / CELLS
      const c = i < 2 ? paint(0x3a0f0b, 0) : paint(0x3b2a10, 0)
      box(0, y, 0.03, 0.96, (2 * H) / CELLS - 0.03, 0.05, c)
      if (i) box(0, y - H / CELLS, 0.08, 0.98, 0.025, 0.12, BLACK)
    }
    box(0, CENTRE_Y + H + 0.32, -0.3, 0.7, 0.35, 0.5, GREY)

    // Datum arms, and the wave-off columns between them and the lens.
    for (const s of [-1, 1]) {
      box(s * 2.3, CENTRE_Y, -0.1, 2.3, 0.3, 0.26, hood)
      box(s * 2.3, CENTRE_Y + 0.17, 0.12, 2.3, 0.03, 0.3, hood)
      for (let i = 0; i < 6; i++) tube([s * (1.42 + i * 0.36), CENTRE_Y, 0.02], [s * (1.42 + i * 0.36), CENTRE_Y, 0.09], 0.125, shade(GREY, 0.5), 9)
      box(s * 0.86, CENTRE_Y + 0.15, -0.1, 0.3, 2.1, 0.24, hood)
      for (let i = 0; i < 5; i++) tube([s * 0.86, CENTRE_Y - 0.65 + i * 0.4, 0.0], [s * 0.86, CENTRE_Y - 0.65 + i * 0.4, 0.09], 0.12, shade(GREY, 0.4), 9)
      box(s * 1.35, CENTRE_Y + 0.62, -0.1, 0.62, 0.26, 0.24, hood)
      // Cabling down the back.
      tube([s * 0.4, 0.3, -0.72], [s * 0.4, CENTRE_Y + 1.2, -0.72], 0.045, BLACK, 5)
    }
    // Power and control lockers behind.
    box(-1.9, 0.62, -0.62, 1.1, 0.92, 0.6, GREY)
    box(1.95, 0.5, -0.62, 0.9, 0.68, 0.6, shade(GREY, 0.85))

    this.housing = b.mesh(steel, 'Lens housing')
    this.housing.castShadow = true
    this.housing.receiveShadow = true
    this.group.add(this.housing)
  }

  _buildLights() {
    // Scaled about the centre of the lens, and pulled toward the eye by a few
    // metres so that the magnified lower half is not cut off by the deck it is
    // standing on. It is still behind the canopy bow, and still behind a hull.
    this.lights = new THREE.Group()
    this.lights.position.y = CENTRE_Y
    this.group.add(this.lights)

    const L = (this.lamps = new Lamps(24, 6))
    const pull = 6
    this.datums = []
    for (const s of [-1, 1])
      for (let i = 0; i < 6; i++) this.datums.push(L.add(s * (1.42 + i * 0.36), 0, 0.12, GREEN, { r: 0.125, min: 0.0005, dim: 0.35, pull }))
    this.waveoffLights = []
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) this.waveoffLights.push(L.add(s * 0.86, -0.45 + i * 0.4, 0.12, WAVEOFF, { r: 0.17, min: 0.0009, dim: 0, pull }))
    this.cutLights = [-1, 1].map((s) => L.add(s * 1.35, 0.62, 0.12, CUT, { r: 0.17, min: 0.0009, dim: 0, pull }))
    this.ball = L.add(0, 0, 0.16, AMBER, { r: 0.27, min: 0.0011, dim: 0, pull })

    // A lamp switched off is a lamp with no radius.
    this._on = (i, on, r) => L.shape.setX(i, on ? r : 0)
    for (const i of [...this.waveoffLights, ...this.cutLights]) this._on(i, false, 0)
    this.lights.add(L.mesh)
  }

  /**
   * @param {number} ballNorm -1 low, 0 centred, +1 high. Beyond +/-1.25 the
   *        ball is off the lens and stops being drawn, exactly as it would be.
   * @param {boolean} inRange the lens is only meaningful once you are in the
   *        groove; outside that it is switched off rather than lying to you.
   */
  setBall(ballNorm, inRange = true) {
    this.ballNorm = ballNorm
    this.ballVisible = inRange && Math.abs(ballNorm) < 1.25
  }

  setWaveoff(on) {
    this.waveoff = on
  }

  setCut(on) {
    this.cut = on
  }

  /**
   * @param {THREE.Vector3} cameraPosition
   * @param {number} dt
   */
  update(cameraPosition, dt) {
    this._blink += dt
    const L = this.lamps

    this.lights.getWorldPosition(this._world)
    const dist = this._world.distanceTo(cameraPosition)
    this.lights.scale.setScalar(Math.max(1, (dist * MIN_RAIL_RAD) / RAIL))

    L.pos.setY(this.ball, clamp(this.ballNorm, -1.15, 1.15) * RAIL)
    const c = this.ballNorm < -0.78 ? RED_CELL : AMBER
    // A pegged ball flashes, which is the lens telling you it has run out of
    // information before the LSO does.
    const dim = this.ballVisible && Math.abs(this.ballNorm) > 0.95 && this._blink % 0.5 >= 0.25 ? 0.2 : 1
    L.color.setXYZ(this.ball, c[0] * dim, c[1] * dim, c[2] * dim)
    this._on(this.ball, this.ballVisible && !this.waveoff, 0.27)

    const flash = this._blink % 0.4 < 0.2
    for (const i of this.waveoffLights) this._on(i, this.waveoff && flash, 0.17)
    for (const i of this.cutLights) this._on(i, this.cut && flash, 0.17)

    L.pos.needsUpdate = true
    L.color.needsUpdate = true
    L.shape.needsUpdate = true
  }

  dispose() {
    this.lamps.dispose()
    this.housing.geometry.dispose()
  }
}
