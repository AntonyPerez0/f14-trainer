import * as THREE from 'three'

import { COCKPIT } from '../config/constants.js'
import { CameraRig } from './CameraRig.js'
import { CarrierModel } from './CarrierModel.js'
import { F14Model } from './F14Model.js'
import { Ocean } from './Ocean.js'
import { SkyDome } from './SkyDome.js'
import { Atmosphere } from './Atmosphere.js'
import { PostPipeline } from './PostPipeline.js'
import { FILM, installFilm } from './FilmCurve.js'
import { SunShadows } from './SunShadows.js'
import { FrameGovernor } from './FrameGovernor.js'
import { Cockpit } from '../cockpit/Cockpit.js'
import { ModelOverrides } from './ModelOverrides.js'
import { EscortModel } from './EscortModel.js'
import { AircraftEffects } from './AircraftEffects.js'
import { Aircrew } from './Aircrew.js'
import { HOOK_POINT, STANCE } from './AirframeRig.js'
import { damp } from '../util/units.js'

/** Tone-mapping exposure, by where the eye is. */
const EXPOSURE = { outside: 0.92, cockpit: 1.02 }

const UP = new THREE.Vector3(0, 1, 0)
const RIGHT = new THREE.Vector3(1, 0, 0)
const _at = new THREE.Vector3()
const _tilt = new THREE.Quaternion()
const _sit = new THREE.Quaternion()

/**
 * Owns the renderer, the scene graph and every visual subsystem.
 *
 * Deliberately knows nothing about where the aeroplane's state came from. It is
 * handed a state object and a Carrier once per frame and does as it is told,
 * which is what made swapping a flight model for a commanded path a contained
 * change rather than a rewrite.
 */
export class SceneRoot {
  /**
   * @param {HTMLElement} container
   * @param {object} [quality] from util/device.js — pixel ratio ceiling,
   *        shadows, and how finely to tessellate the sea. Defaults to the
   *        desktop numbers, so nothing that does not pass it changes.
   */
  constructor(container, quality = {}) {
    this.quality = quality
    this.container = container

    // ---- renderer -------------------------------------------------------
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'webgl'
    container.appendChild(this.canvas)

    // With the post pipeline the scene is multisampled in its own buffer, and
    // asking for a multisampled canvas as well would pay for it twice.
    const post = this.quality.post !== false
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !post,
      powerPreference: 'high-performance',
      stencil: false,
    })
    // A modern phone reports a device pixel ratio of 3, so drawing at "native"
    // resolution asks the GPU for nine times the pixels of a 1x display for a
    // screen you hold at arm's length. 1.5 is indistinguishable at that size
    // and four times cheaper than 3.
    // resize() below applies it.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    installFilm()
    this.renderer.toneMapping = FILM
    this.renderer.toneMappingExposure = EXPOSURE.outside

    // ---- the air --------------------------------------------------------
    // First, because everything else is lit by it. See Atmosphere.js.
    this.scene = new THREE.Scene()
    this.atmosphere = new Atmosphere(this.renderer, this.quality)
    this.sunDir = this.atmosphere.sunDir
    this.scene.environment = this.atmosphere.environment
    this.atmosphere.onEnvironment = (env) => {
      this.scene.environment = env
    }
    if (!this.atmosphere.hdr) {
      // Nothing to reflect on such a machine, but the shade still has to be blue.
      this.fill = new THREE.HemisphereLight(new THREE.Color(0.9, 1.15, 1.6), new THREE.Color(0.22, 0.36, 0.46), 1)
      this.scene.add(this.fill)
    }
    // The numbers in here are unused — patchFog() replaced the maths — but its
    // presence is what switches haze on in the built-in materials.
    this.scene.fog = new THREE.Fog(0xffffff, 1, 2)

    // Bloom and the rest of the lens need a float buffer to draw into. A machine
    // without one gets the phone's path: the same light, without the glow.
    const usePost = post && this.atmosphere.hdr
    this.sky = new SkyDome(this.atmosphere, !usePost)
    this.scene.add(this.sky.mesh)

    this.ocean = new Ocean({ atmosphere: this.atmosphere, renderer: this.renderer, quality: this.quality })
    this.scene.add(this.ocean.group)

    this.post = usePost ? new PostPipeline(this.renderer, { samples: this.quality.msaa ?? 4 }) : null

    // ---- content --------------------------------------------------------
    this.carrierModel = new CarrierModel(this.quality)
    this.scene.add(this.carrierModel.group)
    // The wake is a sibling of the hull, not a child of it: water does not
    // pitch with the ship.
    this.scene.add(this.carrierModel.waterGroup)

    // The screen. Two more hulls on the water, which is what gives the sea a
    // sense of scale — an empty ocean has no features to judge distance by.
    this.escorts = new EscortModel()
    this.scene.add(this.escorts.group)

    this.aircraft = new F14Model()
    this.scene.add(this.aircraft.group)

    this.cockpit = new Cockpit({ quality: this.quality, sunDir: this.sunDir, sunColor: this.atmosphere.sunColor })
    // The cockpit rides with the aircraft so it inherits attitude for free.
    this.aircraft.group.add(this.cockpit.group)

    this.rig = new CameraRig(container.clientWidth / Math.max(container.clientHeight, 1))

    // ---- the sun ---------------------------------------------------------
    // Its light, and its shadows at three scales at once: the canopy bow
    // across your knees, the jet across the deck, the island across the ship.
    this.sun = new SunShadows({
      scene: this.scene,
      camera: this.camera,
      renderer: this.renderer,
      sunDir: this.sunDir,
      sunColor: this.atmosphere.sunColor,
      quality: this.quality,
    })
    this.governor = new FrameGovernor(this)

    // Optional glTF cockpit. Loaded asynchronously and non-fatally: if it
    // arrives, the procedural one is hidden; if it does not, nothing changes.
    this.models = new ModelOverrides({
      renderer: this.renderer,
      quality: this.quality,
      atmosphere: this.atmosphere,
    })
    this.modelsReady = this.models.load(this.aircraft.group).then(({ cockpitLoaded, airframeLoaded, notes }) => {
      this.gltfCockpit = cockpitLoaded
      this.gltfAirframe = airframeLoaded
      if (cockpitLoaded && this.models.cockpit) {
        this.cockpit.group.visible = false
        this.models.cockpit.visible = this.rig.isCockpit
      }
      if (airframeLoaded) {
        // Hide the procedural meshes but keep the reference points alive —
        // the eye and the hook are what the whole recovery is measured from.
        this.aircraft.setProceduralVisible(false)

        // The pilot's seat has a cockpit of its own, built for looking at from
        // a foot away. The model's is a picture of one, right for every other
        // camera, so the two change places as you climb in and out.
        this.useModelInterior = COCKPIT.useModelInterior && !cockpitLoaded
        if (this.useModelInterior) this.cockpit.setStructureVisible(false)
      }
      // Park the rest of the air wing. Done here rather than at load time
      // because it needs the airframe to have finished arriving.
      if (airframeLoaded) {
        this.models.parkOnDeck(this.carrierModel.group)
      }
      // Vapour, burners, lamps and the two people, once there is an aeroplane
      // to put them on.
      if (airframeLoaded) {
        this.effects = new AircraftEffects({
          scene: this.scene,
          aircraft: this.aircraft.group,
          rig: this.models.rig,
          heat: this.models.skin?.uniforms.uHeat,
          atmosphere: this.atmosphere,
          quality: this.quality,
        })
        this.crew = new Aircrew()
        this.aircraft.group.add(this.crew.group)
      }
      // After the parked jets have been cloned, so that theirs stay in.
      if (airframeLoaded && !this.useModelInterior) this._claimInterior()
      this.sun.adopt(this.scene)

      for (const n of notes) console.info(`[models] ${n}`)
      return { cockpitLoaded, airframeLoaded, notes }
    })


    this.sun.adopt(this.scene)

    this._onResize = () => this.resize()
    window.addEventListener('resize', this._onResize)
    this.resize()

    this.elapsed = 0
  }

  get camera() {
    return this.rig.camera
  }

  /**
   * Find the parts of the downloaded aeroplane that stand where the built
   * cockpit stands: its canopy, its interior, its windscreen. They are drawn
   * from outside and put away from inside.
   */
  _claimInterior() {
    this._modelInterior = []
    this._hollowed = []
    const meshes = []
    this.models.airframe?.traverse((o) => o.isMesh && meshes.push(o))
    for (const o of meshes) {
      const names = `${o.name} ${o.parent?.name ?? ''}`.toLowerCase()
      if (/cockpit|canopy|instrglass|refuel/.test(names)) {
        this._modelInterior.push(o)
        if (/cockpit/.test(names)) this.cockpit.adoptAftPit(o)
      } else {
        const inside = this.cockpit.hollowOut(o)
        if (inside) this._hollowed.push({ mesh: o, outside: o.geometry, inside })
      }
    }
    this._insideWas = null
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.rig.setAspect(w / Math.max(h, 1))
    // The same height at which the stylesheet moves the card to the top.
    this.rig.shortScreen = h <= 560
    // The window may have been dragged to another display since last time.
    this._pixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio ?? 2)
    const scale = this._pixelRatio * (this.renderScale ?? 1)
    // With the post pipeline only the picture is made smaller, and the canvas
    // keeps its size; without it the canvas is the picture. Resizing a canvas
    // clears it, so not unless something has changed.
    const canvasScale = this.post ? this._pixelRatio : scale
    if (w !== this._w || h !== this._h || canvasScale !== this._canvasScale) {
      this._w = w
      this._h = h
      this._canvasScale = canvasScale
      this.renderer.setDrawingBufferSize(w, h, canvasScale)
    }
    this.post?.setSize(w * scale, h * scale)
  }

  /**
   * @param {object} ctx
   * @param {import('../rails/RailsFlight.js').RailState} ctx.state
   * @param {import('../world/Carrier.js').Carrier} ctx.carrier
   * @param {number} ctx.dt
   * @param {number} [ctx.worldDt]  how much of that the world moved on by: none
   *        of it while paused or waiting for a switch
   * @param {number} [ctx.wire]  which pendant the hook has, 1 to 4, or 0
   * @param {object} ctx.systems  configuration state for the cockpit switches
   * @param {number} ctx.ballNorm
   * @param {boolean} ctx.ballInRange
   * @param {boolean} ctx.waveoff
   */
  update(ctx) {
    const { state, carrier, dt } = ctx
    this.elapsed += dt

    // Aircraft transform straight from the FDM.
    this.aircraft.group.position.copy(state.position)
    this.aircraft.group.quaternion.copy(state.quaternion)
    this.aircraft.sync(state, dt)
    // The downloaded model carries its own gear-up and gear-down geometry, and
    // draws both unless it is told which one the aeroplane is in.
    this.models.applyState(state)

    this.carrierModel.sync(carrier)
    this.escorts.sync(carrier)

    const worldDt = ctx.worldDt ?? dt
    this._standOnDeck(state, carrier, dt)
    this._arrest(state, ctx.wire ?? 0, worldDt)

    // Ball state.
    this.carrierModel.iflols.setBall(ctx.ballNorm ?? 0, ctx.ballInRange ?? false)
    this.carrierModel.iflols.setWaveoff(!!ctx.waveoff)
    this.carrierModel.iflols.setCut(!!ctx.cut)

    // Camera before anything that depends on camera position.
    this.rig.update({ aircraft: this.aircraft, state, carrier, dt })

    this.effects?.update({ state, dt, worldDt, inside: this.rig.isCockpit, shipVelocity: carrier.velocity })
    this.crew?.update(state, dt, this.rig.isCockpit)

    this.atmosphere.update()
    this.ocean.update({ elapsed: this.elapsed, dt, camera: this.camera, carrier, escorts: this.escorts })
    this.carrierModel.iflols.update(this.camera.position, dt)

    // The eye opens up a little under a canopy.
    const want = this.rig.isCockpit ? EXPOSURE.cockpit : EXPOSURE.outside
    this.renderer.toneMappingExposure = want

    if (this.gltfCockpit && this.models?.cockpit) {
      this.models.cockpit.visible = this.rig.isCockpit
      this.cockpit.group.visible = false
    } else if (this.useModelInterior) {
      // The downloaded model IS the cockpit. Its geometry stays on in every
      // view — including from inside, which is the point — and only the
      // procedural pit's lights ride along to make the interior readable.
      for (const light of this.cockpit.lights) light.visible = this.rig.isCockpit
    } else {
      // The stand-in jet is solid, so from the pilot's seat its own fuselage was
      // the whole view — no ship, no sea — until eight megabytes of model
      // arrived, and for good if it never did.
      if (!this.gltfAirframe) this.aircraft.setProceduralVisible(!this.rig.isCockpit)
      this.cockpit.group.visible = this.rig.isCockpit
      if (this._modelInterior && this._insideWas !== this.rig.isCockpit) {
        this._insideWas = this.rig.isCockpit
        for (const o of this._modelInterior) o.visible = !this._insideWas
        for (const h of this._hollowed) h.mesh.geometry = this._insideWas ? h.inside : h.outside
      }
      if (this.rig.isCockpit) this.cockpit.update(ctx)
    }

    // The sky dome is locked to the camera by its shader, but its object
    // position still needs to follow so it never gets frustum-culled oddly.
    this.sky.mesh.position.copy(this.camera.position)
  }

  /**
   * Put the wheels on the steel.
   *
   * Once it is down the flight model holds the aeroplane at the height of a deck
   * that is not moving, and the deck that is drawn heaves, pitches and rolls
   * under it: up to a foot and a half of daylight below the tyres. From the
   * pilot's seat none of that can be seen and the eye must stay where the ball
   * was flown from, so this is for the outside views only.
   */
  _standOnDeck(state, carrier, dt) {
    const down = state.weightOnWheels && this.gltfAirframe && this.models.rig ? 1 : 0
    this._stance = down ? damp(this._stance ?? 0, 1, 9, dt) : 0
    const k = this._stance
    const contact = this.models.playerContact
    if (contact) contact.visible = k > 0.001 && !this.rig.isCockpit
    if (k < 0.001 || this.rig.isCockpit) return
    const jet = this.aircraft.group
    // How the deck is tilted, with its heading taken out.
    _tilt.setFromAxisAngle(UP, carrier.headingDeg * (Math.PI / 180)).premultiply(this.carrierModel.group.quaternion)
    _sit.setFromAxisAngle(RIGHT, -STANCE.noseDown)
    _tilt.multiply(jet.quaternion).multiply(_sit)
    jet.quaternion.slerp(_tilt, k)
    // The deck under the main wheels, wherever it has got to.
    const deckY = state.position.y - (state.aglFt ?? 0) * 0.3048 - carrier.position.y
    _at.copy(jet.position).sub(this.carrierModel.group.position)
    _tilt.copy(this.carrierModel.group.quaternion).invert()
    _at.applyQuaternion(_tilt).setY(deckY).applyQuaternion(this.carrierModel.group.quaternion)
    const steel = _at.y + this.carrierModel.group.position.y
    const wheel = _at.copy(STANCE.contact).applyQuaternion(jet.quaternion).y
    jet.position.y += (steel - wheel - jet.position.y) * k

    // The dark under the belly, the same as the parked ones have.
    if (contact) {
      contact.material.opacity = k
      _tilt.copy(this.carrierModel.group.quaternion).invert()
      _at.copy(jet.position).sub(this.carrierModel.group.position).applyQuaternion(_tilt)
      contact.position.set(_at.x, 0.012, _at.z)
      _at.set(0, 0, -1).applyQuaternion(jet.quaternion).applyQuaternion(_tilt)
      contact.rotation.y = Math.atan2(-_at.x, -_at.z)
    }
  }

  /** The hook, and the wire on the end of it. */
  _arrest(state, wire, dt) {
    const rig = this.gltfAirframe ? this.models.rig : null
    const on = wire && rig && state.weightOnWheels && (state.hookNorm ?? 0) > 0.9
    if (on) {
      this.aircraft.group.updateMatrixWorld()
      rig.follow('hook', _at.copy(HOOK_POINT), _at).applyMatrix4(this.aircraft.group.matrixWorld)
      this.carrierModel.group.worldToLocal(_at)
    }
    this.carrierModel.gear.update(wire, on ? _at : null, dt)
  }

  render() {
    this.governor.tick()
    this.camera.updateMatrixWorld()
    this.sun.update()
    this.ocean.simulate()
    if (this.post) this.post.render(this.scene, this.camera, this.sunDir, !this.rig.isCockpit)
    else this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    window.removeEventListener('resize', this._onResize)
    this.ocean.dispose()
    this.escorts.dispose()
    this.sky.dispose()
    this.sun.dispose()
    this.post?.dispose()
    this.atmosphere.dispose()
    // Before the carrier disposes its own group: the parked aircraft are
    // clones living in it, and clone() SHARES geometry and materials, so a
    // traverse-and-dispose there would free the buffers the player's own
    // aeroplane is still using.
    this.models?.unparkAll()
    this.effects?.dispose()
    this.crew?.dispose()
    for (const h of this._hollowed ?? []) h.mesh.geometry = h.outside
    this.carrierModel.dispose()
    this.aircraft.dispose()
    this.cockpit.dispose()
    this.models?.dispose()
    this.renderer.dispose()
  }
}
