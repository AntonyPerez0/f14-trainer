import * as THREE from 'three'

/**
 * The two people in it.
 *
 * An empty cockpit is the first thing that says "model" from any camera close
 * enough to see in. These are made to be read through a canopy at fifteen
 * metres: helmet, visor, mask and hose, shoulders, arms going somewhere.
 *
 * Colour is per vertex, and its alpha is how rough the surface is, so a matt
 * flight suit and a mirror visor can be one mesh and one draw call.
 */

const SUIT = [0.11, 0.125, 0.07, 0.95]
const VEST = [0.06, 0.068, 0.045, 0.95]
const STRAP = [0.02, 0.022, 0.02, 0.8]
const SHELL = [0.62, 0.62, 0.6, 0.35]
const RED = [0.3, 0.018, 0.02, 0.35]
const VISOR = [0.012, 0.011, 0.013, 0.02]
const MASK = [0.03, 0.034, 0.032, 0.7]
const GLOVE = [0.14, 0.145, 0.1, 0.9]

/** Eye of each seat, aircraft frame. The front one is where the camera sits. */
const SEATS = [
  { name: 'pilot', at: [0, 1.2, -6.93] },
  { name: 'rio', at: [0, 1.27, -5.32] },
]

class Heap {
  constructor() {
    this.pos = []
    this.nor = []
    this.col = []
    this.idx = []
  }

  add(geo, colour, m) {
    if (m) geo.applyMatrix4(m)
    const base = this.pos.length / 3
    this.pos.push(...geo.attributes.position.array)
    this.nor.push(...geo.attributes.normal.array)
    for (let i = 0; i < geo.attributes.position.count; i++) this.col.push(...colour)
    for (const i of geo.index.array) this.idx.push(i + base)
    geo.dispose()
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4))
    g.setIndex(this.idx)
    return g
  }
}

const at = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  )

/** A limb: a tapered tube from one joint to the next. */
function limb(heap, a, b, r0, r1, colour) {
  const p = new THREE.Vector3(...a)
  const q = new THREE.Vector3(...b)
  const d = q.clone().sub(p)
  const g = new THREE.CapsuleGeometry(1, d.length() / ((r0 + r1) / 2), 3, 9)
  const m = new THREE.Matrix4().compose(
    p.clone().add(q).multiplyScalar(0.5),
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
    new THREE.Vector3((r0 + r1) / 2, (r0 + r1) / 2, (r0 + r1) / 2),
  )
  heap.add(g, colour, m)
}

/** Origin at the base of the skull, so that turning it looks like a neck. */
function headGeometry() {
  const h = new Heap()
  // Shell, with the brow cut away by the visor in front of it.
  h.add(new THREE.SphereGeometry(0.139, 22, 16), SHELL, at(0, 0.1, 0.012, 0, 0, 0, 0.95, 1.02, 1.1))
  h.add(new THREE.SphereGeometry(0.1405, 22, 5, 0, Math.PI * 2, 0, 0.62), RED, at(0, 0.102, 0.014, 0.1, 0, 0, 0.95, 1.02, 1.1))
  // Ear cups.
  for (const s of [1, -1]) h.add(new THREE.SphereGeometry(0.058, 12, 8), SHELL, at(s * 0.118, 0.045, 0.02, 0, 0, 0, 0.55, 1.1, 1))
  // Visor: a slice of a slightly larger sphere.
  h.add(new THREE.SphereGeometry(0.146, 22, 9, Math.PI * 1.07, Math.PI * 0.86, 1.12, 0.86), VISOR, at(0, 0.105, 0.006, 0, 0, 0, 0.95, 1.02, 1.09))
  h.add(new THREE.BoxGeometry(0.2, 0.026, 0.05), SHELL, at(0, 0.166, -0.115, -0.5))
  // Mask and the hose off it.
  h.add(new THREE.CylinderGeometry(0.036, 0.055, 0.09, 12), MASK, at(0, 0.02, -0.142, -1.25))
  h.add(new THREE.SphereGeometry(0.056, 12, 8), MASK, at(0, 0.028, -0.112, 0, 0, 0, 1, 1.05, 0.9))
  const hose = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.01, 0.005, -0.17), new THREE.Vector3(0.05, -0.08, -0.2), new THREE.Vector3(0.1, -0.2, -0.13), new THREE.Vector3(0.12, -0.32, -0.04),
  ])
  h.add(new THREE.TubeGeometry(hose, 12, 0.019, 7), MASK)
  h.add(new THREE.CylinderGeometry(0.062, 0.07, 0.12, 12), SUIT, at(0, -0.05, 0.03))
  return h.build()
}

function bodyGeometry(pilot) {
  const h = new Heap()
  h.add(new THREE.CapsuleGeometry(0.17, 0.26, 5, 14), SUIT, at(0, -0.36, 0.06, 0.12, 0, 0, 1.12, 1, 0.74))
  h.add(new THREE.CapsuleGeometry(0.172, 0.16, 5, 14), VEST, at(0, -0.33, 0.035, 0.12, 0, 0, 1.08, 1, 0.8))
  // Shoulders and harness.
  h.add(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10), SUIT, at(0, -0.17, 0.06, 0, 0, Math.PI / 2))
  for (const s of [1, -1]) {
    h.add(new THREE.BoxGeometry(0.045, 0.34, 0.02), STRAP, at(s * 0.085, -0.28, -0.115, 0.14, 0, s * 0.1))
    h.add(new THREE.BoxGeometry(0.05, 0.03, 0.05), STRAP, at(s * 0.095, -0.21, -0.11))
    h.add(new THREE.BoxGeometry(0.1, 0.13, 0.07), VEST, at(s * 0.09, -0.42, -0.13, 0.1))
  }
  // Left hand on the throttles, right on the stick; the RIO has both on his
  // side consoles and the hand controller.
  const hands = pilot
    ? [[-0.34, -0.47, -0.24], [0.06, -0.5, -0.34]]
    : [[-0.3, -0.46, -0.28], [0.08, -0.44, -0.36]]
  const elbows = [[-0.34, -0.44, 0.06], [0.33, -0.43, 0.02]]
  for (const i of [0, 1]) {
    const s = i ? 1 : -1
    limb(h, [s * 0.215, -0.19, 0.06], elbows[i], 0.066, 0.056, SUIT)
    limb(h, elbows[i], hands[i], 0.054, 0.042, SUIT)
    h.add(new THREE.SphereGeometry(0.048, 10, 8), GLOVE, at(...hands[i], 0, 0, 0, 1, 0.8, 1.25))
    limb(h, [s * 0.1, -0.62, 0.0], [s * 0.17, -0.56, -0.46], 0.09, 0.075, SUIT)
  }
  return h.build()
}

export class Aircrew {
  constructor() {
    this.group = new THREE.Group()
    this.group.name = 'aircrew'
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })
    this.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vColor.a, 0.04, 1.0);')
    }
    this.material.customProgramCacheKey = () => 'aircrew'
    const head = headGeometry()
    const bodies = [bodyGeometry(true), bodyGeometry(false)]
    this._geometries = [head, ...bodies]
    this.seats = SEATS.map(({ name, at: p }, i) => {
      const seat = new THREE.Group()
      seat.name = name
      seat.position.set(...p)
      const body = new THREE.Mesh(bodies[i], this.material)
      const neck = new THREE.Mesh(head, this.material)
      neck.position.set(0, -0.075, 0.03)
      neck.rotation.order = 'YXZ'
      for (const m of [body, neck]) {
        m.castShadow = true
        m.receiveShadow = true
      }
      seat.add(body, neck)
      this.group.add(seat)
      return { seat, neck, phase: i * 7.3 }
    })
    this._t = 0
  }

  /**
   * @param {object} s  aircraft state
   * @param {number} dt
   * @param {boolean} inside  the camera is where the pilot's head is
   */
  update(s, dt, inside) {
    this.seats[0].seat.visible = !inside
    this._t += dt
    // In a turn you look at where you are going, and in a carrier pattern that
    // is always over your left shoulder.
    const into = Math.max(-1, Math.min(1, (s.rollDeg ?? 0) / 45))
    for (const { neck, phase } of this.seats) {
      const t = this._t + phase
      const scan = Math.sin(t * 0.31) * Math.sin(t * 0.83 + 1.7) * 0.4
      const yaw = -into * 0.8 + scan * (1 - Math.abs(into) * 0.7)
      const k = Math.min(1, dt * 3)
      neck.rotation.y += (yaw - neck.rotation.y) * k
      neck.rotation.x += (0.04 + Math.abs(into) * 0.12 + Math.sin(t * 0.47) * 0.05 - neck.rotation.x) * k
      neck.rotation.z += (-into * 0.12 - neck.rotation.z) * k
    }
  }

  dispose() {
    for (const g of this._geometries) g.dispose()
    this.material.dispose()
  }
}
