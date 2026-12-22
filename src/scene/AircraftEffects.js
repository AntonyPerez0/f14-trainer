import * as THREE from 'three'

import { aoaLamps } from '../cockpit/indexer.js'
import { AIRCRAFT } from '../config/constants.js'
import { clamp, damp } from '../util/units.js'
import { HOOK_POINT } from './AirframeRig.js'
import { HAZE_GLSL } from './Atmosphere.js'

/**
 * What an aeroplane does to the air, and what it lights up.
 *
 * Six things, six draw calls at the very most, and only the ones that are
 * happening are drawn at all:
 *
 *   vapour     the white that comes off the gloves and wing tops when the
 *              Tomcat is pulled into the break
 *   vortices   two threads off the wingtips, same cause
 *   burners    flame, only with the throttles through the gate
 *   lamps      position lights, beacon, the approach light on the nose gear
 *   puffs      everything left behind in the air: exhaust smoke, tyre smoke,
 *              and the sparks a steel hook strikes off a steel deck
 *
 * None of it is simulation. All of it is driven by numbers the trainer already
 * has, so it says something true: vapour means G, the colour of the light on
 * the nose gear means angle of attack.
 */

const NOISE = /* glsl */ `
  float eHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float eNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(eHash(i), eHash(i + vec2(1, 0)), f.x), mix(eHash(i + vec2(0, 1)), eHash(i + vec2(1, 1)), f.x), f.y);
  }
  float eFbm(vec2 p) {
    return eNoise(p) * 0.5 + eNoise(p * 2.1 + 5.3) * 0.28 + eNoise(p * 4.3 + 11.7) * 0.15 + eNoise(p * 8.7 + 2.1) * 0.07;
  }
`

const FINISH = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`

/* ===================================================================== *
 *  Vapour                                                               *
 * ===================================================================== */

/**
 * Soft cards that are born along the leading edges and carried back over the
 * wing, living about a third of a second each. There is no state: where a card
 * is, is a function of the time and its own number.
 */
const VAPOUR_VERT = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uPull;
  uniform float uSweep;
  varying vec2 vUv;
  varying vec2 vRnd;
  varying float vAlpha;
  varying float vLift;
  void main() {
    float side = aSeed.x < 0.5 ? -1.0 : 1.0;
    float span = fract(aSeed.x * 2.0);
    float life = fract(uTime * (2.3 + aSeed.w) + aSeed.z);
    float gen = floor(uTime * (2.3 + aSeed.w) + aSeed.z);
    float r = fract(sin(gen * 12.9898 + aSeed.y * 78.233) * 43758.5453);
    span = fract(span + r * 0.37);
    // Two thirds of it is over the gloves and the fuselage shoulders, where a
    // Tomcat makes most of its lift at this end of the speed range.
    bool glove = aSeed.w < 0.42;
    vec3 a, b;
    float chord;
    if (glove) {
      a = vec3(1.35, 0.72, -3.5);
      b = vec3(3.15, 0.66, -0.9);
      chord = 3.9;
    } else {
      a = vec3(3.2, 0.66, -0.75);
      b = vec3(8.9, 0.6, 1.4);
      chord = mix(3.5, 1.5, span);
    }
    vec3 p = mix(a, b, span);
    if (!glove) {
      // Out along the wing wherever the wing happens to be.
      vec2 d = p.xz - vec2(2.64, -0.29);
      float c = cos(uSweep), s = sin(uSweep);
      p.xz = vec2(2.64, -0.29) + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    }
    p.z += life * chord + (aSeed.y - 0.5) * 0.5;
    p.y += life * (glove ? 0.26 : 0.16) + (r - 0.3) * 0.1;
    p.x *= side;
    float size = mix(0.5, glove ? 1.5 : 1.05, life) * (0.75 + aSeed.y * 0.5);
    float in01 = smoothstep(0.0, 0.16, life) * (1.0 - smoothstep(0.35, 1.0, life));
    // Not a steady sheet: it breathes, in patches.
    float gust = 0.45 + 0.55 * sin(uTime * 9.0 + span * 7.0 + side * 1.3) * sin(uTime * 5.3 + span * 3.0);
    float onset = glove ? 0.0 : mix(0.15, 0.55, span);
    vAlpha = in01 * smoothstep(onset, onset + 0.4, uPull) * mix(1.0, gust, 0.5) * (glove ? 1.0 : 0.72 - span * 0.25);
    vRnd = vec2(aSeed.z * 31.0 + gen, r * 17.0);
    vUv = position.xy;
    vLift = position.y;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // Drawn out along the airflow: the card lies along the flight direction as
    // it appears on the screen.
    vec3 flow = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
    vec2 dir = length(flow.xy) > 0.05 ? normalize(flow.xy) : vec2(1.0, 0.0);
    float stretchK = 1.0 + 1.1 * length(flow.xy);
    vec2 o = dir * position.x * size * stretchK + vec2(-dir.y, dir.x) * position.y * size * 0.46;
    mv.xy += o;
    gl_Position = vAlpha < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  }
`

const VAPOUR_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vRnd;
  varying float vAlpha;
  varying float vLift;
  uniform vec3 uSunColor;
  uniform float uDensity;
  ${NOISE}
  void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0) discard;
    float n = eFbm(vUv * vec2(1.3, 2.6) + vRnd);
    float a = (1.0 - r2) * smoothstep(0.24, 0.85, n + (1.0 - r2) * 0.32) * vAlpha * uDensity;
    vec3 col = uSunColor * 0.2 + vec3(0.2, 0.24, 0.3);
    col *= 0.86 + 0.2 * vLift + 0.16 * n;
    gl_FragColor = vec4(col, a);
    ${FINISH}
  }
`

/* ===================================================================== *
 *  Wingtip vortices                                                     *
 * ===================================================================== */

const VORTEX_VERT = /* glsl */ `
  uniform vec3 uTipR;
  uniform vec3 uTipL;
  uniform vec3 uFlow;
  uniform vec3 uBend;
  varying float vS;
  varying float vX;
  void main() {
    // position.x: across, -1 to 1. position.y: how far back, 0 to 1.
    // position.z: which wing.
    float s = position.y;
    vec3 tip = position.z > 0.5 ? uTipR : uTipL;
    float d = s * 30.0;
    vec3 p = tip + uFlow * d + uBend * d * d;
    p += vec3(sin(d * 1.7 + position.z), cos(d * 1.9), 0.0) * 0.0025 * d;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec3 along = (modelViewMatrix * vec4(uFlow, 0.0)).xyz;
    vec2 across = normalize(vec2(-along.y, along.x) + 1e-5);
    // Never thinner than a pixel or so, or it crawls.
    float w = max(0.028 + s * 0.11, -mv.z * 0.0011);
    mv.xy += across * position.x * w;
    vS = s;
    vX = position.x;
    gl_Position = projectionMatrix * mv;
  }
`

const VORTEX_FRAG = /* glsl */ `
  varying float vS;
  varying float vX;
  uniform float uTime;
  uniform float uPull;
  uniform vec3 uSunColor;
  ${NOISE}
  void main() {
    float core = 1.0 - vX * vX;
    float n = eNoise(vec2(vS * 26.0 - uTime * 24.0, 3.0));
    float a = core * core * smoothstep(0.0, 0.02, vS) * pow(1.0 - vS, 1.6) * (0.5 + 0.6 * n) * uPull * 0.55;
    gl_FragColor = vec4(uSunColor * 0.2 + vec3(0.22, 0.25, 0.3), a);
    ${FINISH}
  }
`

/* ===================================================================== *
 *  Afterburners                                                         *
 * ===================================================================== */

const FLAME_VERT = /* glsl */ `
  varying vec3 vP;
  varying vec3 vN;
  varying vec3 vV;
  uniform float uBurn;
  uniform float uTime;
  void main() {
    vec3 p = position;
    float t = p.z / 6.0;
    p.z *= 0.55 + 0.45 * uBurn;
    float wob = sin(uTime * 61.0 + t * 21.0) * 0.5 + sin(uTime * 97.0 + t * 33.0) * 0.5;
    p.xy *= 1.0 + wob * 0.05 * t;
    // uv.x carries which engine, as -1 or 1.
    vec3 q = p + vec3(uv.x * 1.446, -0.22, 6.28);
    vP = vec3(uv.y, t, uv.x);
    vN = normalMatrix * normal;
    vec4 mv = modelViewMatrix * vec4(q, 1.0);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const FLAME_FRAG = /* glsl */ `
  varying vec3 vP;
  varying vec3 vN;
  varying vec3 vV;
  uniform float uBurn;
  uniform float uTime;
  ${NOISE}
  void main() {
    float t = vP.y;
    float inner = vP.x;
    float face = abs(dot(normalize(vN), normalize(vV)));
    // Looking through a cone of glowing gas: thickest across the middle.
    float thick = pow(face, inner > 0.5 ? 1.2 : 2.0);
    float n = eNoise(vec2(t * 9.0 - uTime * 26.0, vP.z * 7.0)) * 0.6 + eNoise(vec2(t * 23.0 - uTime * 55.0, 2.0)) * 0.4;
    // Shock diamonds: fixed in the plume, brightest close in.
    float d = abs(fract(t * 6.0 + 0.12) - 0.5) * 2.0;
    float diamond = pow(1.0 - d, 3.0) * exp(-t * 2.6);
    vec3 cool = vec3(0.32, 0.16, 0.42), warm = vec3(1.0, 0.38, 0.1), hot = vec3(1.0, 0.72, 0.42);
    vec3 col = mix(warm, cool, smoothstep(0.1, 0.75, t));
    float fall = pow(1.0 - t, 1.7);
    vec3 e;
    if (inner > 0.5) e = hot * (0.22 * fall + diamond * 3.4) * thick;
    else e = col * fall * thick * (0.45 + 0.6 * n) * 0.55;
    e *= (smoothstep(0.0, 0.03, t) * 0.75 + 0.25) * (1.0 - smoothstep(0.6, 0.97, t));
    gl_FragColor = vec4(e * uBurn * 1.5, 1.0);
    ${FINISH}
  }
`

/* ===================================================================== *
 *  Lamps                                                                *
 * ===================================================================== */

const LAMP_VERT = /* glsl */ `
  attribute vec3 aAt;
  attribute vec4 aGlow;
  attribute float aSize;
  varying vec2 vUv;
  varying vec3 vC;
  void main() {
    vUv = position.xy;
    vec4 mv = modelViewMatrix * vec4(aAt, 1.0);
    float dist = length(mv.xyz);
    // A lamp is a point. Close up it has a size; far off it has a brightness,
    // and it stops shrinking at a pixel or two and dims instead.
    float s = max(aSize, dist * 0.0022);
    vC = aGlow.rgb * aGlow.a * min(1.0, pow(aSize / s, 1.2) * 1.6);
    mv.xyz *= 1.0 - min(0.25, dist * 0.2) / dist;
    mv.xy += position.xy * s;
    gl_Position = aGlow.a < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  }
`

const LAMP_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vC;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float core = 1.0 - smoothstep(0.1, 0.24, r);
    float halo = pow(1.0 - r, 3.0) * 0.32;
    vec3 col = vC * (core * 5.0 + halo * 1.6) + vec3(core) * dot(vC, vec3(0.6));
    gl_FragColor = vec4(col, 1.0);
    ${FINISH}
  }
`

/* ===================================================================== *
 *  Puffs                                                                *
 * ===================================================================== */

const PUFF_VERT = /* glsl */ `
  attribute vec3 iAt;
  attribute vec3 iVel;
  attribute vec4 iLife;   // born, how long, first size, last size
  attribute vec4 iLook;   // colour, density
  attribute vec2 iKind;   // 0 smoke, -1 smoke lying on a deck, 1 spark; stretch in metres
  uniform float uNow;
  uniform vec3 uOrigin;
  varying vec2 vUv;
  varying vec4 vLook;
  varying float vAge;
  varying float vKind;
  varying float vSeed;
  varying float vFloor;
  varying vec3 vRay;
  void main() {
    float age = (uNow - iLife.x) / iLife.y;
    float t = uNow - iLife.x;
    vec3 p = iAt - uOrigin;
    vec3 v = iVel;
    if (iKind.x > 0.5) { p += v * t; p.y -= 4.9 * t * t; v.y -= 9.8 * t; p.y = max(p.y, iAt.y - uOrigin.y - 0.12); }
    else p += v * (1.0 - exp(-t * 1.8)) / 1.8;
    float size = mix(iLife.z, iLife.w, sqrt(clamp(age, 0.0, 1.0)));
    vec4 mv = viewMatrix * vec4(p + uOrigin, 1.0);
    vec3 axis = (viewMatrix * vec4(iKind.x > 0.5 ? normalize(v) : normalize(iVel + 1e-5), 0.0)).xyz;
    float flat2 = length(axis.xy);
    vec2 dir = flat2 > 0.02 ? axis.xy / flat2 : vec2(1.0, 0.0);
    float len = size + iKind.y * flat2 * 0.5;
    vec2 o = dir * position.x * len + vec2(-dir.y, dir.x) * position.y * size;
    mv.xy += o;
    // A card standing in a deck is sliced off by it in a dead straight line, so
    // the smoke thins out to nothing just above where that would happen.
    float over = p.y + uOrigin.y + dot(viewMatrix[1].xy, o) - iAt.y + 0.25;
    vFloor = iKind.x < -0.5 ? over / (0.7 * size) : 1.0;
    vUv = position.xy;
    vLook = iLook;
    vAge = age;
    vKind = iKind.x;
    vSeed = fract(iLife.x * 7.13 + iAt.x * 0.37);
    vRay = p + uOrigin - cameraPosition;
    bool dead = age < 0.0 || age >= 1.0;
    gl_Position = dead ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  }
`

const PUFF_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vLook;
  varying float vAge;
  varying float vKind;
  varying float vSeed;
  varying float vFloor;
  varying vec3 vRay;
  uniform vec3 uSunColor;
  ${NOISE}
  ${HAZE_GLSL}
  void main() {
    float r2 = dot(vUv, vUv);
    if (vKind > 0.5) {
      float a = (1.0 - vUv.x * vUv.x) * (1.0 - vUv.y * vUv.y);
      gl_FragColor = vec4(mix(vec3(1.0, 0.22, 0.04), vec3(1.0, 0.72, 0.35), 1.0 - vAge) * a * a * (1.0 - vAge) * 9.0, 0.0);
    } else {
      if (r2 > 1.0) discard;
      float n = eFbm(vUv * 1.7 + vSeed * 40.0 + vec2(0.0, vAge * 0.6));
      // Near the lens a puff is a curtain; let it part instead.
      float near = smoothstep(1.5, 8.0, length(vRay));
      float a = (1.0 - r2) * (1.0 - r2) * smoothstep(-0.05, 0.95, n + 0.25) * 1.35 * vLook.a
              * smoothstep(0.0, 0.05, vAge) * pow(1.0 - vAge, 1.4) * near * smoothstep(0.0, 1.0, vFloor);
      vec3 lit = vLook.rgb * (uSunColor * 0.22 + vec3(0.22, 0.26, 0.32)) * (0.85 + 0.25 * vUv.y);
      float d = length(vRay);
      lit = applyAerial(lit, vRay / max(d, 0.001), d);
      gl_FragColor = vec4(lit, a);
    }
    ${FINISH}
    // After the curve, not before it: where there is no post pipeline this is
    // the screen, and a tone-mapped product is not the product of the two.
    if (vKind < 0.5) gl_FragColor.rgb *= gl_FragColor.a;
  }
`

const quad = () => {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

/** Which lamp is which, in the order they are laid out in the buffers. */
const LAMPS = ['green', 'red', 'tail', 'beaconTop', 'beaconLow', 'aoa']

const _p = new THREE.Vector3()
const _q = new THREE.Vector3()
const _r = new THREE.Vector3()

export class AircraftEffects {
  /**
   * @param {object} o
   * @param {THREE.Scene} o.scene
   * @param {THREE.Object3D} o.aircraft  the group that carries the aeroplane
   * @param {import('./AirframeRig.js').AirframeRig|null} o.rig
   * @param {{value:THREE.Vector4}|null} o.heat  how hot the pipes are, to the skin
   * @param {import('./Atmosphere.js').Atmosphere} o.atmosphere
   * @param {object} [o.quality]
   */
  constructor({ scene, aircraft, rig = null, heat = null, atmosphere, quality = {} }) {
    this.scene = scene
    this.aircraft = aircraft
    this.rig = rig
    this.heat = heat
    this.low = quality.post === false
    const sun = atmosphere.uniforms.uSunColor
    this.time = 0
    /** The puffs' own clock. It stops when the world does; the lamps' does not. */
    this._airTime = 0
    this._pull = 0
    this._burn = 0
    this._puffDue = 0
    this._wasFlying = true
    this._tyres = 0
    this._ownsGeometry = []
    this._materials = []

    const material = (o2) => {
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, ...o2 })
      this._materials.push(m)
      return m
    }
    const mesh = (geo, mat, parent, order) => {
      const m = new THREE.Mesh(geo, mat)
      m.frustumCulled = false
      m.renderOrder = order
      m.visible = false
      parent.add(m)
      this._ownsGeometry.push(geo)
      return m
    }

    // ---- vapour ----------------------------------------------------------
    const cards = this.low ? 70 : 190
    const vg = quad()
    const seed = new Float32Array(cards * 4)
    let s = 1
    const rand = () => {
      s = (s * 16807) % 2147483647
      return s / 2147483647
    }
    for (let i = 0; i < seed.length; i++) seed[i] = rand()
    vg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4))
    vg.instanceCount = cards
    this.vapour = mesh(vg, material({
      vertexShader: VAPOUR_VERT,
      fragmentShader: VAPOUR_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPull: { value: 0 },
        uSweep: { value: 0 },
        uDensity: { value: this.low ? 0.34 : 0.2 },
        uSunColor: sun,
      },
    }), aircraft, 20)
    this.vapour.name = 'vapour'

    // ---- vortices ----------------------------------------------------------
    const n = 40
    const pos = []
    const ix = []
    for (const which of [0, 1]) {
      for (let i = 0; i <= n; i++) {
        // Closer together near the wing, where the bending is.
        const t = (i / n) ** 1.5
        const base = pos.length / 3
        pos.push(-1, t, which, 1, t, which)
        if (i < n) ix.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
      }
    }
    const rg = new THREE.BufferGeometry()
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    rg.setIndex(ix)
    this.vortex = mesh(rg, material({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.vapour.material.uniforms.uTime,
        uPull: { value: 0 },
        uTipR: { value: new THREE.Vector3() },
        uTipL: { value: new THREE.Vector3() },
        uFlow: { value: new THREE.Vector3(0, 0, 1) },
        uBend: { value: new THREE.Vector3() },
        uSunColor: sun,
      },
    }), aircraft, 19)
    this.vortex.name = 'vortices'

    // ---- burners -----------------------------------------------------------
    this.flame = mesh(flameGeometry(), material({
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.vapour.material.uniforms.uTime, uBurn: { value: 0 } },
    }), aircraft, 18)
    this.flame.name = 'afterburners'

    // ---- lamps -------------------------------------------------------------
    const lg = quad()
    this._lampAt = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS.length * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this._lampGlow = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS.length * 4), 4).setUsage(THREE.DynamicDrawUsage)
    lg.setAttribute('aAt', this._lampAt)
    lg.setAttribute('aGlow', this._lampGlow)
    lg.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array([0.2, 0.2, 0.13, 0.36, 0.36, 0.24]), 1))
    lg.instanceCount = LAMPS.length
    this.lamps = mesh(lg, material({
      vertexShader: LAMP_VERT,
      fragmentShader: LAMP_FRAG,
      blending: THREE.AdditiveBlending,
      uniforms: {},
    }), aircraft, 21)
    this.lamps.name = 'lamps'
    const at = (p, side = 1) => (rig ? rig.point(p, side) : new THREE.Vector3(p[1] * side, -p[2], -p[0]).multiplyScalar(0.1))
    this._tipR = at([-4.6, 95.6, -3.3], 1)
    this._tipL = at([-4.6, 95.6, -3.3], -1)
    this._trailR = at([-14.4, 97.6, -3.3], 1)
    this._trailL = at([-14.4, 97.6, -3.3], -1)
    this._aoaAt = at([76.4, 0, 9.8])
    at([-63.1, 1, 1.1]).toArray(this._lampAt.array, 2 * 3)
    at([-55, 15.9, -28.9], -1).toArray(this._lampAt.array, 3 * 3)
    at([33, 0, 6.2]).toArray(this._lampAt.array, 4 * 3)

    // ---- puffs ---------------------------------------------------------------
    const max = this.low ? 110 : 300
    const pg = quad()
    this._puff = { next: 0, max, lastDeath: -1, dirtyFrom: -1, dirtyTo: -1 }
    const dyn = (k) => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage)
    this._pa = { iAt: dyn(3), iVel: dyn(3), iLife: dyn(4), iLook: dyn(4), iKind: dyn(2) }
    for (const [k, a] of Object.entries(this._pa)) pg.setAttribute(k, a)
    this._pa.iLife.array.fill(-1e6)
    pg.instanceCount = max
    this.puffs = mesh(pg, material({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      // Premultiplied: smoke covers what is behind it, sparks only add to it,
      // and one draw call does both.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uNow: { value: 0 }, uOrigin: { value: new THREE.Vector3() }, uSunColor: sun },
    }), scene, 17)
    this.puffs.name = 'puffs'
    this._pipeR = at([-57, 14.5, 4.2], 1)
    this._pipeL = at([-57, 14.5, 4.2], -1)
    this._wheelR = at([4, 24.9, 27.0], 1)
    this._wheelL = at([4, 24.9, 27.0], -1)
    this._last = new THREE.Vector3()
    this._shipVel = new THREE.Vector3()
  }

  /** @returns {void} leaves one puff in the air */
  _emit(at, vel, { life, from, to, colour, density, kind = 0, stretch = 0 }) {
    const p = this._puff
    const i = p.next
    p.next = (i + 1) % p.max
    const a = this._pa
    at.toArray(a.iAt.array, i * 3)
    vel.toArray(a.iVel.array, i * 3)
    a.iLife.array[i * 4] = this._airTime
    a.iLife.array[i * 4 + 1] = life
    a.iLife.array[i * 4 + 2] = from
    a.iLife.array[i * 4 + 3] = to
    a.iLook.array[i * 4] = colour
    a.iLook.array[i * 4 + 1] = colour * 0.98
    a.iLook.array[i * 4 + 2] = colour * 0.95
    a.iLook.array[i * 4 + 3] = density
    a.iKind.array[i * 2] = kind
    a.iKind.array[i * 2 + 1] = stretch
    p.lastDeath = Math.max(p.lastDeath, this._airTime + life)
    p.dirty = true
  }

  /**
   * @param {object} o
   * @param {import('../rails/RailsFlight.js').RailState} o.state
   * @param {number} o.dt
   * @param {boolean} o.inside  the camera is in the front seat
   * @param {THREE.Vector3} [o.shipVelocity]
   */
  update({ state: s, dt, worldDt = dt, inside, shipVelocity }) {
    this.time += dt
    this._airTime += worldDt
    const t = this.time
    const flying = !s.weightOnWheels

    // ---- vapour ------------------------------------------------------------
    // Starts a little above one and a half G and is all there at two, which is
    // what the break pulls here. A sixty-degree bank is a gentle break by fleet
    // standards; the day is a humid one.
    const pull = flying ? clamp(((s.nz ?? 1) - 1.45) / 0.5, 0, 1) * clamp((s.ktas - 170) / 90, 0, 1) : 0
    this._pull = damp(this._pull, pull, pull > this._pull ? 2.6 : 3.4, dt)
    const vapour = this._pull > 0.015
    this.vapour.visible = vapour
    this.vortex.visible = vapour
    this.vapour.material.uniforms.uTime.value = t % 1000
    const sweep = ((s.sweepDeg ?? 20) - AIRCRAFT.SWEEP_MIN_DEG) * (Math.PI / 180)

    const tips = this._lampAt.array
    const follow = (bone, from, to) => (this.rig ? this.rig.follow(bone, from, to) : to.copy(from))
    if (vapour) {
      this.vapour.material.uniforms.uPull.value = this._pull
      this.vapour.material.uniforms.uSweep.value = sweep
      const u = this.vortex.material.uniforms
      u.uPull.value = this._pull
      follow('wingR', this._trailR, u.uTipR.value)
      follow('wingL', this._trailL, u.uTipL.value)
      // The air leaves along the flight path, not along the fuselage, and the
      // aeroplane is turning away from where it was: in its own frame the
      // trail curls down toward its belly.
      const a = (s.alphaDeg ?? 0) * (Math.PI / 180)
      u.uFlow.value.set(0, Math.sin(a), Math.cos(a))
      const v = Math.max(s.ktas * 0.5144, 60)
      u.uBend.value.set(0, (-(s.nz ?? 1) * 9.81) / (2 * v * v), 0)
    }

    // ---- burners -----------------------------------------------------------
    const throttle = s.throttleNorm ?? 0
    const lit = throttle > 0.98 ? 1 : 0
    this._burn = damp(this._burn, lit, lit ? 7 : 10, dt)
    this.flame.visible = this._burn > 0.02
    this.flame.material.uniforms.uBurn.value = this._burn
    if (this.heat) {
      this.heat.value.x = clamp((throttle - 0.55) / 0.45, 0, 1) ** 2 * 0.5
      this.heat.value.y = this._burn * (0.92 + 0.08 * Math.sin(t * 71))
    }

    // ---- lamps ---------------------------------------------------------------
    this.lamps.visible = !inside
    if (!inside) {
      follow('wingR', this._tipR, _p).toArray(tips, 0)
      follow('wingL', this._tipL, _p).toArray(tips, 3)
      follow('noseLeg', this._aoaAt, _p).toArray(tips, 15)
      const g = this._lampGlow.array
      const set = (i, r, gg, b, k) => {
        g[i * 4] = r
        g[i * 4 + 1] = gg
        g[i * 4 + 2] = b
        g[i * 4 + 3] = k
      }
      set(0, 0.06, 1, 0.42, 0.5)
      set(1, 1, 0.05, 0.03, 0.55)
      set(2, 1, 0.95, 0.85, 0.35)
      // Two beacons, half a beat apart, off as they are chocked.
      const beat = (o) => Math.exp(-(((t * 1.15 + o) % 1) * 11))
      set(3, 1, 0.04, 0.02, beat(0) * 1.6)
      set(4, 1, 0.04, 0.02, beat(0.5) * 1.6)
      // The approach light. Green for slow, amber for on speed, red for fast:
      // the same thresholds as the indexer in front of the pilot, turned round
      // for the LSO. It needs the gear down, like the real one, and it flashes
      // at him if the hook is not down with it.
      const { light } = aoaLamps(s.aoaUnits ?? 15)
      const hook = (s.hookNorm ?? 1) > 0.98 || t % 0.7 < 0.42
      const on = (s.gearNorm ?? 0) > 0.98 && flying && hook ? 1 : 0
      if (light === 'amber') set(5, 1, 0.52, 0.06, on)
      else if (light === 'green') set(5, 0.05, 1, 0.3, on)
      else set(5, 1, 0.05, 0.03, on)
      this._lampAt.needsUpdate = true
      this._lampGlow.needsUpdate = true
    }

    this._leaveBehind(s, worldDt, flying, shipVelocity)
  }

  _leaveBehind(s, dt, flying, shipVelocity) {
    const g = this.aircraft
    g.updateMatrixWorld()
    const M = g.matrixWorld
    const v = _q.copy(s.velocity ?? _q.set(0, 0, 0))
    const speed = v.length()
    if (shipVelocity) this._shipVel.copy(shipVelocity)

    // The jet has been picked up and put down somewhere else.
    if (this._last.distanceToSquared(g.position) > 250 * 250) {
      this._pa.iLife.array.fill(-1e6)
      this._puff.dirty = true
      this._wasFlying = flying
      this._tyres = 0
    }
    this._last.copy(g.position)

    // ---- exhaust ---------------------------------------------------------
    // A Tomcat is not a clean-burning aeroplane. One long thin puff per engine
    // every so often, so that the overlap reads as a trail.
    if (flying && dt > 0) {
      this._puffDue -= dt
      const gap = this.low ? 0.09 : 0.055
      if (this._puffDue <= 0) {
        this._puffDue = Math.max(this._puffDue + gap, 0)
        const dirty = 0.05 + 0.05 * clamp((s.throttleNorm ?? 0.6) - 0.3, 0, 1)
        const len = speed * gap * 1.9
        for (const pipe of [this._pipeR, this._pipeL]) {
          _p.copy(pipe).applyMatrix4(M).addScaledVector(v, -0.035)
          _r.copy(v).multiplyScalar(-0.012)
          this._emit(_p, _r, { life: this.low ? 0.9 : 1.7, from: 0.42, to: 2.1, colour: 0.16, density: dirty, stretch: len })
        }
      }
    }

    // ---- the trap ----------------------------------------------------------
    if (!flying && this._wasFlying && speed > 25) this._tyres = 0.42
    this._wasFlying = flying
    if (!flying && dt > 0) {
      if (this._tyres > 0) {
        this._tyres -= dt
        const k = this._tyres / 0.42
        for (const w of [this._wheelR, this._wheelL]) {
          for (let i = 0; i < (this.low ? 2 : 3); i++) {
            _p.copy(w).applyMatrix4(M)
            _p.x += (Math.random() - 0.5) * 0.6
            _p.z += (Math.random() - 0.5) * 0.6
            _p.y += 0.12 + Math.random() * 0.2
            // Anywhere along the last frame's travel, or a fast jet leaves a
            // row of posts instead of a cloud.
            _p.addScaledVector(v, -Math.random() * dt)
            _r.copy(this._shipVel).addScaledVector(v, 0.12)
            _r.x += (Math.random() - 0.5) * 3
            _r.z += (Math.random() - 0.5) * 3
            _r.y = 0.6 + Math.random() * 1.4
            this._emit(_p, _r, { life: 1.1 + Math.random() * 0.8, from: 0.3, to: 1.9 + Math.random() * 1.2, colour: 0.9, density: 0.36 * k + 0.05, kind: -1 })
          }
        }
      }
      // Hook point on non-skid, for as long as it is being dragged.
      // On deck the state's velocity is already measured against the deck.
      const ground = Math.hypot(v.x, v.z)
      if (ground > 6 && (s.hookNorm ?? 0) > 0.9 && this.rig) {
        const count = this.low ? 1 : 3
        this.rig.follow('hook', _p.copy(HOOK_POINT), _p).applyMatrix4(M)
        for (let i = 0; i < count; i++) {
          _r.copy(v).multiplyScalar(0.35 + Math.random() * 0.35).add(this._shipVel)
          _r.x += (Math.random() - 0.5) * 7
          _r.z += (Math.random() - 0.5) * 7
          _r.y = 1 + Math.random() * 4.5
          this._emit(_p, _r, { life: 0.18 + Math.random() * 0.4, from: 0.02, to: 0.012, colour: 1, density: 1, kind: 1, stretch: 0.55 })
        }
      }
    }

    const u = this.puffs.material.uniforms
    u.uNow.value = this._airTime
    u.uOrigin.value.copy(g.position)
    this.puffs.visible = this._airTime < this._puff.lastDeath
    if (this._puff.dirty) {
      for (const a of Object.values(this._pa)) a.needsUpdate = true
      this._puff.dirty = false
    }
  }

  dispose() {
    for (const m of [this.vapour, this.vortex, this.flame, this.lamps, this.puffs]) m.parent?.remove(m)
    for (const g of this._ownsGeometry) g.dispose()
    for (const m of this._materials) m.dispose()
  }
}

/** Two nested cones to an engine. uv.x is which engine, uv.y which cone. */
function flameGeometry() {
  const pos = []
  const nor = []
  const uv = []
  const ix = []
  const SEG = 20
  const RINGS = 14
  for (const side of [-1, 1]) {
    for (const inner of [0, 1]) {
      const base = pos.length / 3
      const len = inner ? 4.4 : 6
      const radius = (t) => (inner
        ? 0.26 * (1 - t) ** 0.8 + 0.01
        : 0.43 * (1 + 0.22 * Math.sin(Math.min(t * 5, 1) * Math.PI)) * (1 - t) ** 0.62 + 0.01)
      for (let i = 0; i <= RINGS; i++) {
        const t = i / RINGS
        for (let j = 0; j <= SEG; j++) {
          const a = (j / SEG) * Math.PI * 2
          const r = radius(t)
          pos.push(Math.cos(a) * r, Math.sin(a) * r, t * len)
          nor.push(Math.cos(a), Math.sin(a), 0.1)
          uv.push(side, inner)
          if (i < RINGS && j < SEG) {
            const q = base + i * (SEG + 1) + j
            ix.push(q, q + 1, q + SEG + 1, q + 1, q + SEG + 2, q + SEG + 1)
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  return g
}
