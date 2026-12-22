import * as THREE from 'three'

import { clamp } from '../util/units.js'
import { Hsd, Vdi } from './displays.js'
import {
  buildCanopyGlass, buildMirrors, canopyGlassMaterial, mirrorTexture,
} from './glass.js'
import {
  QUADRANT, SLIDE, THROTTLE_MODE, buildFlapLever, buildLeftConsole, buildRightConsole, buildSpeedbrakeSlide, buildSweepLever,
  buildThrottle, buildThrottleMode, onAxle, swing,
} from './consoles.js'
import { newMemory, readLive } from './instruments.js'
import { PanelAtlas } from './PanelAtlas.js'
import { GEAR_PIVOT, HOOK_PIVOT, HSD, SWING_DEG, VDI, buildAcmPanel, buildFrontPanels } from './frontPanels.js'
import { buildKneeboard } from './kneeboard.js'
import { PitGeometry, makeOcclusion } from './PitGeometry.js'
import { SOFT_OCCLUDERS, STRUCTURE_PANELS, VIEW_EYE_M } from './pitLayout.js'
import { LIVE_SLOTS, makeDetailTextures, pitMaterial } from './pitMaterial.js'
import {
  acmMatrix, buildGearHandle, buildHookHandle, buildLegs, buildShell, buildStick,
} from './shell.js'
import { S } from './Panel.js'

export { EYE_LOCAL_M, SIGHTLINE, STRUCTURE_PANELS } from './pitLayout.js'

/**
 * The F-14B front cockpit.
 *
 * Built, not loaded: every switch, needle and rivet is geometry made here, at
 * the size it really is, round the seat the trainer puts you in. The metal goes
 * into one buffer, everything that moves with an instrument into a second, and
 * what is left over is the handful of things a hand can take hold of.
 *
 * Nothing on the panel is decoration that lies. If a needle is on a dial it is
 * showing the number the rest of the trainer is using; the switches with no job
 * in a CASE I recovery are simply switches.
 *
 * Anything clickable carries `userData.action`, which is all an interaction
 * layer needs to know. Handles follow the systems' state rather than the click,
 * so a keyboard press and a mouse click produce the same motion.
 */

const CLICK = (obj, action, label) => {
  obj.userData.action = action
  obj.userData.label = label
  return obj
}

const lerp = (a, b, t) => a + (b - a) * t
const ATLAS_PX = { high: 4096, medium: 2048, low: 2048 }

export class Cockpit {
  /**
   * @param {object} [o]
   * @param {object} [o.quality] tier settings
   * @param {string} [o.tier]
   * @param {THREE.Vector3} [o.sunDir] toward the sun, world frame
   * @param {THREE.Color} [o.sunColor] its irradiance
   */
  constructor({ quality = {}, tier, sunDir, sunColor } = {}) {
    this.group = new THREE.Group()
    this.group.name = 'Cockpit'
    this.tier = tier ?? (quality.shadows === false ? 'low' : (quality.shadowCascades ?? 3) < 3 ? 'medium' : 'high')
    this.sunDir = sunDir ?? new THREE.Vector3(0.3, 0.8, 0.4).normalize()

    /** @type {THREE.Object3D[]} meshes the raycaster tests against */
    this.clickables = []
    /** Lamps that would have to be told apart from structure. There are none. */
    this.lights = []
    this._owned = []

    const detail = makeDetailTextures(this.tier === 'low' ? 128 : 256)
    this._live = new Float32Array(LIVE_SLOTS)
    this._mem = newMemory()
    const color = sunColor ?? new THREE.Color(3, 2.8, 2.4)
    this.shared = {
      uDetailN: { value: detail.normal },
      uDetailM: { value: detail.mask },
      uPitEye: { value: new THREE.Vector3(VIEW_EYE_M.x, VIEW_EYE_M.y, VIEW_EYE_M.z) },
      uPitSun: { value: this.sunDir.clone() },
      uSunCol: { value: color },
      uBounce: { value: new THREE.Color(0.1, 0.1, 0.1) },
      uLive: { value: this._live },
    }
    this._owned.push(detail.normal, detail.mask)

    this.atlas = new PanelAtlas(ATLAS_PX[this.tier], this.tier === 'low' ? 4 : 8)
    this._owned.push(this.atlas)
    this._occlusion = makeOcclusion([...STRUCTURE_PANELS, ...SOFT_OCCLUDERS], this.tier === 'low' ? 36 : 56)

    this._buildFixed()
    this._buildControls()
    this._buildScreens()
    this._buildGlass()

    this._q = new THREE.Quaternion()
    this._tick = 0
    this._turn = 0
    this._screenState = {}
  }

  _mesh(geometry, material, { cast = true, receive = true, name = '' } = {}) {
    const m = new THREE.Mesh(geometry, material)
    m.name = name
    m.castShadow = cast
    m.receiveShadow = receive
    // It is all within a metre of the camera, or it is not being drawn.
    m.frustumCulled = false
    this._owned.push(geometry, material)
    return m
  }

  /** Metal, paint and cloth, and the instruments' moving faces. */
  _buildFixed() {
    const B = new PitGeometry(this._occlusion, this.atlas.white)
    const L = new PitGeometry(this._occlusion, this.atlas.white)
    const kit = { B, L, A: this.atlas }
    buildFrontPanels(kit)
    buildLeftConsole(kit)
    buildRightConsole(kit)
    buildAcmPanel(kit, acmMatrix())
    buildShell(kit)
    buildLegs(B)
    const knee = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-1.38, 0.1, 0.06, 'YXZ'))
    knee.setPosition(0.137, 0.655, -6.99)
    buildKneeboard(kit, knee)

    const solid = pitMaterial(this.shared, { map: this.atlas.texture })
    // Thin skins have to stop the light from either side.
    solid.shadowSide = THREE.DoubleSide
    this.solid = this._mesh(B.build('pit'), solid, { name: 'pit' })
    this.group.add(this.solid)
    const live = pitMaterial(this.shared, { live: true, map: this.atlas.texture })
    this.live = this._mesh(L.build('pit-live'), live, { name: 'pit-live', cast: false })
    this.group.add(this.live)
  }

  /** One thing you can take hold of, about its own pivot. */
  _control(name, at, fn, action, label) {
    const o = at
    const G = new PitGeometry((p, n) => this._occlusion([p[0] + o.x, p[1] + o.y, p[2] + o.z], n), this.atlas.white)
    fn(G)
    const geometry = G.build(name)
    // Its own material, because hovering a control lights it by writing to
    // `material.emissive`, and only the one under the pointer should glow.
    const m = pitMaterial(this.shared, { live: !!geometry.attributes.aAnim, origin: [o.x, o.y, o.z], map: this.atlas.texture })
    m.shadowSide = THREE.DoubleSide
    const mesh = this._mesh(geometry, m, { name })
    mesh.position.copy(at)
    if (action) this.clickables.push(CLICK(mesh, action, label))
    return mesh
  }

  _buildControls() {
    const add = (m, parent = this.group) => {
      parent.add(m)
      return m
    }
    const c = (this.controls = {})

    // Four levers on one axle, inside the quadrant.
    const lane = QUADRANT.lane
    const A = this.atlas
    c.throttleL = add(this._control('throttle left', onAxle(lane.left), (G) => buildThrottle(G, -1, A), 'throttle-down', 'THROTTLE'))
    c.throttleR = add(this._control('throttle right', onAxle(lane.right), (G) => buildThrottle(G, 1, A), 'throttle-up', 'THROTTLE'))
    c.gear = add(this._control('gear handle', GEAR_PIVOT.at, buildGearHandle, 'gear', 'LANDING GEAR'))
    c.flaps = add(this._control('flap lever', onAxle(lane.flap), (G) => buildFlapLever(G, A), 'flaps', 'FLAPS'))
    c.sweep = add(this._control('sweep handle', onAxle(lane.sweep), buildSweepLever, 'sweep-mode', 'WING SWEEP AUTO/MAN'))
    c.hook = add(this._control('hook handle', HOOK_PIVOT.at, buildHookHandle, 'hook', 'TAILHOOK'))

    // The speed brake slide is under the thumb, on the right throttle itself.
    c.brake = this._control('speedbrake switch', onAxle(lane.right).add(new THREE.Vector3(...SLIDE)), buildSpeedbrakeSlide, 'speedbrake-toggle', 'SPEEDBRAKE')
    c.brake.position.set(...SLIDE)
    add(c.brake, c.throttleR)

    c.apc = add(this._control('auto throttle switch', THROTTLE_MODE.at(), buildThrottleMode, 'apc', 'APPROACH POWER COMP'))

    this.stickPivot = new THREE.Group()
    this.stickPivot.position.set(0, 0.22, -7.33)
    this.group.add(this.stickPivot)
    c.stick = this._control('stick', new THREE.Vector3(0, 0.22, -7.33), buildStick)
    c.stick.position.set(0, 0, 0)
    this.stickPivot.add(c.stick)
    // Direct lift is a thumbwheel on the side of the stick.
    c.dlc = this._control('dlc wheel', new THREE.Vector3(0, 0.62, -7.33), (G) =>
      G.with({ ...S.needle, rough: 0.5 }, () => {
        G.rod([-0.0045, 0, 0], [0.0045, 0, 0], 0.0088, 0.0088, 16)
        for (let i = 0; i < 12; i++) G.turn('x', i * 30, () => G.move(0, 0.0088, 0, () => G.box(0.0086, 0.0013, 0.0014, 0.0003)))
      }), 'dlc-toggle', 'DIRECT LIFT CONTROL')
    c.dlc.position.set(-0.0115, 0.3915, 0.0195)
    this.stickPivot.add(c.dlc)

    // These two swing in their slots, about pivots behind the panel.
    const swung = (q, deg) => q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (deg * Math.PI) / 180))
    this._swings = {
      gearUp: swung(GEAR_PIVOT.q, -SWING_DEG), gearDown: swung(GEAR_PIVOT.q, SWING_DEG),
      hookUp: swung(HOOK_PIVOT.q, -SWING_DEG), hookDown: swung(HOOK_PIVOT.q, SWING_DEG),
    }
    c.gear.quaternion.copy(this._swings.gearUp)
    c.hook.quaternion.copy(this._swings.hookUp)
  }

  _buildScreens() {
    const px = this.tier === 'low' ? 256 : 512
    this.vdi = new Vdi(px, VDI.w, VDI.h)
    this.hsd = new Hsd(px, HSD.w, HSD.h)
    for (const [tube, o] of [[this.vdi, VDI], [this.hsd, HSD]]) {
      // A tube face bulges, and that bulge is the reflection you see in it.
      const g = new THREE.PlaneGeometry(o.w + 1, o.h + 1, 10, 10)
      const p = g.attributes.position
      const n = g.attributes.normal
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / (o.w / 2)
        const y = p.getY(i) / (o.h / 2)
        p.setZ(i, 7 + 3.2 * (2 - x * x - y * y) * 0.5)
        n.setXYZ(i, x * 0.05, y * 0.05, 1)
      }
      const m = this._mesh(g, tube.material, { cast: false, name: 'tube' })
      m.scale.setScalar(0.001)
      m.quaternion.setFromRotationMatrix(o.face)
      m.position.set(o.x / 1000, o.y / 1000, 0).applyMatrix4(o.face)
      this.group.add(m)
      this._owned.push(tube)
    }
  }

  _buildGlass() {
    const canopy = canopyGlassMaterial(this.shared)
    this._owned.push(canopy.userData.scratch)
    this.canopyGlass = this._mesh(buildCanopyGlass(), canopy, { cast: false, receive: false, name: 'canopy glass' })
    this.canopyGlass.renderOrder = 40
    this.group.add(this.canopyGlass)

    const map = mirrorTexture()
    this._owned.push(map)
    const m = new THREE.MeshStandardMaterial({ map, color: 0xc9d0d2, roughness: 0.05, metalness: 1, envMapIntensity: 0.9 })
    m.fog = false
    this.mirrors = this._mesh(buildMirrors(), m, { cast: false, receive: false, name: 'mirrors' })
    this.group.add(this.mirrors)
  }

  /**
   * A copy of one of the aeroplane's meshes with some of its triangles left out.
   * The vertices are still the model's; only the list of triangles is new.
   *
   * @param {(p: THREE.Vector3) => number} mark what a vertex is, aircraft frame
   * @param {(a: number, b: number, c: number) => boolean} keep
   * @returns {?THREE.BufferGeometry} null if nothing was left out
   */
  _filtered(src, mark, keep) {
    this.group.updateWorldMatrix(true, false)
    src.updateWorldMatrix(true, false)
    const M = this.group.matrixWorld.clone().invert().multiply(src.matrixWorld)
    const from = src.geometry
    const pos = from.attributes.position
    const v = new THREE.Vector3()
    const m = new Uint8Array(pos.count)
    for (let i = 0; i < pos.count; i++) m[i] = mark(v.fromBufferAttribute(pos, i).applyMatrix4(M))
    const idx = from.index
    const n = idx ? idx.count : pos.count
    const list = []
    for (let i = 0; i < n; i += 3) {
      const a = idx ? idx.getX(i) : i
      const b = idx ? idx.getX(i + 1) : i + 1
      const c = idx ? idx.getX(i + 2) : i + 2
      if (keep(m[a], m[b], m[c])) list.push(a, b, c)
    }
    if (list.length === n) return null
    const g = new THREE.BufferGeometry()
    for (const [k, a] of Object.entries(from.attributes)) g.setAttribute(k, a)
    g.setIndex(list)
    g.boundingSphere = from.boundingSphere?.clone() ?? null
    this._owned.push(g)
    return g
  }

  /**
   * The back seat, borrowed from the downloaded aeroplane: what you see when you
   * look over your shoulder. Only the part aft of this cockpit's bulkhead, and
   * not its canopy frame, which this cockpit draws already.
   */
  adoptAftPit(src) {
    const g = this._filtered(
      src,
      (p) => (p.z > -5.86 && p.y < 1.42 && (p.y < 0.92 || Math.abs(p.x) < 0.3) ? 1 : 0),
      (a, b, c) => a + b + c === 3,
    )
    if (!g?.index.count) return
    const m = new THREE.Mesh(g, src.material)
    m.name = 'back seat'
    m.receiveShadow = true
    m.frustumCulled = false
    const M = this.group.matrixWorld.clone().invert().multiply(src.matrixWorld)
    M.decompose(m.position, m.quaternion, m.scale)
    this.group.add(m)
  }

  /**
   * The model's skin with a hole in it the shape of this cockpit. Its own tub
   * is a hand's breadth narrower, and wheel wells and ducts it never expected
   * anybody to see come up through the floor.
   */
  hollowOut(src) {
    return this._filtered(
      src,
      (p) => (Math.abs(p.x) < 0.49 && p.y > 0.04 && p.y < 0.83 && p.z > -8.02 && p.z < -6.08 ? 1 : 0),
      (a, b, c) => !(a + b + c),
    )
  }

  /** Show or hide everything solid, leaving any lights alone. */
  setStructureVisible(visible) {
    this.group.visible = true
    for (const child of this.group.children) {
      if (child.isLight) continue
      child.visible = visible
    }
  }

  /**
   * @param {object} ctx
   * @param {import('../rails/RailsFlight.js').RailState} ctx.state
   * @param {object} ctx.systems
   * @param {object} ctx.inputs   raw stick/throttle commands, -1..1
   * @param {object} [ctx.carrier]
   * @param {number} ctx.dt
   * @param {number} [ctx.bearingToShipDeg]
   */
  update(ctx) {
    const { state, systems = {}, inputs = {} } = ctx
    const dt = Math.min(ctx.dt || 0, 0.1)
    const mem = this._mem
    mem.t += dt
    mem.blink = mem.t % 0.7 < 0.42

    // ---- the light, as this cockpit sees it -------------------------------
    const sun = this.shared.uPitSun.value
    sun.copy(this.sunDir).applyQuaternion(this._q.copy(state.quaternion).invert())
    // How much of it comes in and gets thrown round: most when it is overhead,
    // none when the aeroplane is between you and it.
    const c = this.shared.uSunCol.value
    const into = 0.024 + 0.165 * clamp(sun.y, 0, 1)
    this.shared.uBounce.value.setRGB(c.r * into, c.g * into * 0.97, c.b * into * 0.93)

    // ---- instruments --------------------------------------------------------
    readLive(this._live, ctx, mem)
    this._tick += dt
    // How far you have come, for the ground going by on the VDI.
    this._ranM = ((this._ranM ?? 0) + (state.groundspeedKts ?? 0) * 0.514 * dt) % 3600
    if (this._tick >= 0.05) {
      this._tick = 0
      this._turn ^= 1
      const s = this._screenState
      s.pitchDeg = state.pitchDeg
      s.rollDeg = state.rollDeg
      s.headingDeg = state.headingDeg
      s.gearDown = state.gearNorm > 0.5
      s.ranM = this._ranM
      s.bearingToShipDeg = ctx.bearingToShipDeg
      this._toShip(s, state, ctx.carrier)
      ;(this._turn ? this.vdi : this.hsd).draw(s)
    }

    this._moveControls(state, systems, inputs, dt)
  }

  /** What the TACAN gives the displays: range, and the course that is set. */
  _toShip(s, state, carrier) {
    const p = carrier?.position
    if (!p) return
    s.rangeNm = Math.hypot(p.x - state.position.x, p.y - state.position.y, p.z - state.position.z) / 1852
    s.courseDeg = carrier.deckHeadingDeg
  }

  _moveControls(state, systems, inputs, dt) {
    const c = this.controls
    const k = Math.min(1, dt * 14)

    // Forward is more power.
    const t = clamp(systems.throttleLever ?? state.throttleNorm ?? 0, 0, 1)
    const Q = QUADRANT
    const at = (this._levers ??= {})
    const turn = (name, deg) => {
      at[name] ??= deg
      at[name] += (deg - at[name]) * (dt ? k : 1)
      swing(c[name], at[name])
    }
    const lever = (v) => (systems.afterburner ? Q.max : lerp(Q.idle, Q.mil, clamp(v, 0, 1)))
    turn('throttleL', lever(t))
    turn('throttleR', lever(t + 0.006 * (1 - t)))
    // Aft puts the boards out, forward brings them in.
    c.brake.position.z = SLIDE[2] + (systems.speedbrake ? 0.0035 : -0.0035)
    const H = this._swings
    c.gear.quaternion.slerp(systems.gearDown ? H.gearDown : H.gearUp, dt ? k : 1)
    c.hook.quaternion.slerp(systems.hookDown ? H.hookDown : H.hookUp, dt ? k : 1)
    turn('flaps', systems.flapCmd > 0.5 || systems.flapsDown ? Q.flapDown : Q.flapUp)
    // The emergency handle is geared to the wings, stowed or not.
    turn('sweep', lerp(Q.sweepFwd, Q.sweepAft, clamp(state.sweepNorm ?? 0, 0, 1)))
    c.apc.rotation.x += ((systems.apcEngaged ? THROTTLE_MODE.auto : THROTTLE_MODE.boost) - c.apc.rotation.x) * (dt ? k : 1)
    c.dlc.rotation.x = clamp(state.dlcNorm ?? 0, -1, 1) * 0.9 + (systems.dlcArmed ? 0.3 : 0)

    // Stick back is nose up, so it leans toward you.
    const s = this.stickPivot.rotation
    s.x += (clamp(inputs.pitch ?? 0, -1, 1) * 0.17 - s.x) * (dt ? k : 1)
    s.z += (-clamp(inputs.roll ?? 0, -1, 1) * 0.17 - s.z) * (dt ? k : 1)
  }

  dispose() {
    for (const o of this._owned) o.dispose()
    this.group.removeFromParent()
  }
}
