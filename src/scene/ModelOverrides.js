import * as THREE from 'three'

import { classifyParts } from './hullDetect.js'
import { collectVariants, parseVariantName, switchableParts } from './stateVariants.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import { AIRFRAME_MODEL, COCKPIT } from '../config/constants.js'
import { autoFitAircraft, sampleInFrame } from './autoFit.js'
import { findCockpits, seatEyeY } from './cockpitProbe.js'
import { STANCE, rigAirframe } from './AirframeRig.js'
import { AirframeSkin, glassMaterial } from './AirframeMaterial.js'
import { DECK_SPOTS, PARKED_RADIUS_FT, clearanceFt, isUsableSpot } from '../world/deckSpots.js'
import { DEG, FT_TO_M } from '../util/units.js'
import { MeshBuilder } from './ship/MeshBuilder.js'
import { buildFarJet } from './ship/farJet.js'
import { thinGeometry } from './ship/thinGeometry.js'

/** Beyond this a parked aeroplane is a few pixels, and is drawn as a paper dart. */
const PARKED_FAR_M = 2600

/**
 * Optional glTF model overrides.
 *
 * Procedural geometry has a ceiling, and for a cockpit that ceiling is well
 * below what a real scanned F-14 pit looks like. Boxes and toruses can express
 * layout and proportion; they cannot express rivets, worn paint, stitched
 * leather, chipped placards or the hundred small specular breaks that make the
 * eye accept a surface as manufactured. No amount of rearranging primitives
 * closes that gap.
 *
 * So there is a slot. Drop a .glb into public/models/, name it in
 * constants.js, and it replaces the procedural version. Nothing else in the
 * simulator cares: the physics, the grading and the camera all key off the
 * design eye, which stays where it is.
 *
 * Loading is deliberately non-fatal. A missing or broken model logs a warning
 * and leaves the procedural cockpit in place, because a trainer that refuses
 * to start because an optional asset is absent is worse than one that looks
 * plainer than you hoped.
 */
export class ModelOverrides {
  /**
   * @param {object} [ctx]  what the better skin needs. Without a renderer the
   *        model is drawn exactly as its author left it.
   * @param {THREE.WebGLRenderer} [ctx.renderer]
   * @param {object} [ctx.quality]
   * @param {import('./Atmosphere.js').Atmosphere} [ctx.atmosphere]
   */
  constructor({ renderer = null, quality = {}, atmosphere = null } = {}) {
    this.renderer = renderer
    this.quality = quality
    this.atmosphere = atmosphere
    this.rig = null
    this.skin = null
    this.loader = new GLTFLoader()
    this.cockpit = null
    this.airframe = null
    this.notes = []
  }

  /**
   * @param {THREE.Object3D} parent  the aircraft group, so the cockpit
   *        inherits the aircraft's position and attitude for free
   * @returns {Promise<{cockpitLoaded: boolean, notes: string[]}>}
   */
  async load(parent) {
    const [cockpitLoaded, airframeLoaded] = await Promise.all([
      this._loadOne(parent, COCKPIT, 'cockpit', { interior: true }),
      this._loadOne(parent, AIRFRAME_MODEL, 'airframe', { interior: false }),
    ])
    return { cockpitLoaded, airframeLoaded, notes: this.notes }
  }

  /**
   * @param {THREE.Object3D} parent
   * @param {object} cfg   one of COCKPIT / AIRFRAME_MODEL
   * @param {'cockpit'|'airframe'} slot
   */
  async _loadOne(parent, cfg, slot, { interior }) {
    if (!cfg?.gltfUrl) {
      this.notes.push(`no glTF ${slot} configured — using the procedural one`)
      return false
    }

    try {
      const gltf = await this.loader.loadAsync(cfg.gltfUrl)
      const model = gltf.scene

      if (slot === 'airframe' && cfg.autoFit) {
        const fit = autoFitAircraft(model, {
          trueLengthM: cfg.trueLengthM ?? 19.1,
          verticalCentreY: cfg.verticalCentreY ?? 0.25,
          // Place the model so the FIXED design eye lands in the cockpit.
          eyeZ: cfg.eyeZ ?? -7.05,
          eyeFractionFromNose: cfg.eyeFractionFromNose ?? 0.28,
          noseZ: cfg.noseZ,
        })
        this.fit = fit
        if (fit.ok) {
          const [nx, ny, nz] = cfg.nudge ?? [0, 0, 0]
          model.position.x += nx
          model.position.y += ny
          model.position.z += nz
          this.notes.push(
            `airframe auto-fitted: fuselage on the ${fit.lengthAxis.toUpperCase()} axis, ` +
              `yawed ${fit.yawDeg} deg to face -Z, scaled x${fit.scale.toFixed(4)}; ` +
              `span comes out ${fit.spanAfter.toFixed(1)} m ` +
              `(a real Tomcat is 19.6 m wings-forward, 11.7 m swept); ` +
              `design eye lands ${((fit.eyeFraction ?? 0) * 100).toFixed(0)}% back from the nose`,
          )
        } else {
          this.notes.push(`airframe auto-fit failed (${fit.reason}) — using the explicit transform`)
        }
      } else {
        model.scale.setScalar(cfg.gltfScale ?? 1)
        model.position.set(...(cfg.gltfOffset ?? [0, 0, 0]))
        const [ry, rx, rz] = cfg.gltfRotationDeg ?? [0, 0, 0]
        model.rotation.set(
          (rx * Math.PI) / 180,
          (ry * Math.PI) / 180,
          (rz * Math.PI) / 180,
        )
      }

      // Which meshes are the hull, and which are fittings inside it. Measured
      // once, before the traverse, because the answer depends on the parts
      // relative to each other. See hullDetect.js.
      const meshes = []
      model.traverse((o) => {
        if (o.isMesh) meshes.push(o)
      })
      const boxes = meshes.map((o) => {
        o.geometry.computeBoundingBox()
        const b = o.geometry.boundingBox
        return { name: o.name, size: { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z } }
      })
      const hull = new Set(
        classifyParts(boxes)
          .map((p, i) => (p.isHull ? meshes[i] : null))
          .filter(Boolean),
      )

      model.traverse((o) => {
        if (!o.isMesh) return
        // Interior geometry must not self-shadow: at cockpit scale the shadow
        // map has nowhere near the resolution and the result is acne over the
        // whole panel.
        o.castShadow = !interior

        // The airframe casts onto the deck and the sea but does not RECEIVE.
        // This is for a model nobody has rigged; _bringToLife() turns it back on
        // for the one that is, whose cockpit is not the one you sit in.
        //
        // That is not laziness about self-shadowing, it is the cockpit. The
        // camera sits inside this mesh, and the sun's shadow map covers a
        // 680 m frustum in 2048 texels — a third of a metre each. Cockpit
        // detail is centimetres, so every interior surface lands inside one
        // shadow texel and the whole pit turns into a field of acne. Losing
        // wing-on-fuselage self-shadowing outside is a far smaller price.
        o.receiveShadow = false
        if (interior) o.frustumCulled = false

        // Exterior skins get single-sided rendering. Downloaded models are very
        // often authored doubleSided because it hides holes in the mesh; the
        // price is that any camera INSIDE the hull — which is precisely where
        // the pilot sits — sees the inner face of the fuselage instead of the
        // world, and the screen goes black. Culling backfaces makes the hull
        // transparent from within, which is the behaviour every flight sim
        // relies on.
        // ONLY THE HULL. Forcing every material on the airframe to FrontSide
        // was too broad: this model's cockpit is a separate 5,098 triangle mesh
        // authored double-sided because it is a single layer of surfaces rather
        // than a solid, and single-siding it deleted every triangle facing away
        // from the pilot. Sitting still you never see it, because the surfaces
        // you are looking at are the ones facing you. Turn your head and pieces
        // of your own aeroplane wink out.
        //
        // Fittings inside the hull are left exactly as the author built them —
        // there is nothing you need to see through in a cockpit tub.
        if (!interior && hull.has(o)) {
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (m) m.side = THREE.FrontSide
          }
        }
        // Anything that is not hull is close to the camera and small, so it is
        // never worth culling and popping is very visible.
        if (!hull.has(o)) o.frustumCulled = false
      })

      // Read the model's own on/off variants before it goes into the scene, so
      // the very first frame draws the right one.
      if (slot === 'airframe') {
        this._findStateVariants(model)
        this._bringToLife(model)
      }

      parent.add(model)
      this[slot] = model
      this.notes.push(`glTF ${slot} loaded from ${cfg.gltfUrl}`)
      this._reportFit(model, slot, cfg)
      if (slot === 'airframe') this._reportCockpits(model, parent, cfg)
      return true
    } catch (err) {
      const message = `glTF ${slot} "${cfg.gltfUrl}" failed to load (${
        err?.message ?? err
      }) — keeping the procedural one`
      console.warn(`[models] ${message}`)
      this.notes.push(message)
      return false
    }
  }

  /**
   * Measure the loaded model and say, in plain numbers, how to line it up.
   *
   * A downloaded model arrives in whatever units and orientation its author
   * used — centimetres, Z-up, nose facing +X, origin at a wingtip. Aligning it
   * by editing a number, reloading and squinting is miserable. This does the
   * arithmetic once and prints the scale and offset to paste back into
   * constants.js, plus a warning if the model is facing the wrong way, which
   * is the failure that makes the aircraft fly sideways rather than merely
   * look wrong.
   */
  /**
   * Find the parts of the model that exist in more than one state.
   *
   * The author of this model did the work already, and it is worth reading the
   * node names rather than assuming they did not: the gear is modelled TWICE,
   * as `f14a-gearOn` — the legs, the wheels and the open doors, ten thousand
   * triangles of it — and `f14a-gearOff`, a hundred and eighty-seven triangles
   * of closed bay doors. Both were being drawn, so the Tomcat ran up the
   * starboard side at 350 knots with its wheels hanging out.
   *
   * The convention is `<part>On` / `<part>Off`, so this reads it generically
   * rather than hard-coding one aeroplane's node names. A model that does not
   * use the convention yields nothing and nothing changes.
   */
  _findStateVariants(model) {
    const nodes = []
    model.traverse((o) => nodes.push(o))
    this.variants = collectVariants(nodes)
    const found = switchableParts(this.variants)
    if (found.length) {
      this.notes.push(`glTF carries on/off variants for: ${found.join(', ')}`)
      console.info(`[models] on/off variants found: ${found.join(', ')}`)
    }
  }

  /**
   * Hinges, paint and glass, for the one model this knows how to take apart.
   *
   * Any other file comes back from rigAirframe as null and is flown as it was
   * delivered: static, but whole.
   */
  _bringToLife(model) {
    if (!this.renderer) return
    const t0 = performance.now()
    const low = this.quality.post === false
    this.rig = rigAirframe(model, { aoRays: low ? 16 : 30 })
    if (!this.rig) {
      this.notes.push('airframe is not the one the rig was measured from — flying it as a static model')
      return
    }
    const t1 = performance.now()
    this.skin = new AirframeSkin(this.renderer, this.quality, this.atmosphere)
    this.skin.apply(this.rig.material)
    this.rig.mesh.castShadow = true
    this.rig.mesh.receiveShadow = true

    let glass = null
    model.traverse((o) => {
      if (!o.isMesh || o.material?.name !== 'Glass') return
      const old = o.material
      glass ??= glassMaterial(old)
      o.material = glass
      o.castShadow = false
      o.receiveShadow = false
      o.renderOrder = 5
      if (old !== glass) old.dispose()
    })

    // Parked jets are clones of this model, and a clone of a skeleton would be
    // moved by the player's own switches. What gets cloned instead is one
    // frozen copy: wings back, wheels down, everything in a single mesh.
    model.clone = () => this._parkedCopy(model)
    this.notes.push(`airframe rigged in ${(t1 - t0).toFixed(0)} ms, painted in ${(performance.now() - t1).toFixed(0)} ms`)
  }

  _parkedCopy(model) {
    if (!this._parkedParts) {
      const skin = this.skin.apply(this.rig.material.clone(), true)
      this._parkedParts = { geometry: this.rig.bake({ sweepDeg: 68 }), skin }
    }
    const out = new THREE.Group()
    out.name = 'parked airframe'
    // Standing on all three wheels rather than flying level.
    const sit = new THREE.Matrix4().makeRotationX(-STANCE.noseDown)
    const foot = STANCE.contact.clone().applyMatrix4(sit)
    sit.setPosition(STANCE.contact.clone().sub(foot))
    model.updateMatrix()
    sit.multiply(model.matrix).decompose(out.position, out.quaternion, out.scale)
    const body = new THREE.Mesh(this._parkedParts.geometry, this._parkedParts.skin)
    body.name = 'parked body'
    body.matrixAutoUpdate = false
    body.matrix.copy(this.rig.mesh.matrix)
    body.castShadow = true
    body.receiveShadow = true
    out.add(body)
    for (const child of model.children) {
      if (child !== this.rig.mesh) out.add(child.clone(true))
    }
    return out
  }

  /**
   * Show the variant that matches what the aeroplane is actually doing.
   *
   * Binary, because the model has no in-between: there is a gear-up mesh and a
   * gear-down mesh and nothing between them. Swapping at the halfway point of
   * the transit is the least-wrong moment — the gear is visibly on its way
   * either side of it, and the handle has been down for a second by then.
   */
  /**
   * Force one part of a cloned model into a state, by name.
   *
   * `Object3D.clone()` copies `visible` as it stands, so a jet cloned onto the
   * deck at a moment when the flying aeroplane had its gear up is a parked
   * Tomcat resting on nothing. Parked aircraft sit on their wheels, always,
   * whatever the one you are flying happens to be doing.
   */
  _forceVariant(root, part, on) {
    root.traverse((o) => {
      const v = parseVariantName(o.name)
      if (!v || v.part !== part) return
      o.visible = v.state === (on ? 'on' : 'off')
    })
  }

  applyState(s) {
    if (this.rig && s) return this.rig.sync(s)
    if (!this.variants || !s) return
    const show = (part, on) => {
      const v = this.variants[part]
      if (!v?.on || !v?.off) return
      v.on.visible = on
      v.off.visible = !on
    }
    show('gear', (s.gearNorm ?? 0) > 0.5)
    // The refuelling probe. This model ships only the retracted half, so this
    // does nothing — which is the right amount of work for an aeroplane that
    // never tanks in a CASE 1 pattern.
    show('refuel', false)
  }

  _reportFit(model, slot, cfg) {
    const box = new THREE.Box3().setFromObject(model)
    const size = box.getSize(new THREE.Vector3())
    const centre = box.getCenter(new THREE.Vector3())

    console.info(
      `[models] ${slot} bounding box: ` +
        `${size.x.toFixed(2)} wide x ${size.y.toFixed(2)} tall x ${size.z.toFixed(2)} long (metres), ` +
        `centred at (${centre.x.toFixed(2)}, ${centre.y.toFixed(2)}, ${centre.z.toFixed(2)})`,
    )

    if (slot !== 'airframe') return

    // Real F-14B: 19.1 m long, 19.55 m span with the wings forward.
    const TRUE_LENGTH_M = 19.1
    const TRUE_SPAN_M = 19.55

    if (size.z > size.x * 1.15) {
      const suggested = ((cfg.gltfScale ?? 1) * TRUE_LENGTH_M) / size.z
      console.info(
        `[models] airframe looks nose-along-Z (correct). ` +
          `For a true 19.1 m length set gltfScale to about ${suggested.toFixed(4)}.`,
      )
    } else if (size.x > size.z * 1.15) {
      console.warn(
        `[models] airframe is WIDER than it is long, so its nose probably points along X, not -Z. ` +
          `The physics builds its quaternion assuming nose = -Z, so this will fly sideways. ` +
          `Set AIRFRAME_MODEL.gltfRotationDeg to [90, 0, 0] or [-90, 0, 0] to correct it. ` +
          `For a true 19.55 m span set gltfScale to about ` +
          `${(((cfg.gltfScale ?? 1) * TRUE_SPAN_M) / size.x).toFixed(4)}.`,
      )
    }

    // Where does the pilot's eye land inside this model? On a Tomcat the front
    // seat is about 23% of the way back from the nose — NOT the 28% a side
    // view suggests, which is the bulkhead between the two cockpits. The probe
    // below reports the measured answer; this is the sanity check.
    const EYE_Z = -7.05
    const frac = (EYE_Z - box.min.z) / Math.max(size.z, 1e-6)
    const verdict =
      frac > 0.16 && frac < 0.32
        ? 'looks right'
        : 'SUSPECT — see the cockpit probe below for the measured figure'
    console.info(
      `[models] design eye sits ${(frac * 100).toFixed(0)}% back from the nose — ${verdict}`,
    )

    if (centre.length() > 3) {
      console.info(
        `[models] airframe origin is ${centre.length().toFixed(1)} m off its own centre. ` +
          `To centre it, set gltfOffset to ` +
          `[${(-centre.x).toFixed(2)}, ${(-centre.y).toFixed(2)}, ${(-centre.z).toFixed(2)}].`,
      )
    }
  }

  /**
   * Find the cockpits and say where they are.
   *
   * This is the diagnostic that would have saved a long afternoon. A Tomcat
   * has two of them, and putting the design eye at the "obvious" 28% of the
   * length lands it on the bulkhead between the pilot and the RIO — inside
   * solid structure, which from the camera looks exactly like a broken model
   * rather than a misplaced camera.
   *
   * Swapping in a different aeroplane means reading two numbers off the
   * console instead of nudging constants and reloading.
   */
  _reportCockpits(model, parent, cfg) {
    try {
      const samples = sampleInFrame(model, parent)
      let noseZ = Infinity
      let tailZ = -Infinity
      for (let i = 2; i < samples.length; i += 3) {
        if (samples[i] < noseZ) noseZ = samples[i]
        if (samples[i] > tailZ) tailZ = samples[i]
      }
      const lengthM = tailZ - noseZ
      const found = findCockpits(samples, { noseZ, lengthM })
      if (!found.ok) {
        console.info('[models] no cockpit cavity found — the model may be exterior only')
        return
      }
      for (const [i, seat] of found.seats.entries()) {
        console.info(
          `[models] cockpit ${i + 1}: ${seat.aftOfNoseM.toFixed(2)} m aft of the nose ` +
            `(${(seat.fraction * 100).toFixed(1)}% of length), floor ${seat.floorY.toFixed(2)}, ` +
            `coaming ${seat.coamingY.toFixed(2)}, canopy ${seat.canopyY.toFixed(2)} m`,
        )
      }
      const front = found.seats[0]
      const wantY = seatEyeY(front)
      const eyeY = 1.02
      console.info(
        `[models] to sit in the front cockpit: AIRFRAME_MODEL.eyeFractionFromNose ` +
          `${front.fraction.toFixed(3)} (now ${cfg.eyeFractionFromNose}), ` +
          `COCKPIT.seatOffsetM [0, ${(wantY - eyeY).toFixed(2)}, 0]`,
      )
    } catch (err) {
      console.warn('[models] cockpit probe failed', err)
    }
  }

  /**
   * Park the rest of the air wing.
   *
   * The spots come from src/world/deckSpots.js and every one of them is
   * checked against the landing area before it is used. That is not belt and
   * braces: two of the six-pack positions were originally FOUL — parked five
   * and twenty-three feet inside the strip the aeroplane lands on — and from
   * any camera angle in this simulator they looked completely fine.
   *
   * Nine full aeroplanes are 390,000 triangles, most of them spent on
   * instrument bezels a quarter of a mile away. So what is drawn
   * depends on how far off it is: the real model within a few wingspans, two
   * successively thinned copies of it further out, and past a mile and a half a
   * paper dart. Shadows are
   * always thrown by the dart, which is what the shadow map can resolve anyway.
   *
   * @param {THREE.Object3D} deckGroup the carrier's own group, so the parked
   *        aircraft pitch, roll and heave with the ship
   */
  parkOnDeck(deckGroup) {
    if (!this.airframe) return 0

    this.parked = []
    this._parkedOwned = []
    let placed = 0

    // How far the tyres hang below the model's own origin.
    //
    // Measured on the gear itself, in the airframe's parent frame. The whole
    // model's box is lower than the wheels — an arrestor hook hangs under it —
    // and standing the aeroplane on its hook leaves the tyres off the deck.
    const dropM = this._wheelDropM()

    // One template, wheels down whatever the flying aeroplane is doing:
    // `clone()` copies `visible` as it stands.
    const full = this.airframe.clone(true)
    this._forceVariant(full, 'gear', true)
    const thinned = (cellM, uvSteps) => {
      const copy = full.clone(true)
      copy.traverse((o) => {
        if (!o.isMesh || !o.visible) return
        const g = thinGeometry(o.geometry, cellM / this._worldScaleOf(o), uvSteps)
        this._parkedOwned.push(g)
        o.geometry = g
      })
      return copy
    }
    const levels = [
      [full, 0],
      [thinned(0.11, 14), 70],
      [thinned(0.3, 5), 280],
      [new THREE.Object3D(), PARKED_FAR_M],
    ]

    const dart = new MeshBuilder()
    const caster = new MeshBuilder()
    const usable = DECK_SPOTS.filter((spot) => {
      if (isUsableSpot(spot)) return true
      const clearance = clearanceFt(spot.x, spot.y, PARKED_RADIUS_FT)
      console.warn(
        `[deck] refusing to park at "${spot.name}" — ` +
          (clearance < 0
            ? `${Math.abs(clearance).toFixed(0)} ft inside the landing area, which is a foul deck`
            : 'its wheels are not on the flight deck'),
      )
      return false
    })

    for (const spot of usable) {
      // A HOLDER, not the clone itself. The auto-fit lives in the model root's
      // own position, rotation and scale; writing a parking position straight
      // onto a clone overwrites the fit and the aeroplane arrives unscaled, at
      // the wrong height and facing whichever way its author left it.
      const holder = new THREE.LOD()
      holder.name = `parked ${spot.name}`
      for (const [template, from] of levels) {
        const jet = template.clone(true)
        jet.traverse((o) => {
          if (!o.isMesh) return
          o.castShadow = false
          o.frustumCulled = true
        })
        holder.addLevel(jet, from, 0.06)
      }

      // Carrier group: +X starboard, +Y up, -Z forward. The spot list is in
      // the ship's own frame, where +X is forward and +Y is starboard.
      holder.position.set(spot.y * FT_TO_M, dropM, -spot.x * FT_TO_M)
      // Positive rotation about +Y swings the nose to port, and a spot heading
      // is measured positive to starboard.
      holder.rotation.y = -spot.headingDeg * DEG

      dart.at(spot.y, 0, -spot.x, -spot.headingDeg, () => buildFarJet(dart))
      caster.at(spot.y, 0, -spot.x, -spot.headingDeg, () => buildFarJet(caster, undefined, undefined, 0.97))

      deckGroup.add(holder)
      this.parked.push(holder)
      placed++
    }

    this._parkFarAndShadows(deckGroup, dart, caster, usable)

    const tightest = Math.min(
      ...DECK_SPOTS.map((sp) => clearanceFt(sp.x, sp.y, PARKED_RADIUS_FT)).filter((c) => c < 400),
    )
    console.info(
      `[deck] ${placed} aircraft parked, wheels on deck and clear of the landing area ` +
        `(tightest ${tightest.toFixed(0)} ft)`,
    )
    return placed
  }

  /** The darts, the shadows they cast, and the dark under every belly. */
  _parkFarAndShadows(deckGroup, dart, caster, spots) {
    const far = new THREE.LOD()
    far.name = 'parked far'
    const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })
    far.addLevel(new THREE.Object3D(), 0)
    far.addLevel(new THREE.Mesh(dart.geometry(), farMat), PARKED_FAR_M, 0.02)

    // Drawn into the shadow maps and nowhere else.
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    const shadow = new THREE.Mesh(caster.geometry(), ghost)
    shadow.name = 'parked shadows'
    shadow.castShadow = true

    // Contact shadow. Under an aeroplane a hundred feet long and four feet up
    // there is no sky, and that dark pool is what puts it ON the deck — the
    // sun's own shadow falls away to one side and cannot do it.
    const size = 128
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')
    const blob = (x, y, rx, ry, a) => {
      g.save()
      g.translate(x * size, y * size)
      g.scale(rx * size, ry * size)
      const r = g.createRadialGradient(0, 0, 0, 0, 0, 1)
      r.addColorStop(0, `rgba(0,0,0,${a})`)
      r.addColorStop(0.45, `rgba(0,0,0,${a * 0.72})`)
      r.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = r
      g.fillRect(-1, -1, 2, 2)
      g.restore()
    }
    // Nose up the sheet: forward fuselage, the engine boxes, the wings.
    blob(0.5, 0.3, 0.08, 0.26, 0.6)
    blob(0.5, 0.63, 0.2, 0.33, 0.85)
    blob(0.5, 0.58, 0.46, 0.13, 0.38)
    for (const [x, y] of [[0.375, 0.555], [0.625, 0.555], [0.5, 0.25]]) blob(x, y, 0.03, 0.035, 1)
    const tex = new THREE.CanvasTexture(canvas)
    const contactMat = new THREE.MeshBasicMaterial({
      map: tex, color: 0x000000, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -2,
    })
    const plane = new THREE.PlaneGeometry(20.5, 20.5)
    plane.rotateX(-Math.PI / 2)
    const contact = new THREE.InstancedMesh(plane, contactMat, spots.length)
    contact.name = 'parked contact'
    contact.renderOrder = 1
    const m = new THREE.Matrix4()
    spots.forEach((p, i) => {
      m.makeRotationY(-p.headingDeg * DEG)
      m.setPosition(p.y * FT_TO_M, 0.012, -p.x * FT_TO_M)
      contact.setMatrixAt(i, m)
    })
    contact.computeBoundingSphere()

    // One more, for the aeroplane you are flying, once it is down.
    const mine = new THREE.Mesh(plane, contactMat.clone())
    mine.name = 'player contact'
    mine.renderOrder = 1
    mine.visible = false
    this.playerContact = mine
    this._parkedOwned.push(mine.material)

    for (const o of [far, shadow, contact, mine]) {
      deckGroup.add(o)
      this.parked.push(o)
    }
    this._parkedOwned.push(far.levels[1].object.geometry, farMat, shadow.geometry, ghost, plane, contactMat, tex, contact)
  }

  /** Lowest point of the undercarriage below the airframe's own parent, metres. */
  _wheelDropM() {
    const up = this.airframe.parent
    up?.updateWorldMatrix(true, true)
    const toParent = up ? up.matrixWorld.clone().invert() : new THREE.Matrix4()
    const v = new THREE.Vector3()
    const m = new THREE.Matrix4()
    let low = Infinity
    this.airframe.traverse((o) => {
      if (!o.isMesh) return
      let named = null
      for (let p = o; p && !named; p = p.parent) named = parseVariantName(p.name)
      if (named?.part !== 'gear' || named.state !== 'on') return
      m.multiplyMatrices(toParent, o.matrixWorld)
      const pos = o.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) low = Math.min(low, v.fromBufferAttribute(pos, i).applyMatrix4(m).y)
    })
    if (Number.isFinite(low)) return -low
    return this.fit?.box ? -this.fit.box.min.y : 2.47
  }

  /** Metres per model unit for this mesh, within the airframe. */
  _worldScaleOf(o) {
    let k = 1
    for (let p = o; p; p = p.parent) k *= p.scale.x
    return Math.abs(k) || 1
  }

  dispose() {
    for (const model of [this.cockpit, this.airframe]) this._disposeModel(model)
    this.rig?.dispose()
    this.skin?.dispose()
    this._parkedParts?.geometry.dispose()
    this._parkedParts?.skin.dispose()
  }

  /**
   * Parked aircraft are CLONES, and three.js clones share geometry and
   * materials with the original. Disposing them would free the buffers the
   * player's own aeroplane is still drawing from, so they are only detached.
   */
  unparkAll() {
    for (const holder of this.parked ?? []) holder.parent?.remove(holder)
    this.parked = []
    this.playerContact = null
    // The thinned copies, the darts and the contact shadows are not shared.
    for (const o of this._parkedOwned ?? []) o.dispose()
    this._parkedOwned = []
  }

  _disposeModel(root) {
    root?.traverse((o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        for (const m of mats) {
          for (const key of Object.keys(m)) {
            const v = m[key]
            if (v && v.isTexture) v.dispose()
          }
          m.dispose()
        }
      }
    })
  }
}
