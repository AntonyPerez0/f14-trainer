import * as THREE from 'three'

import { AIRCRAFT } from '../config/constants.js'
import { DEG, clamp } from '../util/units.js'
import { HOOK_MAX_ANGLE, HOOK_PIVOT_LOCAL } from './F14Model.js'

/**
 * Makes the downloaded Tomcat move.
 *
 * The file is a statue: one airframe mesh with the wings spread, one mesh of
 * extended gear and one of closed gear doors. But whoever built it built it out
 * of real parts. Each wing is a separate shell with a rounded root buried in a
 * hollow glove, the slats, flaps and spoiler panels are shells of their own, and
 * so are the stabilators, the hook and the speedbrake. Nothing in the file says
 * so; it falls out of asking which triangles share corners.
 *
 * So the load-time job is: weld, find the connected pieces, recognise each one
 * by where it is, and hang it on a hinge. All of it stays ONE mesh with one
 * material, moved by a skeleton whose bones are the hinges, because thirty
 * moving parts drawn one at a time through three shadow maps is a hundred and
 * twenty draw calls and this is one.
 *
 * Measurements below are in the FILE's units, tenths of a metre with +X
 * forward, +Y right and +Z down, because that is what you can check them
 * against in a model viewer. `toLocal` takes them to the aircraft frame.
 */

/** Where the wings pivot. Not looked up: the root is an arc and this is its centre. */
const WING_PIVOT = [15.0, 26.5, 0]
/** Hinge lines, inboard end then outboard end, right-hand side. */
const HINGE = {
  flap: [[-3.0, 23, -1.0], [-11.2, 90.7, -2.5]],
  slat: [[17.2, 32.6, -1.2], [-4.6, 91.2, -2.2]],
  spoiler: [[-0.4, 41.6, -4.0], [-8.3, 85.5, -4.22]],
  stab: [[-41.5, 20, 2.0], [-41.5, 49, 3.6]],
  brakeLow: [[-39.8, 1.0, 3.2], [-39.8, 7.4, 3.2]],
}
const NOSE_LEG = [75, 0, 5.2]
const MAIN_LEG = [4.0, 21.8, -0.6]

/**
 * How it sits on its wheels.
 *
 * The file's nose wheel stops half a metre short of the main ones, so on a deck
 * the jet balanced on two wheels. Some of that is the oleo, which hangs further
 * out than the author drew it, and the rest is that a Tomcat stands a little
 * nose-down.
 */
const NOSE_OLEO = 0.2
export const STANCE = {
  /** Where the main wheels meet the deck, aircraft frame. */
  contact: new THREE.Vector3(0, -2.524, 0.8),
  noseDown: 2.5 * DEG,
}

/** The end of the hook, aircraft frame, stowed. Follow it with the hook's bone. */
export const HOOK_POINT = new THREE.Vector3(0, -0.55, 6.42)

export const BONES = [
  'body', 'wingR', 'wingL', 'slatR', 'slatL', 'flapR', 'flapL', 'spoilerR', 'spoilerL',
  'stabR', 'stabL', 'gearShut', 'noseLeg', 'noseBrace', 'noseStrut', 'noseDoorR', 'noseDoorL',
  'legR', 'legL', 'wheelR', 'wheelL', 'braceR', 'braceL', 'doorR', 'doorL',
  'hook', 'brakeTop', 'brakeWell', 'brakeLowR', 'brakeLowL', 'gone',
]
const B = Object.fromEntries(BONES.map((n, i) => [n, i]))

/** What a surface is made of, carried per vertex. See AirframeMaterial.js. */
export const SURF = { SKIN: 0, BURNT: 1, STEEL: 2, STRIPE: 3, DARK: 4, WHITE: 5 }

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _m = new THREE.Matrix4()
const _n = new THREE.Matrix4()
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)

/**
 * Take the loaded model apart and put it back together on hinges.
 *
 * @param {THREE.Object3D} model  fitted, not yet parented
 * @returns {AirframeRig|null} null when the file is not the one this knows
 */
export function rigAirframe(model, { aoRays = 28 } = {}) {
  model.updateMatrixWorld(true)
  const find = (re) => {
    let hit = null
    model.traverse((o) => {
      if (!hit && o.isMesh && re.test(o.parent?.name ?? '')) hit = o
    })
    return hit
  }
  const src = {
    airframe: find(/airframe/i),
    gearOn: find(/gearOn/i),
    gearOff: find(/gearOff/i),
    refuel: find(/refuelOff/i),
  }
  if (!src.airframe || !src.gearOn || !src.gearOff) return null
  if (src.airframe.geometry.attributes.position.count !== 25964) return null
  return new AirframeRig(model, src, aoRays)
}

export class AirframeRig {
  constructor(model, src, aoRays) {
    this.toLocal = src.airframe.matrixWorld.clone()
    this.scale = new THREE.Vector3().setFromMatrixScale(this.toLocal).x
    this._hinges = this._buildHinges()

    const parts = []
    parts.push(this._read(src.airframe, (c) => this._airframePart(c)))
    parts.push(this._read(src.gearOn, (c) => this._gearPart(c)))
    parts.push(this._read(src.gearOff, () => [B.gearShut, 0]))
    if (src.refuel) parts.push(this._read(src.refuel, () => [B.body, 0]))
    parts.push(...this._extras())
    this.geometry = merge(parts)
    bakeOcclusion(this.geometry, aoRays)

    this.material = src.airframe.material
    const bones = BONES.map((name) => {
      const b = new THREE.Bone()
      b.name = name
      b.matrixAutoUpdate = false
      return b
    })
    this.bones = bones
    this.skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()))
    this.mesh = new THREE.SkinnedMesh(this.geometry, this.material)
    this.mesh.name = 'airframe'
    // Detached: the bones are written straight into the aircraft's own frame,
    // and never go through world coordinates. Ten kilometres from the origin a
    // 32-bit float is a millimetre coarse, which on a skin seen from the seat is
    // a shimmer.
    this.mesh.bindMode = THREE.DetachedBindMode
    this.mesh.bind(this.skeleton, new THREE.Matrix4())
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -1.8), 14)
    this.mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-10, -2.7, -11.6), new THREE.Vector3(10, 3.2, 8))
    // The geometry is already in the aircraft frame; the model root is not.
    this.mesh.matrixAutoUpdate = false
    this.mesh.matrix.copy(model.matrix).invert()

    for (const m of Object.values(src)) {
      if (!m) continue
      m.parent.remove(m)
      m.geometry.dispose()
    }
    model.add(this.mesh)

    this._last = new Float32Array(16).fill(NaN)
    this.pose({ sweepDeg: 20, gear: 0, flap: 0, hook: 0, brake: 0 })
  }

  /** File units to the aircraft frame. */
  point(p, side = 1, out = new THREE.Vector3()) {
    return out.set(p[0], p[1] * side, p[2]).applyMatrix4(this.toLocal)
  }

  _buildHinges() {
    const h = {}
    for (const [name, [a, b]] of Object.entries(HINGE)) {
      for (const side of [1, -1]) {
        const p = this.point(a, side)
        const q = this.point(b, side)
        // Every axis points to starboard, so that a positive angle always takes
        // whatever is behind the hinge down, on both sides.
        const axis = q.clone().sub(p).multiplyScalar(side).normalize()
        h[name + (side > 0 ? 'R' : 'L')] = { p, axis }
      }
    }
    h.wingR = { p: this.point(WING_PIVOT, 1), axis: Y }
    h.wingL = { p: this.point(WING_PIVOT, -1), axis: Y }
    h.hook = { p: HOOK_PIVOT_LOCAL.clone(), axis: X }
    h.noseLeg = { p: this.point(NOSE_LEG), axis: X }
    h.legR = { p: this.point(MAIN_LEG, 1), axis: X }
    h.legL = { p: this.point(MAIN_LEG, -1), axis: X }
    h.wheelR = { p: this.point([4.1, 21.8, 0], 1), axis: Y }
    h.wheelL = { p: this.point([4.1, 21.8, 0], -1), axis: Y }
    h.noseBrace = { p: this.point([61.5, 0, 5.8]), axis: X }
    h.noseDoorR = { p: this.point([85, 3.35, 7.2]), axis: Z }
    h.noseDoorL = { p: this.point([85, -3.35, 7.2]), axis: Z }
    h.doorR = { p: this.point([20, 24, -1.2], 1), axis: Z }
    h.doorL = { p: this.point([20, 24, -1.2], -1), axis: Z }
    h.brakeTop = { p: this.point([-40.2, 0, 0.12]), axis: X }
    // Struts that telescope: fixed end, and where the other end sits on the leg.
    h.braceR = { top: this.point([16.2, 20.2, 3.0], 1), foot: this.point([5.2, 21.6, 14.6], 1) }
    h.braceL = { top: this.point([16.2, 20.2, 3.0], -1), foot: this.point([5.2, 21.6, 14.6], -1) }
    h.noseStrut = { top: this.point([85, 0, 3.2]), foot: this.point([75.6, 0, 8.6]) }
    return h
  }

  /** One source mesh, in the aircraft frame, with a bone for every vertex. */
  _read(mesh, classify) {
    const g = mesh.geometry
    const pos = g.attributes.position
    const n = pos.count
    const index = g.index.array
    const comp = components(pos.array, n, index)
    const box = new Map()
    for (let i = 0; i < n; i++) {
      const c = comp[i]
      let b = box.get(c)
      if (!b) box.set(c, (b = { a: [1e9, 1e9, 1e9], b: [-1e9, -1e9, -1e9], tris: 0 }))
      for (let k = 0; k < 3; k++) {
        const x = pos.array[i * 3 + k]
        if (x < b.a[k]) b.a[k] = x
        if (x > b.b[k]) b.b[k] = x
      }
    }
    for (let i = 0; i < index.length; i += 3) box.get(comp[index[i]]).tris++
    for (const b of box.values()) b.part = classify(b)

    const out = blank(n, index.length)
    const nm = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld)
    const tan = g.attributes.tangent
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray(out.position, i * 3)
      _v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize().toArray(out.normal, i * 3)
      if (tan) {
        _v.fromBufferAttribute(tan, i).applyMatrix3(nm).normalize()
        out.tangent.set([_v.x, _v.y, _v.z, tan.getW(i)], i * 4)
      }
      out.uv[i * 2] = g.attributes.uv.getX(i)
      out.uv[i * 2 + 1] = g.attributes.uv.getY(i)
      const [bone, surf] = box.get(comp[i]).part
      out.bone[i] = bone
      out.surf[i] = surf
    }
    out.index.set(index)
    return out
  }

  /** Which moving part a piece of the airframe belongs to, from its extent. */
  _airframePart({ a, b, tris }) {
    const side = a[1] > 0 ? 'R' : 'L'
    const y0 = side === 'R' ? a[1] : -b[1]
    const x0 = a[0]
    const x1 = b[0]
    const z0 = a[2]
    const z1 = b[2]
    // The nozzle petals: twenty-eight identical pieces.
    if (tris === 74 && x0 < -56 && x1 < -49.9) return [B.body, SURF.BURNT]
    // The original hook. It hangs a metre behind the point the wires are tested
    // against, so it makes way for one that does not: see _extras().
    if (Math.max(Math.abs(a[1]), Math.abs(b[1])) < 1.0 && x1 < -27 && z0 > 2.4 && z1 < 8) return [B.gone, 0]
    if (y0 > 20 && x1 < -22 && z0 > 1.5) return [B['stab' + side], 0]
    if (y0 > 0.9 && y0 < 1.1 && x1 < -39 && x0 > -50 && z0 > 2.4 && z1 < 3.8) return [B['brakeLow' + side], 0]
    if (y0 > 23 && z1 < -1.7 && x1 < 24 && x0 > -16) {
      if (tris === 47) return [B['flap' + side], 0]
      if (tris === 56 || (tris <= 20 && y0 > 35 && z1 > -2.95 && z1 < -2.3 && x1 > 2)) return [B['slat' + side], 0]
      if (tris === 80 || tris === 16) return [B['spoiler' + side], 0]
      return [B['wing' + side], 0]
    }
    return [B.body, 0]
  }

  _gearPart({ a, b }) {
    const [x0, , z0] = a
    const [x1, , z1] = b
    if (x0 > 55) {
      const y = (a[1] + b[1]) / 2
      if (x0 > 76.5 && Math.abs(y) > 1.9 && z0 > 6) return [B[y > 0 ? 'noseDoorR' : 'noseDoorL'], 0]
      if (x1 < 73 && x0 < 71 && z1 < 11.2) return [B.noseBrace, 0]
      if (x0 > 75 && x1 > 79 && z1 < 9.6) return [B.noseStrut, 0]
      return [B.noseLeg, 0]
    }
    const side = a[1] > 0 ? 'R' : 'L'
    if (x0 > 18.5 || (x1 - x0 > 14 && z1 < 5)) return [B['door' + side], 0]
    if (x1 > 7.5 && z0 > 0 && z1 < 16.5 && x0 > 4) return [B['brace' + side], 0]
    if (z0 > 17 && x1 - x0 > 1.5) return [B['wheel' + side], 0]
    return [B['leg' + side], 0]
  }

  /** Parts the file does not have, or has in the wrong place. */
  _extras() {
    const out = []
    const add = (geo, bone, surf, place) => {
      if (place) geo.applyMatrix4(place)
      out.push(fromGeometry(geo, bone, surf))
    }
    const at = (x, y, z, rx = 0, ry = 0, rz = 0) =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(1, 1, 1),
      )

    // ---- the tailhook --------------------------------------------------
    // Pivot and point come from F14Model, which is what the wires are tested
    // against and the pass is graded on. What you see catch the wire is where
    // the wire is caught.
    const P = HOOK_PIVOT_LOCAL
    const shank = new THREE.CylinderGeometry(0.062, 0.085, 2.5, 14, 20)
    add(shank, B.hook, SURF.STRIPE, at(P.x, P.y - 0.045, P.z + 1.27, Math.PI / 2 + 0.018))
    const knuckle = new THREE.CylinderGeometry(0.15, 0.15, 0.3, 16)
    add(knuckle, B.hook, SURF.STEEL, at(P.x, P.y, P.z, 0, 0, Math.PI / 2))
    // The point itself: a fat claw, open side forward.
    const claw = new THREE.TorusGeometry(0.125, 0.052, 8, 14, Math.PI * 1.15)
    claw.scale(1, 1, 1.9)
    add(claw, B.hook, SURF.STEEL, at(P.x, P.y - 0.03, P.z + 2.6, 0, Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, -Math.PI * 0.72)))
    for (const a of [0, Math.PI * 1.15]) {
      const tip = new THREE.SphereGeometry(0.052, 10, 8)
      tip.translate(Math.cos(a) * 0.125, Math.sin(a) * 0.125, 0)
      tip.scale(1, 1, 1.9)
      add(tip, B.hook, SURF.STEEL, at(P.x, P.y - 0.03, P.z + 2.6, 0, Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, -Math.PI * 0.72)))
    }
    // What it hangs from.
    const bracket = new THREE.BoxGeometry(0.2, 0.42, 0.62, 1, 1, 1)
    add(bracket, B.body, SURF.SKIN, at(P.x, P.y + 0.16, P.z - 0.06))

    // ---- the dorsal speedbrake -----------------------------------------
    const hinge = this.point([-40.2, 0, 0.12])
    const end = this.point([-49.6, 0, 0.95])
    const len = Math.hypot(end.z - hinge.z, end.y - hinge.y)
    const slope = Math.atan2(hinge.y - end.y, end.z - hinge.z)
    const panel = new THREE.BoxGeometry(1.36, 0.035, len, 6, 1, 6)
    panel.translate(0, 0.012, len / 2)
    add(panel, B.brakeTop, SURF.SKIN, at(hinge.x, hinge.y, hinge.z, slope))
    for (const x of [-0.36, 0.36]) {
      const ram = new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8)
      add(ram, B.brakeTop, SURF.STEEL, at(x, hinge.y - 0.44, hinge.z + len * 0.52, 0.25 + slope))
    }
    const well = new THREE.PlaneGeometry(1.28, len * 0.97)
    well.rotateX(-Math.PI / 2)
    well.translate(0, 0.004, len / 2)
    add(well, B.brakeWell, SURF.DARK, at(hinge.x, hinge.y, hinge.z, slope))

    // ---- up the pipe ---------------------------------------------------
    // The petals are a tube with nothing in it, and you can see out of the
    // front of the engine. A liner and a flameholder close it off.
    for (const side of [1, -1]) {
      const c = this.point([-50, 14.5, 4.2], side)
      const liner = new THREE.CylinderGeometry(0.4, 0.44, 1.5, 28, 6, true)
      flip(liner)
      add(liner, B.body, SURF.BURNT, at(c.x, c.y, c.z - 0.62, Math.PI / 2))
      const back = new THREE.CircleGeometry(0.45, 24)
      add(back, B.body, SURF.DARK, at(c.x, c.y, c.z - 1.3))
      for (const r of [0.14, 0.27, 0.38]) {
        add(new THREE.TorusGeometry(r, 0.018, 5, 26), B.body, SURF.BURNT, at(c.x, c.y, c.z - 1.12))
      }
      for (let k = 0; k < 8; k++) {
        const spoke = new THREE.BoxGeometry(0.4, 0.022, 0.05)
        spoke.translate(0.2, 0, 0)
        add(spoke, B.body, SURF.BURNT, at(c.x, c.y, c.z - 1.16, 0, 0, (k * Math.PI) / 4))
      }
      const cone = new THREE.ConeGeometry(0.12, 0.35, 16)
      add(cone, B.body, SURF.BURNT, at(c.x, c.y, c.z - 1.05, Math.PI / 2))
    }
    return out
  }

  /* ------------------------------------------------------------------ */

  /** Drive every hinge from one frame of aircraft state. */
  sync(s) {
    const roll = s.aileronDeg ?? 0
    const swept = clamp((s.sweepDeg - AIRCRAFT.SWEEP_MIN_DEG) / 48, 0, 1)
    const flap = s.flapNorm ?? 0
    const dlc = (s.dlcNorm ?? 0) * 18
    // Spoilers lock out as the wings come back, and the tail takes the roll.
    const spoil = (1 - swept) * 1.5
    this.pose({
      sweepDeg: s.sweepDeg,
      gear: s.gearNorm ?? 0,
      flap: flap * (1 - swept),
      hook: s.hookNorm ?? 0,
      brake: s.speedbrakeNorm ?? 0,
      spoilerR: clamp(Math.max(0, roll) * spoil + dlc, 0, 55),
      spoilerL: clamp(Math.max(0, -roll) * spoil + dlc, 0, 55),
      stabR: (s.elevatorDeg ?? 0) - roll * 0.22 * (0.4 + swept),
      stabL: (s.elevatorDeg ?? 0) + roll * 0.22 * (0.4 + swept),
      onDeck: !!s.weightOnWheels,
      // Height of the hook's pivot over the steel, at the attitude the jet is
      // drawn at.
      deckClearM: s.weightOnWheels
        ? -STANCE.contact.y - (HOOK_PIVOT_LOCAL.z - STANCE.contact.z) * Math.sin((s.pitchDeg ?? 0) * DEG - STANCE.noseDown)
        : 99,
    })
  }

  pose(p) {
    // Nothing moved, nothing to do: most of the pattern the aeroplane is rigid.
    const now = [p.sweepDeg, p.gear, p.flap, p.hook, p.brake, p.spoilerR ?? 0, p.spoilerL ?? 0, p.stabR ?? 0, p.stabL ?? 0, p.deckClearM ?? 99]
    let same = true
    for (let i = 0; i < now.length; i++) {
      const v = Math.round(now[i] * 1e4) / 1e4
      if (this._last[i] !== Math.fround(v)) same = false
      this._last[i] = v
    }
    if (same) return

    const H = this._hinges
    const bones = this.bones
    const M = (name) => bones[B[name]].matrixWorld
    const hinge = (name, angle, parent) => {
      const h = H[name]
      rotateAbout(M(name), h.p, h.axis, angle)
      if (parent) M(name).premultiply(M(parent))
    }
    const show = (name, on) => {
      if (!on) M(name).makeScale(0, 0, 0)
    }

    const sweep = (clamp(p.sweepDeg, 20, 75) - AIRCRAFT.SWEEP_MIN_DEG) * DEG
    for (const [s, k] of [['R', -1], ['L', 1]]) {
      rotateAbout(M('wing' + s), H['wing' + s].p, Y, k * sweep)
      hinge('flap' + s, p.flap * 34 * DEG, 'wing' + s)
      hinge('slat' + s, -p.flap * 15 * DEG, 'wing' + s)
      hinge('spoiler' + s, -(p['spoiler' + s] ?? 0) * DEG, 'wing' + s)
      hinge('stab' + s, (p['stab' + s] ?? 0) * DEG)
      hinge('brakeLow' + s, p.brake * 52 * DEG)
    }

    // ---- hook ---------------------------------------------------------
    // On the deck it is dragged, not driven: the steel stops it.
    let hook = p.hook * HOOK_MAX_ANGLE
    if (p.deckClearM < 6) {
      const reach = (p.deckClearM + H.hook.p.y - 0.12) / 2.72
      hook = Math.min(hook, Math.asin(clamp(reach, 0, 1)))
    }
    this.hookAngle = hook
    hinge('hook', hook)

    // ---- speedbrake ----------------------------------------------------
    hinge('brakeTop', -p.brake * 58 * DEG)
    M('brakeWell').identity()
    show('brakeTop', p.brake > 0.002)
    show('brakeWell', p.brake > 0.002)

    // ---- gear ----------------------------------------------------------
    // Doors for the first fifth of the travel, legs for the rest. The legs fold
    // forward into the glove with the wheel turning flat, as the real ones do.
    const doors = clamp(p.gear / 0.22, 0, 1)
    const leg = ease(clamp((p.gear - 0.16) / 0.84, 0, 1))
    const up = 1 - leg
    const out = p.gear > 0.004
    M('gearShut').identity()
    show('gearShut', !out)
    M('body').identity()
    show('gone', false)

    hinge('noseLeg', -up * 97 * DEG)
    M('noseLeg').elements[13] -= NOSE_OLEO * leg
    // Folds up into the well behind the leg rather than following it.
    hinge('noseBrace', up * 0, null)
    rotateAbout(M('noseBrace'), H.noseBrace.p, X, -Math.min(1, up * 2.2) * 26 * DEG + leg * 0.21)
    stretch(M('noseStrut'), H.noseStrut, H.noseLeg, -up * 97 * DEG, NOSE_OLEO * leg)
    hinge('noseDoorR', -(1 - doors) * 78 * DEG)
    hinge('noseDoorL', (1 - doors) * 78 * DEG)
    for (const [s, k] of [['R', 1], ['L', -1]]) {
      hinge('leg' + s, -up * 92 * DEG)
      hinge('wheel' + s, k * up * 90 * DEG, 'leg' + s)
      stretch(M('brace' + s), H['brace' + s], H['leg' + s], -up * 92 * DEG)
      hinge('door' + s, -k * (1 - doors) * 55 * DEG)
    }
    for (const n of GEAR_BONES) show(n, out)
    // Folded, the nose wheel would sit in the pilot's lap: the well in this
    // model is a painted panel, not a hole.
    show('noseLeg', leg > 0.03)
    show('noseStrut', leg > 0.03)
    show('noseBrace', leg > 0.03)
  }

  /** Where something bolted to a moving part has got to. */
  follow(bone, point, out) {
    return out.copy(point).applyMatrix4(this.bones[B[bone]].matrixWorld)
  }

  /**
   * A frozen copy in some configuration, as plain geometry.
   *
   * For the rest of the air wing: a parked jet does not need a skeleton, and it
   * must not borrow this one or nine Tomcats on the bow would raise their gear
   * when you do. Bits smaller than your hand are left out.
   */
  bake(config, smallest = 0.22) {
    this.pose({ sweepDeg: 68, gear: 1, flap: 0, hook: 0, brake: 0, ...config })
    const g = this.geometry
    const { position, normal, skinIndex, uv, aSurf } = g.attributes
    const count = position.count
    const comp = components(position.array, count, g.index.array, skinIndex.array)
    const lo = new Float32Array(count * 3).fill(1e9)
    const hi = new Float32Array(count * 3).fill(-1e9)
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) {
        const x = position.array[i * 3 + k]
        const c = comp[i] * 3 + k
        if (x < lo[c]) lo[c] = x
        if (x > hi[c]) hi[c] = x
      }
    }
    const keep = new Int32Array(count).fill(-1)
    let n = 0
    for (let i = 0; i < count; i++) {
      const c = comp[i] * 3
      if (Math.hypot(hi[c] - lo[c], hi[c + 1] - lo[c + 1], hi[c + 2] - lo[c + 2]) < smallest) continue
      if (this.bones[skinIndex.array[i * 4]].matrixWorld.elements[0] === 0 && this.bones[skinIndex.array[i * 4]].matrixWorld.elements[5] === 0) continue
      keep[i] = n++
    }
    const pos = new Float32Array(n * 3)
    const nor = new Float32Array(n * 3)
    const uvs = new Float32Array(n * 2)
    const rest = new Float32Array(n * 3)
    const restN = new Float32Array(n * 3)
    const srf = new Uint8Array(n * 4)
    for (let i = 0; i < count; i++) {
      const j = keep[i]
      if (j < 0) continue
      const m = this.bones[skinIndex.array[i * 4]].matrixWorld
      _v.fromBufferAttribute(position, i).toArray(rest, j * 3)
      _v.applyMatrix4(m).toArray(pos, j * 3)
      _v.fromBufferAttribute(normal, i).toArray(restN, j * 3)
      _v.transformDirection(m).toArray(nor, j * 3)
      uvs[j * 2] = uv.array[i * 2]
      uvs[j * 2 + 1] = uv.array[i * 2 + 1]
      srf.set(aSurf.array.subarray(i * 4, i * 4 + 4), j * 4)
    }
    const idx = []
    const ix = g.index.array
    for (let i = 0; i < ix.length; i += 3) {
      const a = keep[ix[i]]
      if (a >= 0) idx.push(a, keep[ix[i + 1]], keep[ix[i + 2]])
    }
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    out.setAttribute('aRest', new THREE.BufferAttribute(rest, 3))
    out.setAttribute('aRestN', new THREE.BufferAttribute(restN, 3))
    out.setAttribute('aSurf', new THREE.BufferAttribute(srf, 4, true))
    out.setIndex(idx)
    out.computeBoundingSphere()
    out.computeBoundingBox()
    this._last.fill(NaN)
    return out
  }

  dispose() {
    this.geometry.dispose()
    this.skeleton.dispose()
  }
}

const GEAR_BONES = [
  'noseLeg', 'noseBrace', 'noseStrut', 'noseDoorR', 'noseDoorL',
  'legR', 'legL', 'wheelR', 'wheelL', 'braceR', 'braceL', 'doorR', 'doorL',
]

/* ===================================================================== *
 *  Small machinery                                                      *
 * ===================================================================== */

const ease = (t) => t * t * (3 - 2 * t)

function rotateAbout(out, p, axis, angle) {
  out.makeRotationAxis(axis, angle)
  _w.copy(p).applyMatrix4(out)
  return out.setPosition(p.x - _w.x, p.y - _w.y, p.z - _w.z)
}

/** A strut with one end fixed and the other riding on a leg that is turning. */
function stretch(out, strut, leg, angle, drop = 0) {
  rotateAbout(_m, leg.p, leg.axis, angle)
  _v.copy(strut.foot).applyMatrix4(_m).sub(strut.top)
  _v.y -= drop
  _w.copy(strut.foot).sub(strut.top)
  const k = _v.length() / _w.length()
  // Scale along its own length, then swing from where it pointed to where it
  // points now.
  _q.setFromUnitVectors(Z, _w.normalize())
  _n.makeRotationFromQuaternion(_q)
  out.copy(_n).scale(_w.set(1, 1, k)).multiply(_n.invert())
  _w.copy(strut.foot).sub(strut.top).normalize()
  _q.setFromUnitVectors(_w, _v.normalize())
  out.premultiply(_n.makeRotationFromQuaternion(_q))
  _w.copy(strut.top).applyMatrix4(out)
  return out.setPosition(strut.top.x - _w.x, strut.top.y - _w.y, strut.top.z - _w.z)
}

const blank = (n, indices) => ({
  n,
  position: new Float32Array(n * 3),
  normal: new Float32Array(n * 3),
  tangent: new Float32Array(n * 4),
  uv: new Float32Array(n * 2),
  bone: new Uint8Array(n),
  surf: new Uint8Array(n),
  index: new Uint32Array(indices),
})

/** The middle of a plain grey patch of the skin texture. */
const PLAIN_UV = [0.89, 0.29]

function fromGeometry(geo, bone, surf) {
  const g = geo
  const n = g.attributes.position.count
  const out = blank(n, g.index.count)
  out.position.set(g.attributes.position.array)
  out.normal.set(g.attributes.normal.array)
  for (let i = 0; i < n; i++) {
    out.tangent[i * 4] = 1
    out.tangent[i * 4 + 3] = 1
    out.uv[i * 2] = PLAIN_UV[0]
    out.uv[i * 2 + 1] = PLAIN_UV[1]
  }
  out.bone.fill(bone)
  out.surf.fill(surf)
  out.index.set(g.index.array)
  geo.dispose()
  return out
}

function flip(geo) {
  const ix = geo.index.array
  for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]
  const n = geo.attributes.normal.array
  for (let i = 0; i < n.length; i++) n[i] = -n[i]
}

function merge(parts) {
  const n = parts.reduce((a, p) => a + p.n, 0)
  const m = parts.reduce((a, p) => a + p.index.length, 0)
  const all = blank(n, m)
  const skin = new Uint8Array(n * 4)
  const weight = new Uint8Array(n * 4)
  const surf = new Uint8Array(n * 4)
  let v = 0
  let i = 0
  for (const p of parts) {
    all.position.set(p.position, v * 3)
    all.normal.set(p.normal, v * 3)
    all.tangent.set(p.tangent, v * 4)
    all.uv.set(p.uv, v * 2)
    for (let k = 0; k < p.n; k++) {
      skin[(v + k) * 4] = p.bone[k]
      weight[(v + k) * 4] = 255
      surf[(v + k) * 4] = 255
      surf[(v + k) * 4 + 1] = p.surf[k] * 32
    }
    for (let k = 0; k < p.index.length; k++) all.index[i + k] = p.index[k] + v
    v += p.n
    i += p.index.length
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(all.position, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(all.normal, 3))
  g.setAttribute('tangent', new THREE.BufferAttribute(all.tangent, 4))
  g.setAttribute('uv', new THREE.BufferAttribute(all.uv, 2))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true))
  g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4, true))
  g.setIndex(new THREE.BufferAttribute(all.index, 1))
  return g
}

/**
 * Which connected piece each vertex belongs to: triangles that share a corner
 * are one piece, and corners count as shared when they are in the same place,
 * because the exporter splits a vertex at every texture seam.
 */
function components(pos, n, index, group) {
  const first = new Map()
  const parent = new Int32Array(n)
  const bits = new Uint32Array(pos.buffer, pos.byteOffset, n * 3)
  for (let i = 0; i < n; i++) {
    const key = `${bits[i * 3]},${bits[i * 3 + 1]},${bits[i * 3 + 2]},${group ? group[i * 4] : 0}`
    const f = first.get(key)
    if (f === undefined) first.set(key, i)
    parent[i] = f === undefined ? i : f
  }
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = root(index[i])
    parent[root(index[i + 1])] = a
    parent[root(index[i + 2])] = a
  }
  const out = new Int32Array(n)
  for (let i = 0; i < n; i++) out[i] = root(i)
  return out
}

/**
 * How much of the sky each vertex can see.
 *
 * The aeroplane is drawn from a few dozen directions into a small depth buffer,
 * on the CPU, and every vertex counts how many of them reach it. That is what
 * puts the darkness between the nacelles, under the gloves and up the intakes,
 * which no light in the scene knows to leave out.
 */
function bakeOcclusion(g, rays) {
  const pos = g.attributes.position.array
  const nor = g.attributes.normal.array
  const surf = g.attributes.aSurf.array
  const bone = g.attributes.skinIndex.array
  const ix = g.index.array
  const n = pos.length / 3
  const N = 168
  const SPAN = 24
  const cell = SPAN / N
  const depth = new Float32Array(N * N)
  const pu = new Float32Array(n)
  const pv = new Float32Array(n)
  const pd = new Float32Array(n)
  const sum = new Float32Array(n)
  const wsum = new Float32Array(n)
  const solid = new Uint8Array(BONES.length).fill(0)
  for (const b of ['body', 'wingR', 'wingL', 'slatR', 'slatL', 'flapR', 'flapL', 'stabR', 'stabL', 'gearShut']) solid[B[b]] = 1

  const d = new THREE.Vector3()
  const u = new THREE.Vector3()
  const v = new THREE.Vector3()
  for (let r = 0; r < rays; r++) {
    const y = 1 - (2 * (r + 0.5)) / rays
    const phi = r * 2.399963
    const s = Math.sqrt(1 - y * y)
    d.set(Math.cos(phi) * s, y, Math.sin(phi) * s)
    u.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize()
    v.crossVectors(d, u)
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3]
      const yy = pos[i * 3 + 1]
      const z = pos[i * 3 + 2] + 1.8
      pu[i] = (x * u.x + yy * u.y + z * u.z) / cell + N / 2
      pv[i] = (x * v.x + yy * v.y + z * v.z) / cell + N / 2
      pd[i] = x * d.x + yy * d.y + z * d.z
    }
    depth.fill(-1e9)
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t]
      if (!solid[bone[a * 4]]) continue
      const b = ix[t + 1]
      const c = ix[t + 2]
      const ax = pu[a], ay = pv[a], bx = pu[b], by = pv[b], cx = pu[c], cy = pv[c]
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(det) < 1e-6) continue
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5))
      const x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5))
      const y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
      if (x1 < x0 || y1 < y0) continue
      const k0x = (by - cy) / det, k0y = (cx - bx) / det
      const k1x = (cy - ay) / det, k1y = (ax - cx) / det
      for (let j = y0; j <= y1; j++) {
        const dy = j + 0.5 - cy
        for (let i = x0; i <= x1; i++) {
          const dx = i + 0.5 - cx
          const w0 = k0x * dx + k0y * dy
          const w1 = k1x * dx + k1y * dy
          if (w0 < 0 || w1 < 0 || w0 + w1 > 1) continue
          const q = w0 * pd[a] + w1 * pd[b] + (1 - w0 - w1) * pd[c]
          const at = j * N + i
          if (q > depth[at]) depth[at] = q
        }
      }
    }
    const lift = 0.1
    for (let i = 0; i < n; i++) {
      const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2]
      const cosine = nx * d.x + ny * d.y + nz * d.z
      if (cosine <= 0.05) continue
      wsum[i] += cosine
      const fu = pu[i] + ((nx * u.x + ny * u.y + nz * u.z) * lift) / cell - 0.5
      const fv = pv[i] + ((nx * v.x + ny * v.y + nz * v.z) * lift) / cell - 0.5
      const iu = Math.floor(fu)
      const iv = Math.floor(fv)
      if (iu < 0 || iv < 0 || iu > N - 2 || iv > N - 2) {
        sum[i] += cosine
        continue
      }
      const du = fu - iu
      const dv = fv - iv
      // Grazing surfaces need the most slack before they shadow themselves.
      const lim = pd[i] + 0.1 + (0.13 * Math.sqrt(1 - cosine * cosine)) / Math.max(cosine, 0.25)
      const o = iv * N + iu
      sum[i] += cosine * (
        (depth[o] < lim ? (1 - du) * (1 - dv) : 0) + (depth[o + 1] < lim ? du * (1 - dv) : 0) +
        (depth[o + N] < lim ? (1 - du) * dv : 0) + (depth[o + N + 1] < lim ? du * dv : 0))
    }
  }
  for (let i = 0; i < n; i++) surf[i * 4] = Math.round(255 * clamp(wsum[i] > 0 ? sum[i] / wsum[i] : 1, 0, 1))
}
