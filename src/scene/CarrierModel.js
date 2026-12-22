import * as THREE from 'three'

import { CARRIER } from '../config/constants.js'
import { DEG, FT_TO_M } from '../util/units.js'
import { createDeckTextures, deckMaterial, deckToShip } from './deckTexture.js'
import { IFLOLS } from './IFLOLS.js'
import { ArrestingGear } from './ship/ArrestingGear.js'
import { MeshBuilder } from './ship/MeshBuilder.js'
import { deckPose } from './ship/deckPose.js'
import { WATER, buildDeckEdge, buildHull } from './ship/carrierHull.js'
import { SPS48_AT, SPS49_AT, buildIsland, buildSps48, buildSps49 } from './ship/carrierIsland.js'
import { buildCrew, buildDeckPlate, buildFittings } from './ship/deckFittings.js'
import { Lamps, acquireTextures, glassMaterial, releaseTextures, steelMaterial } from './ship/shipMaterials.js'
import { netMaterial, sign, signMaterial } from './ship/shipSigns.js'

/**
 * Procedural Nimitz-class carrier.
 *
 * Everything that matters for flying the ball — the landing area, the wires,
 * the lens, the drop lights — is positioned from the same constants the
 * recovery maths uses, so the picture out of the canopy and the numbers in the
 * grader can never disagree. The rest of the ship is hung on
 * world/carrierLayout.js and world/deckOutline.js.
 *
 * The parts are built in src/scene/ship/ and welded into one mesh per finish,
 * because sixty thousand separate fittings would be sixty thousand draw calls:
 *
 *   deck      the plate, with its paint worked out per pixel
 *   steel     hull, island, everything big and grey
 *   fine      railings, stanchions, aerials: gone beyond a mile, where they
 *             would be nothing but shimmer
 *   crew      the people
 *   glass, signs, nets, bays (rooms the sun cannot reach), lamps
 *
 * Local frame of this group:
 *   +X starboard, +Y up, +Z aft   (so the ship's bow points along -Z)
 * The group is rotated by -heading about Y to place it in the world.
 */

const F = FT_TO_M

/** Beyond this the railings are thinner than a tenth of a pixel. */
const FINE_RANGE_M = 1500
const CREW_RANGE_M = 1400

export class CarrierModel {
  /** @param {object} [quality] the settings for this device, from util/device.js */
  constructor(quality = {}) {
    this.group = new THREE.Group()
    this.group.name = 'Carrier'

    /**
     * Anything that lives on the SEA rather than on the ship goes here: a
     * sibling of the hull group, not a child, because water does not pitch with
     * the ship. The wake itself is drawn by the ocean — see Wake.js — so today
     * this is only an empty frame at the waterline.
     */
    this.waterGroup = new THREE.Group()
    this.waterGroup.name = 'Carrier water'

    this._t0 = performance.now()
    this._buildShip(quality)

    this.iflols = new IFLOLS(this.materials.steel)
    this.iflols.group.position.copy(
      this.deckToLocal(CARRIER.LENS_DECK_X_FT, CARRIER.LENS_DECK_Y_FT, 0),
    )
    // Face the lens back down the angled deck at the approaching aircraft.
    this.iflols.group.rotation.y = CARRIER.ANGLE_DEG * DEG
    this.group.add(this.iflols.group)
    this.buildMs = performance.now() - this._t0
  }

  /** Deck frame (feet) -> this group's local space (metres). */
  deckToLocal(x, y, z = 0, out = new THREE.Vector3()) {
    const p = deckToShip(x, y)
    return out.set(p.stbd * F, z * F, -p.fwd * F)
  }

  /** Ship frame (feet) -> this group's local space (metres). */
  shipToLocal(fwd, stbd, up = 0, out = new THREE.Vector3()) {
    return out.set(stbd * F, up * F, -fwd * F)
  }

  /* ------------------------------------------------------------------ */

  _buildShip(quality) {
    const low = quality.shadows === false
    const high = (quality.shadowCascades ?? 3) >= 3 && !low
    this.textures = acquireTextures()
    this.deckTextures = createDeckTextures({
      pxPerFt: low ? 3 : high ? 6 : 3.65,
      anisotropy: low ? 4 : 16,
    })

    const M = (this.materials = {
      deck: deckMaterial(this.textures, this.deckTextures),
      steel: steelMaterial(this.textures, { waterY: WATER * F, boot: 1.5 }),
      fine: steelMaterial(this.textures, { side: THREE.DoubleSide, detail: false }),
      glass: glassMaterial(),
      bays: new THREE.MeshBasicMaterial({ vertexColors: true }),
      signs: signMaterial(),
      net: netMaterial(),
    })

    const b = {
      deck: new MeshBuilder(),
      steel: new MeshBuilder(),
      fine: new MeshBuilder(),
      crew: new MeshBuilder(),
      glass: new MeshBuilder(),
      bays: new MeshBuilder(),
      signs: new MeshBuilder(),
      net: new MeshBuilder(),
    }
    const wires = CARRIER.WIRES_FT.map(() => new MeshBuilder())
    this.lamps = new Lamps(160)
    const lampAt = ([x, y, z], color, opts) => this.lamps.add(x * F, y * F, z * F, color, opts)

    buildDeckPlate(b.deck, b.steel)
    buildHull(b.steel, b.bays, lampAt)
    buildDeckEdge(b.steel, b.fine, b.net, lampAt)
    buildIsland(b.steel, b.fine, b.glass, lampAt)
    buildFittings(b.steel, b.fine, wires, lampAt)
    this.crewCount = buildCrew(b.crew)
    this._signs(b.signs)
    this._deckLights(lampAt)

    this.triangles = [...Object.values(b), ...wires].reduce((n, x) => n + x.triangles, 0)

    const add = (builder, mat, name, cast, receive = true) => {
      const m = builder.mesh(mat, name)
      m.castShadow = cast
      m.receiveShadow = receive
      this.group.add(m)
      return m
    }
    this.deck = add(b.deck, M.deck, 'FlightDeck', false)
    this.hull = add(b.steel, M.steel, 'Steel', true)
    this.gear = new ArrestingGear(wires.map((w, i) => add(w, M.fine, `Pendant ${i + 1}`, false)), M.fine)
    this.group.add(this.gear.group)
    this.glass = add(b.glass, M.glass, 'Glass', false, false)
    this.bays = add(b.bays, M.bays, 'Hangar bays', false, false)
    this.signs = add(b.signs, M.signs, 'Signs', false)
    this.net = add(b.net, M.net, 'Nets', false, false)
    this.fine = add(b.fine, M.fine, 'Railings', high)
    this.crew = add(b.crew, M.fine, 'Deck crew', !low)
    this.lamps.mesh.name = 'Lamps'
    this.group.add(this.lamps.mesh)

    // The two air-search sets, turning. Each is its own mesh for that reason.
    this.radars = []
    for (const [build, at, rpm, mat] of [
      [buildSps48, SPS48_AT, 15, M.steel],
      [buildSps49, SPS49_AT, 6, M.fine],
    ]) {
      const rb = new MeshBuilder()
      build(rb)
      this.triangles += rb.triangles
      const m = rb.mesh(mat, 'Radar')
      m.position.set(at[0] * F, at[1] * F, at[2] * F)
      m.castShadow = high
      m.userData.rate = (rpm * Math.PI * 2) / 60
      this.group.add(m)
      this.radars.push(m)
    }

    // Detail that is only there when it can be seen. onBeforeRender on a mesh
    // that is always drawn is the one place that knows the camera for free.
    this._range = new THREE.Vector3()
    this.deck.onBeforeRender = (_r, _s, camera) => {
      const d = this._range.setFromMatrixPosition(this.group.matrixWorld).distanceTo(camera.position)
      const zoom = camera.isPerspectiveCamera ? 58 / camera.fov : 1
      this.fine.visible = this.net.visible = d < FINE_RANGE_M * zoom
      this.crew.visible = d < CREW_RANGE_M * zoom
    }
  }

  _signs(b) {
    // Both faces of the island, sixteen feet high.
    sign(b, '73', [52.85, 26.8, 100], [52.85, 26.8, 128], [52.85, 47.3, 128], [52.85, 47.3, 100])
    sign(b, '73', [82.15, 26.8, 134], [82.15, 26.8, 106], [82.15, 47.3, 106], [82.15, 47.3, 134])
    sign(b, 'e', [52.85, 32, 136], [52.85, 32, 144], [52.85, 42, 144], [52.85, 42, 136])
    sign(b, 'ribbon', [52.85, 33, 148], [52.85, 33, 160], [52.85, 38, 160], [52.85, 38, 148])
    sign(b, 'warn', [51.8, 10.6, 102], [51.8, 10.6, 172], [51.8, 14.4, 172], [51.8, 14.4, 102])
    sign(b, 'safety', [51.8, 19.6, 176], [51.8, 19.6, 208], [51.8, 21.8, 208], [51.8, 21.8, 176])
    // Stern.
    sign(b, 'name', [-34, -47.2, 536.2], [34, -47.2, 536.2], [34, -41.4, 536.2], [-34, -41.4, 536.2])
    sign(b, 'port', [-18, -51.4, 536.2], [18, -51.4, 536.2], [18, -48.2, 536.2], [-18, -48.2, 536.2])
    sign(b, 'draft', [-37.5, WATER, 536.25], [-35, WATER, 536.25], [-35, WATER + 20, 536.25], [-37.5, WATER + 20, 536.25])
  }

  /**
   * Deck-edge lights and the drop lights.
   *
   * By day the first are barely lit; they are there because the landing area is
   * edged with them and a pilot sees the row before he sees the paint. The drop
   * lights are the vertical strip on the stern that gives you a lineup
   * reference in the last few seconds — the only thing you can see once the
   * deck edge disappears under the nose.
   */
  _deckLights(lampAt) {
    const at = (x, y, z) => {
      const p = deckToShip(x, y)
      return [p.stbd, z, -p.fwd]
    }
    for (let x = 0; x <= CARRIER.LANDING_AREA_LENGTH_FT; x += 40) {
      lampAt(at(x, -46, 0.35), [1.5, 1.4, 1.15], { r: 0.075, min: 0.00045, dim: 1.5 })
      lampAt(at(x, 46, 0.35), [1.7, 0.2, 0.1], { r: 0.075, min: 0.00045, dim: 1.5 })
    }
    for (let i = 0; i < 6; i++) {
      lampAt(at(-4, 0, -6 - i * 7), [5, 2.6, 0.5], { r: 0.17, min: 0.0009, dim: 0.9 })
    }
  }

  /* ------------------------------------------------------------------ */

  /**
   * Push the carrier's world state onto the scene graph.
   * @param {import('../world/Carrier.js').Carrier} carrier
   */
  sync(carrier) {
    // The water the ship is sitting in: position and heading only, at the
    // waterline, with none of the deck's pitch, roll or heave.
    this.waterGroup.position.set(carrier.position.x, 0.0, carrier.position.z)
    this.waterGroup.rotation.set(0, -carrier.headingDeg * DEG, 0)

    deckPose(carrier, this.group.position, this.group.quaternion)

    // The ship's own clock turns the radars, so a held pattern holds them too.
    const t = carrier._t ?? 0
    for (const r of this.radars) r.rotation.y = -t * r.userData.rate
  }

  dispose() {
    this.iflols.dispose()
    this.group.remove(this.iflols.group)
    this.lamps.dispose()
    this.group.traverse((o) => o.geometry?.dispose())
    this.materials.signs.map.dispose()
    this.materials.net.alphaMap.dispose()
    Object.values(this.materials).forEach((m) => m.dispose())
    this.deckTextures.paint.dispose()
    this.deckTextures.wear.dispose()
    releaseTextures()
  }
}
