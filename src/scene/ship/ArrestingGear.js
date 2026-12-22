import * as THREE from 'three'

import { CARRIER } from '../../config/constants.js'
import { FT_TO_M } from '../../util/units.js'
import { deckToShip } from '../deckTexture.js'

/**
 * The one wire that is doing something.
 *
 * Four pendants lie across the landing area and one of them stops the
 * aeroplane. It runs out from a sheave at either deck edge as a long V with the
 * hook at the point of it, and when the hook lets go the engine below decks
 * hauls it back to straight. Only one can be caught, so there is one pair of
 * runs and whichever pendant they stand in for is hidden.
 */

const HALF_SPAN_FT = 49
/** Seconds for the engine to take the slack back, once the hook is off it. */
const RETRACT_S = 2.2
const UP = new THREE.Vector3(0, 1, 0)
const _d = new THREE.Vector3()

export class ArrestingGear {
  /** @param {THREE.Mesh[]} pendants the four at rest, in order from the ramp */
  constructor(pendants, material) {
    this.pendants = pendants
    this.group = new THREE.Group()
    this.group.name = 'Caught wire'
    this.group.visible = false

    const geo = new THREE.CylinderGeometry(0.13 * FT_TO_M, 0.13 * FT_TO_M, 1, 6)
    // The steel's shader wants a colour with weathering for a fourth channel.
    const n = geo.attributes.position.count
    const col = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) col.set([0.15, 0.144, 0.126, 0.1], i * 4)
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4))
    this.geometry = geo
    this.runs = [0, 1].map(() => {
      const m = new THREE.Mesh(geo, material)
      m.castShadow = true
      m.receiveShadow = true
      m.frustumCulled = false
      this.group.add(m)
      return m
    })

    this._ends = [new THREE.Vector3(), new THREE.Vector3()]
    this._rest = new THREE.Vector3()
    this._ahead = this._local(1, 0, 0).sub(this._local(0, 0, 0)).normalize()
    this._apex = new THREE.Vector3()
    this._from = new THREE.Vector3()
    this.caught = 0
    this._slack = 0
  }

  _local(x, y, z, out = new THREE.Vector3()) {
    const p = deckToShip(x, y)
    return out.set(p.stbd * FT_TO_M, z * FT_TO_M, -p.fwd * FT_TO_M)
  }

  /**
   * @param {number} wire which one is on the hook, 1 to 4, or 0 for none
   * @param {THREE.Vector3|null} hook the hook point, in the ship's local space
   * @param {number} dt seconds of the world's time
   */
  update(wire, hook, dt) {
    const x = CARRIER.WIRES_FT[wire - 1]
    if (x !== undefined && hook) {
      this._local(x, 0, 0.4, this._rest)
      // Not until the hook has got as far as the wire.
      if (_d.copy(hook).sub(this._rest).dot(this._ahead) > 0) {
        if (this.caught !== wire) {
          this._show(wire)
          this._local(x, -HALF_SPAN_FT, 0.4, this._ends[0])
          this._local(x, HALF_SPAN_FT, 0.4, this._ends[1])
        }
        this._apex.copy(hook)
        this._apex.y = Math.max(hook.y, 0.13 * FT_TO_M)
        this._from.copy(this._apex)
        this._slack = 1
        this._stretch()
        return
      }
    }
    if (!this.caught) return
    this._slack -= dt / RETRACT_S
    // Nothing to retract if the hook is nowhere near: the pass was restarted.
    if (this._slack <= 0 || !wire) return this._show(0)
    const k = this._slack * this._slack * (3 - 2 * this._slack)
    const rest = this._local(CARRIER.WIRES_FT[this.caught - 1], 0, 0.4, this._rest)
    this._apex.copy(rest).lerp(this._from, k)
    // Off the hook it drops, and is dragged back along the deck.
    this._apex.y = Math.min(this._apex.y, 0.4 * FT_TO_M)
    this._stretch()
  }

  _show(wire) {
    this.caught = wire
    this.group.visible = wire > 0
    this.pendants.forEach((m, i) => {
      m.visible = i !== wire - 1
    })
  }

  _stretch() {
    this.runs.forEach((m, i) => {
      const end = this._ends[i]
      _d.copy(this._apex).sub(end)
      const len = _d.length()
      m.position.copy(end).addScaledVector(_d, 0.5)
      m.scale.set(1, len, 1)
      m.quaternion.setFromUnitVectors(UP, _d.divideScalar(len))
    })
  }

  dispose() {
    this.geometry.dispose()
  }
}
