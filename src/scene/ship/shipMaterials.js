import * as THREE from 'three'

/**
 * Paint, dirt and light for everything that floats.
 *
 * One tiling noise texture feeds the lot. What makes a grey ship look like
 * sixty thousand tons of welded plate rather than a grey box is all low
 * contrast: panels that do not quite match, plating dished between its frames
 * so the sky slides over it unevenly, and rust that runs DOWN from wherever
 * water sits.
 */

/* ------------------------------------------------------------------ *
 *  Noise                                                              *
 * ------------------------------------------------------------------ */

function lattice(seed) {
  const t = new Float32Array(65536)
  let s = seed >>> 0
  for (let i = 0; i < t.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    t[i] = (s >>> 8) / 16777216
  }
  return t
}

/** Adds one octave of tiling value noise into `out`. fx, fy are cells per tile. */
function octave(out, size, fx, fy, amp, table, salt) {
  const ix = new Int32Array(size)
  const tx = new Float32Array(size)
  for (let x = 0; x < size; x++) {
    const u = (x / size) * fx
    ix[x] = u | 0
    const f = u - ix[x]
    tx[x] = f * f * (3 - 2 * f)
  }
  for (let y = 0; y < size; y++) {
    const v = (y / size) * fy
    const y0 = v | 0
    const f = v - y0
    const ty = f * f * (3 - 2 * f)
    const r0 = Math.imul(y0 + salt, 311)
    const r1 = Math.imul(((y0 + 1) % fy) + salt, 311)
    const row = y * size
    for (let x = 0; x < size; x++) {
      const a = ix[x]
      const b = (a + 1) % fx
      const p = table[(r0 + a * 7) & 65535]
      const q = table[(r0 + b * 7) & 65535]
      const r = table[(r1 + a * 7) & 65535]
      const s = table[(r1 + b * 7) & 65535]
      const t = tx[x]
      const lo = p + (q - p) * t
      out[row + x] += amp * (lo + (r + (s - r) * t - lo) * ty)
    }
  }
}

function field(size, octaves, table) {
  const out = new Float32Array(size * size)
  octaves.forEach(([fx, fy, amp], i) => octave(out, size, fx, fy, amp, table, i * 1013 + fx))
  let lo = Infinity
  let hi = -Infinity
  for (const v of out) {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo)
  return out
}

function tiling(data, size, anisotropy = 4) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return t
}

/** R blotches, G vertical streaks, B grain, A broad undulation. */
function makeGrime() {
  const N = 256
  const table = lattice(90210)
  const r = field(N, [[4, 4, 1], [9, 9, 0.6], [19, 19, 0.38], [43, 43, 0.22], [91, 91, 0.14]], table)
  const g = field(N, [[37, 3, 1], [83, 5, 0.8], [128, 2, 0.5], [17, 7, 0.5]], table)
  const b = field(N, [[64, 64, 1], [128, 128, 1]], table)
  const a = field(N, [[5, 5, 1], [11, 11, 0.4], [23, 23, 0.12]], table)
  const d = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = r[i] * 255
    d[i * 4 + 1] = g[i] * 255
    d[i * 4 + 2] = b[i] * 255
    d[i * 4 + 3] = a[i] * 255
  }
  return tiling(d, N)
}

/** Non-skid close up. RG normal, B height, A pick-up of rubber in the high spots. */
function makeNonSkid() {
  const N = 256
  const table = lattice(4711)
  // It goes on with a roller, so the grit stands in ragged rows.
  const h = field(N, [[26, 40, 0.8], [57, 90, 1], [128, 128, 0.7]], table)
  const d = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x
      const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]
      const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]
      d[i * 4] = Math.max(0, Math.min(255, 127.5 - dx * 300))
      d[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 - dy * 300))
      d[i * 4 + 2] = h[i] * 255
      d[i * 4 + 3] = Math.max(0, h[i] - 0.5) * 510
    }
  return tiling(d, N, 8)
}

/* ------------------------------------------------------------------ *
 *  A shared library: three ships use the same noise                   *
 * ------------------------------------------------------------------ */

let shared = null
let users = 0

export function acquireTextures() {
  shared ??= { grime: makeGrime(), nonSkid: makeNonSkid() }
  users++
  return shared
}

export function releaseTextures() {
  if (--users > 0) return
  shared?.grime.dispose()
  shared?.nonSkid.dispose()
  shared = null
}

/* ------------------------------------------------------------------ *
 *  Painted steel                                                      *
 * ------------------------------------------------------------------ */

const STEEL_VERT_PARS = /* glsl */ `
  varying vec3 vShipP;
  varying vec3 vShipN;
`

/** Bump from any height function, without tangents. Heights are in metres. */
export const BUMP_GLSL = /* glsl */ `
  vec3 bumpNormal(vec3 n, vec3 viewPos, float h) {
    vec3 px = dFdx(viewPos), py = dFdy(viewPos);
    vec2 dh = vec2(dFdx(h), dFdy(h));
    vec3 r1 = cross(py, n), r2 = cross(n, px);
    float det = dot(px, r1);
    vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
    return normalize(abs(det) * n - g + n * 1e-9);
  }
`

/**
 * @param {object} o
 * @param {number} o.waterY   the waterline in the mesh's own metres
 * @param {number} [o.boot]   depth of the black boot topping above it, metres; 0 for none
 */
export function steelMaterial(textures, { waterY = -1e4, boot = 0, side = THREE.FrontSide, detail = true } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    side,
    envMapIntensity: 0.9,
  })
  mat.shadowSide = THREE.DoubleSide
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tGrime = { value: textures.grime }
    shader.uniforms.uWater = { value: new THREE.Vector2(waterY, boot) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${STEEL_VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShipP = position; vShipN = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${STEEL_VERT_PARS}
        uniform sampler2D tGrime;
        uniform vec2 uWater;
        ${BUMP_GLSL}
        float shipBump; float shipRough;
        float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        diffuseColor.rgb *= vColor.rgb;
        shipBump = 0.0; shipRough = 0.0;
        #ifdef SHIP_DETAIL
        {
          vec3 an = abs(vShipN);
          bool flat_ = an.y > 0.7;
          vec2 q = flat_ ? vShipP.zx : (an.x > an.z ? vShipP.zy : vShipP.xy);
          float wear = vColor.a;
          vec4 g0 = texture2D(tGrime, q / 23.0);
          vec4 g1 = texture2D(tGrime, q / 6.7 + 0.37);
          vec4 st = texture2D(tGrime, vec2(q.x / 9.0, q.y / 26.0));

          // Strakes: long plates in offset courses, no two quite the same grey.
          vec2 cell = vec2(q.x / 7.3, q.y / 2.5);
          cell.x += floor(cell.y) * 0.37;
          vec2 id = floor(cell);
          vec2 fr = fract(cell);
          float px = max(fwidth(q.x), fwidth(q.y));
          float tone = (hash12(id) - 0.5) * 0.11 / (1.0 + px * 0.6);
          vec2 edge = min(fr, 1.0 - fr) * vec2(7.3, 2.5);
          float w = 0.022;
          float seam = (1.0 - smoothstep(w, w + px + 0.01, min(edge.x, edge.y))) * min(1.0, w * 2.0 / (px + 0.02));

          vec3 col = diffuseColor.rgb;
          col *= 1.0 + tone + (g0.r - 0.5) * 0.30 + (g1.r - 0.5) * 0.20;
          col *= 1.0 - seam * 0.28;

          // Water runs down and takes something with it.
          if (!flat_) {
            float run = st.g * 0.75 + g1.r * 0.35 - 0.2 * fr.y;
            col *= 1.0 - smoothstep(0.42, 0.8, run) * 0.30 * (0.4 + wear);
            float rust = smoothstep(0.94 - wear * 0.30, 1.08 - wear * 0.18, st.g * 0.62 + g0.r * 0.5 + seam * 0.10);
            col = mix(col, vec3(0.155, 0.062, 0.026) * (0.7 + g1.b * 0.6), rust * min(0.5, wear * 0.8));
            shipRough += rust * 0.2;
          } else {
            col *= 1.0 - smoothstep(0.45, 0.85, g1.r) * 0.25;
          }

          // Boot topping, and the tide mark the sea leaves above it.
          float above = vShipP.y - uWater.x;
          if (uWater.y > 0.0 && above < uWater.y + 6.0) {
            float ragged = above - uWater.y + (g1.r - 0.5) * 0.10;
            float black = 1.0 - smoothstep(-px, px + 0.02, ragged);
            float salt = smoothstep(5.0, 0.3, above - uWater.y) * smoothstep(0.45, 0.85, st.g * 0.8 + g1.r * 0.4);
            col = mix(col, vec3(0.36, 0.37, 0.36), salt * 0.30);
            float stain = smoothstep(3.5, 0.0, above - uWater.y) * smoothstep(0.5, 0.8, g0.r * 0.6 + st.g * 0.55);
            col = mix(col, vec3(0.12, 0.066, 0.036), stain * 0.55);
            vec3 bottom = mix(vec3(0.016, 0.016, 0.017), vec3(0.075, 0.085, 0.07), smoothstep(0.5, 0.85, g1.r));
            col = mix(col, bottom, black);
            shipRough -= black * 0.25;
          }
          diffuseColor.rgb = max(col, vec3(0.0));

          // Dished between frames, which is why the sky never lies flat on a hull.
          vec2 d = sin(vec2(fr.x, fr.y) * 3.14159265);
          shipBump = (d.x * d.y * 0.010 + g0.a * 0.030 + g1.a * 0.006 - seam * 0.004) / (1.0 + px * 1.5);
          shipRough += (g1.r - 0.5) * 0.22;
        }
        #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + shipRough, 0.2, 1.0);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifdef SHIP_DETAIL
          if (abs(vShipN.y) < 0.9) normal = bumpNormal(normal, -vViewPosition, shipBump);
        #endif`,
      )
  }
  mat.defines = { ...(mat.defines ?? {}), ...(detail ? { SHIP_DETAIL: '' } : {}) }
  mat.customProgramCacheKey = () => `ship-steel-${detail ? 1 : 0}`
  return mat
}

/** Bridge glass: nearly black, very smooth, and mostly a picture of the sky. */
export function glassMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0x0b1518, roughness: 0.08, metalness: 0.0, envMapIntensity: 1.5, vertexColors: false })
}

/* ------------------------------------------------------------------ *
 *  Lamps                                                              *
 * ------------------------------------------------------------------ */

const LAMP_VERT = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iColor;
  attribute vec4 iShape;   // radius m, least angular radius, dimming exponent, pull toward the eye m
  varying vec2 vUv2;
  varying vec3 vCol;
  void main() {
    float k = length(modelMatrix[0].xyz);
    vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
    float dist = length(mv.xyz);
    float r = iShape.x * k;
    float size = max(r, dist * iShape.y);
    // Clamped to a visible size it would otherwise get brighter with range.
    vCol = iColor * pow(r / size, iShape.z);
    vUv2 = position.xy;
    mv.xyz *= max(0.05, 1.0 - iShape.w * k / max(dist, 1e-3));
    size *= max(0.05, 1.0 - iShape.w * k / max(dist, 1e-3));
    mv.xy += position.xy * size * 2.6;
    gl_Position = projectionMatrix * mv;
    if (iShape.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`

const LAMP_FRAG = /* glsl */ `
  varying vec2 vUv2;
  varying vec3 vCol;
  void main() {
    float d = length(vUv2) * 2.6;
    if (d > 2.6) discard;
    // A hard lit lens with a little glare round it. The glare is what a screen
    // without a bloom pass has instead of one.
    float core = 1.0 - smoothstep(0.82, 1.08, d);
    float halo = pow(max(0.0, 1.0 - d / 2.6), 3.0) * 0.16;
    gl_FragColor = vec4(vCol * (core + halo), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // The lens itself is opaque. Merely added to what is behind it, an amber
    // ball in front of a sunlit deck comes out white, and its colour is half
    // of what it has to say.
    // A lamp dimmed to nothing hides nothing, or the deck fills with dark dots.
    gl_FragColor.a = core * smoothstep(0.4, 1.6, max(vCol.r, max(vCol.g, vCol.b)));
  }
`

/**
 * Any number of lamps in one draw call.
 *
 * A lamp a mile away is a hundredth of a pixel and would simply not exist. The
 * real one is seen because it is dazzling, so each has a least angular size,
 * and a rate at which it dims once it is being held up by it.
 */
export class Lamps {
  constructor(capacity, renderOrder = 5) {
    this.capacity = capacity
    this.count = 0
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    g.setAttribute('iPos', this.pos)
    g.setAttribute('iColor', this.color)
    g.setAttribute('iShape', this.shape)
    g.instanceCount = 0
    this.material = new THREE.ShaderMaterial({
      vertexShader: LAMP_VERT,
      fragmentShader: LAMP_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = renderOrder
  }

  /** Metres, linear HDR colour. Returns the lamp's index. */
  add(x, y, z, color, { r = 0.1, min = 0.0006, dim = 1, pull = 0 } = {}) {
    const i = this.count++
    this.pos.setXYZ(i, x, y, z)
    this.color.setXYZ(i, color[0], color[1], color[2])
    this.shape.setXYZW(i, r, min, dim, pull)
    this.mesh.geometry.instanceCount = this.count
    return i
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
