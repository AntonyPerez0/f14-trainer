import * as THREE from 'three'

import { ESCORTS } from '../world/taskGroup.js'
import { DEG, FT_TO_M } from '../util/units.js'
import { MeshBuilder } from './ship/MeshBuilder.js'
import { acquireTextures, releaseTextures, steelMaterial } from './ship/shipMaterials.js'
import { signMaterial } from './ship/shipSigns.js'
import { buildCruiser, buildDestroyer } from './ship/warships.js'

/**
 * The screen: the destroyer and cruiser keeping station on the carrier.
 *
 * They exist for scale. An empty ocean gives the eye nothing to measure
 * against — the sea has no features, the horizon has no landmarks, and a ship
 * a mile away looks the same as a ship five miles away. Two more hulls on the
 * water, each with a wake pointing the same way as the carrier's, and the
 * whole picture acquires depth and a direction.
 *
 * A destroyer and a cruiser, and recognisably those two — see ship/warships.js.
 * Each is one welded mesh in the same paint as the carrier, plus its railings,
 * which are only drawn when somebody is close enough to see through them.
 */

const FINE_RANGE_M = 1600

export class EscortModel {
  constructor() {
    this.group = new THREE.Group()
    this.group.name = 'Escorts'

    this.textures = acquireTextures()
    this.materials = {
      steel: steelMaterial(this.textures, { waterY: 0, boot: 0.7 }),
      fine: steelMaterial(this.textures, { side: THREE.DoubleSide, detail: false }),
      signs: signMaterial(),
    }

    for (const escort of ESCORTS) {
      this.group.add(this._buildShip(escort))
    }
  }

  _buildShip(escort) {
    const ship = new THREE.Group()
    ship.name = escort.name
    ship.position.set(escort.y * FT_TO_M, 0, -escort.x * FT_TO_M)

    const L = escort.lengthFt * FT_TO_M

    const steel = new MeshBuilder()
    const fine = new MeshBuilder()
    const signs = new MeshBuilder()
    const build = escort.kind === 'cruiser' ? buildCruiser : buildDestroyer
    build(steel, fine, signs, escort.lengthFt, escort.beamFt)
    const hull = steel.mesh(this.materials.steel, `${escort.name} hull`)
    const rails = fine.mesh(this.materials.fine, `${escort.name} railings`)
    ship.add(hull, rails, signs.mesh(this.materials.signs, `${escort.name} number`))
    const at = new THREE.Vector3()
    hull.onBeforeRender = (_r, _s, camera) => {
      const zoom = camera.isPerspectiveCamera ? 58 / camera.fov : 1
      rails.visible = at.setFromMatrixPosition(hull.matrixWorld).distanceTo(camera.position) < FINE_RANGE_M * zoom
    }

    // Her wake is part of the sea, not of the ship: see Wake.js.

    // Escorts steer the same course as the carrier — that is what keeping
    // station means — so they need no heading of their own. A degree or two of
    // difference reads as a ship that is about to leave the formation.
    ship.rotation.y = 0
    return ship
  }

  /**
   * Escorts hold station, so they move exactly with the carrier and share its
   * heading. Their positions are already expressed in the ship's frame; this
   * just puts that frame where the carrier is.
   */
  sync(carrier) {
    this.group.position.copy(carrier.position)
    this.group.position.y = 0
    this.group.rotation.set(0, -carrier.headingDeg * DEG, 0)
  }

  dispose() {
    this.materials.signs.map.dispose()
    Object.values(this.materials).forEach((m) => m.dispose())
    releaseTextures()
    this.group.traverse((o) => o.geometry?.dispose?.())
  }
}
