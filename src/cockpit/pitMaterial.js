import * as THREE from 'three'

import { LIP_Z, SILL } from './pitLayout.js'

/**
 * One material for everything solid in the cockpit.
 *
 * It is three's own physical material - so the sun, its shadow and the sky's
 * reflections arrive exactly as they do on the rest of the scene - with four
 * things added that a cockpit cannot do without:
 *
 *   What it is made of. Crinkle paint, woven cloth, brushed metal, chipped
 *   edges and settled dust, chosen per vertex from two small tiling textures.
 *
 *   Where the sky can get in. Each vertex knows how much of the sky it can see
 *   and in which direction, and reflections are only of the sky if the
 *   reflected ray actually leaves through the canopy. Without that, a panel at
 *   the bottom of a metal box is lit as if it were lying on the beach.
 *
 *   Light that came in and bounced about, as a warm floor under the shadows.
 *
 *   Moving parts. Needles, drums, tapes and lamps are turned in the vertex
 *   shader by numbers in one small array, so a panel full of live instruments
 *   is a single draw call and no texture is ever re-uploaded for one.
 */

/** How a live vertex responds to its number. */
export const LIVE = { NONE: 0, SPIN: 1, SLIDE: 2, SCROLL: 3, LAMP: 4, BAR: 5, BALL: 6, SCROLLX: 7, TILT: 8 }
export const LIVE_SLOTS = 96

/* ------------------------------------------------------------------ *
 *  Detail textures                                                     *
 * ------------------------------------------------------------------ */

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Tiling value noise, `cells` to the tile. */
function valueNoise(n, cells, rand) {
  const g = new Float32Array(cells * cells).map(() => rand())
  const out = new Float32Array(n * n)
  const s = (t) => t * t * (3 - 2 * t)
  for (let y = 0; y < n; y++) {
    const fy = (y / n) * cells
    const y0 = Math.floor(fy)
    const ty = s(fy - y0)
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells
      const x0 = Math.floor(fx)
      const tx = s(fx - x0)
      const x1 = (x0 + 1) % cells
      const y1 = (y0 + 1) % cells
      const a = g[y0 * cells + x0] * (1 - tx) + g[y0 * cells + x1] * tx
      const b = g[y1 * cells + x0] * (1 - tx) + g[y1 * cells + x1] * tx
      out[y * n + x] = a * (1 - ty) + b * ty
    }
  }
  return out
}

/** Height of a wrinkle finish: the borders between the cells of a warped mosaic. */
function wrinkles(n, cells, rand) {
  const px = new Float32Array(cells * cells)
  const py = new Float32Array(cells * cells)
  for (let i = 0; i < px.length; i++) {
    px[i] = rand()
    py[i] = rand()
  }
  const wx = valueNoise(n, 9, rand)
  const wy = valueNoise(n, 9, rand)
  const h = new Float32Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const fx = (x / n) * cells + (wx[i] - 0.5) * 1.6
      const fy = (y / n) * cells + (wy[i] - 0.5) * 1.6
      const cx = Math.floor(fx)
      const cy = Math.floor(fy)
      let d1 = 9
      let d2 = 9
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const ax = cx + k
          const ay = cy + j
          const q = (((ay % cells) + cells) % cells) * cells + (((ax % cells) + cells) % cells)
          const dx = ax + px[q] - fx
          const dy = ay + py[q] - fy
          const d = dx * dx + dy * dy
          if (d < d1) {
            d2 = d1
            d1 = d
          } else if (d < d2) d2 = d
        }
      h[i] = Math.min((Math.sqrt(d2) - Math.sqrt(d1)) * 2.2, 1)
    }
  return h
}

function normalsInto(data, channel, h, n, k) {
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x - 1 + n) % n)]
      const dy = h[((y + 1) % n) * n + x] - h[((y - 1 + n) % n) * n + x]
      const l = 1 / Math.hypot(dx * k, dy * k, 1)
      data[i * 4 + channel] = (-dx * k * l * 0.5 + 0.5) * 255
      data[i * 4 + channel + 1] = (-dy * k * l * 0.5 + 0.5) * 255
    }
}

export function makeDetailTextures(n = 256) {
  const rand = rng(1407)
  const crackle = wrinkles(n, 22, rand)
  const weave = new Float32Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x / n) * 12
      const v = (y / n) * 12
      // A two-by-two twill: over two, under two, stepping one thread a row.
      const over = (Math.floor(u) + Math.floor(v)) % 4 < 2
      const a = Math.sin((u % 1) * Math.PI)
      const b = Math.sin((v % 1) * Math.PI)
      weave[y * n + x] = over ? 0.45 + a * 0.55 : b * 0.7
    }
  const N = new Uint8Array(n * n * 4)
  normalsInto(N, 0, crackle, n, 3.2)
  normalsInto(N, 2, weave, n, 1.7)

  const fine = valueNoise(n, 128, rand)
  const mid = valueNoise(n, 40, rand)
  const low = valueNoise(n, 7, rand)
  const low2 = valueNoise(n, 17, rand)
  const M = new Uint8Array(n * n * 4)
  const scratch = new Float32Array(n * n)
  for (let i = 0; i < 90; i++) {
    let x = rand() * n
    let y = rand() * n
    const a = (rand() - 0.5) * 0.9 + (rand() > 0.7 ? 1.4 : 0)
    const len = 8 + rand() * rand() * 90
    const amp = 0.25 + rand() * 0.75
    for (let t = 0; t < len; t++) {
      x += Math.cos(a)
      y += Math.sin(a)
      const k = (((y | 0) % n) + n) % n * n + ((((x | 0) % n) + n) % n)
      scratch[k] = Math.max(scratch[k], amp * Math.sin((t / len) * Math.PI))
    }
  }
  for (let i = 0; i < n * n; i++) {
    M[i * 4] = (fine[i] * 0.45 + mid[i] * 0.55) * 255
    M[i * 4 + 1] = (low[i] * 0.6 + low2[i] * 0.4) * 255
    M[i * 4 + 2] = scratch[i] * 255
    M[i * 4 + 3] = crackle[i] * 255
  }
  const tex = (d) => {
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  }
  return { normal: tex(N), mask: tex(M) }
}

/* ------------------------------------------------------------------ *
 *  Shader                                                              *
 * ------------------------------------------------------------------ */

const F = (v) => v.toFixed(4)

const VERT_PARS = /* glsl */ `
  attribute vec4 aPbr;
  attribute vec4 aOcc;
  varying vec3 vPitPos;
  varying vec3 vPitWear;
  varying vec3 vPitN;
  varying vec4 vPbr;
  varying vec4 vOcc;
  uniform vec3 uPitOrigin;
  #ifdef PIT_LIVE
    attribute vec4 aAnim;
    attribute vec3 aPivot;
    uniform float uLive[${LIVE_SLOTS}];
    varying vec3 vLive;
    vec3 pitSpin(vec3 p, vec3 c, vec3 ax, float a) {
      vec3 d = p - c;
      return c + d * cos(a) + cross(ax, d) * sin(a) + ax * dot(ax, d) * (1.0 - cos(a));
    }
  #endif
`

const VERT_MAIN = /* glsl */ `
  #include <begin_vertex>
  #ifdef PIT_LIVE
    int liveType = int(aAnim.x + 0.5);
    float liveV = uLive[int(aAnim.y + 0.5)];
    vLive = vec3(0.0, 0.0, 1.0);
    if (liveType == 1 || liveType == 6) transformed = pitSpin(transformed, aPivot, normalize(normal), -liveV * (liveType == 6 ? 1.0 : aAnim.z));
    else if (liveType == 2) transformed += aPivot * liveV * aAnim.z;
    else if (liveType == 8) transformed = pitSpin(transformed, aPivot, vec3(1.0, 0.0, 0.0), liveV * aAnim.z);
    else if (liveType == 4) vLive.x = liveV * aAnim.z;
    else if (liveType == 5) vLive = vec3(aAnim.z, aAnim.w, liveV);
    if (liveType == 3) vMapUv.y += liveV * aAnim.z;
    if (liveType == 7) vMapUv.x += liveV * aAnim.z;
    if (liveType == 6) vMapUv.y += uLive[int(aAnim.y + 0.5) + 1] * aAnim.z;
  #endif
  vPitWear = position;
  vPitPos = transformed + uPitOrigin;
  vPitN = normal;
  vPbr = aPbr;
  vOcc = aOcc;
`

const FRAG_PARS = /* glsl */ `
  varying vec3 vPitPos;
  varying vec3 vPitWear;
  varying vec3 vPitN;
  varying vec4 vPbr;
  varying vec4 vOcc;
  uniform mat3 normalMatrix;
  uniform sampler2D uDetailN;
  uniform sampler2D uDetailM;
  uniform vec3 uPitEye;
  uniform vec3 uPitSun;
  uniform vec3 uBounce;
  #ifdef PIT_LIVE
    varying vec3 vLive;
  #endif

  float pitInside(vec2 q, vec2 lo, vec2 hi, float s) {
    vec2 a = smoothstep(lo - s, lo + s, q) * (1.0 - smoothstep(hi - s, hi + s, q));
    return a.x * a.y;
  }
  // How much of a bundle of light travelling along d from p gets out through
  // the canopy: 1 is open sky, 0 is the inside of the aeroplane.
  float pitWindow(vec3 p, vec3 d, float blur) {
    const vec2 LO = vec2(${F(-SILL.halfW)}, ${F(SILL.zFwd)});
    const vec2 HI = vec2(${F(SILL.halfW)}, ${F(SILL.zAft + 1.6)});
    float t = (${F(SILL.y)} - p.y) / (abs(d.y) < 1e-3 ? 1e-3 : d.y);
    float open;
    if (p.y < ${F(SILL.y)}) open = d.y > 0.0 ? pitInside(p.xz + d.xz * t, LO, HI, 0.02 + blur * t) : 0.0;
    else open = d.y < 0.0 ? 1.0 - pitInside(p.xz + d.xz * t, LO, HI, 0.02 + blur * t) : 1.0;
    // The seat, and the man in it.
    if (d.z > 0.0 && p.z < -6.8) {
      float s = (-6.72 - p.z) / d.z;
      open *= 1.0 - pitInside(p.xy + d.xy * s, vec2(-0.2, 0.0), vec2(0.2, 1.36), 0.03 + blur * s);
    }
    // The glareshield, from underneath.
    float g = (0.99 - p.y) / (abs(d.y) < 1e-3 ? 1e-3 : d.y);
    if (p.y < 0.985 && d.y > 0.0) open *= 1.0 - pitInside(p.xz + d.xz * g, vec2(-0.33, -8.1), vec2(0.33, ${F(LIP_Z)}), 0.012 + blur * g);
    return open;
  }
`

const FRAG_SURFACE = /* glsl */ `
  #include <color_fragment>
  float pitRough = vPbr.x;
  float pitMetal = vPbr.y;
  int pitKind = int(vPbr.z * 8.0 + 0.5);
  vec3 pitN = normalize(vPitN);
  vec3 pitA = abs(pitN);
  vec2 pUv; vec3 pT; vec3 pB;
  if (pitA.y >= pitA.x && pitA.y >= pitA.z) { pUv = vPitWear.xz; pT = vec3(1.0, 0.0, 0.0); pB = vec3(0.0, 0.0, 1.0); }
  else if (pitA.x > pitA.z) { pUv = vPitWear.zy; pT = vec3(0.0, 0.0, 1.0); pB = vec3(0.0, 1.0, 0.0); }
  else { pUv = vPitWear.xy; pT = vec3(1.0, 0.0, 0.0); pB = vec3(0.0, 1.0, 0.0); }
  vec4 mA = texture2D(uDetailM, pUv / 0.21);
  vec4 mB = texture2D(uDetailM, pUv.yx / 0.067 + 0.31);
  vec2 bump = vec2(0.0);
  if (pitKind == 1) {
    vec4 c = texture2D(uDetailN, pUv / 0.034);
    float cav = texture2D(uDetailM, pUv / 0.034).a;
    bump = (c.xy * 2.0 - 1.0) * 0.85;
    diffuseColor.rgb *= 0.55 + 0.75 * cav;
    pitRough += (0.5 - cav) * 0.16;
  } else if (pitKind == 3) {
    bump = (texture2D(uDetailN, pUv / 0.0135).zw * 2.0 - 1.0) * 0.8;
    bump += (texture2D(uDetailN, pUv / 0.9).xy * 2.0 - 1.0) * 0.10;
    diffuseColor.rgb *= 0.72 + 0.5 * mA.g + (mB.r - 0.5) * 0.25;
  } else if (pitKind == 6) {
    bump = (texture2D(uDetailN, pUv / 0.05).xy * 2.0 - 1.0) * 0.4;
    diffuseColor.rgb *= 0.8 + 0.4 * mA.g;
  } else if (pitKind == 4) {
    bump.x = (texture2D(uDetailM, vec2(pUv.x / 0.02, pUv.y / 0.4)).r - 0.5) * 0.16;
    pitRough += (mA.g - 0.5) * 0.25;
    diffuseColor.rgb *= 0.8 + 0.35 * mA.g;
  } else if (pitKind == 0) {
    bump = (texture2D(uDetailN, pUv / 0.02).xy * 2.0 - 1.0) * 0.07;
    diffuseColor.rgb *= 0.86 + 0.28 * mA.g;
    pitRough += (mA.g - 0.5) * 0.22 + (mB.r - 0.5) * 0.1;
  } else if (pitKind == 5) {
    pitRough += mA.g * 0.05 + mA.b * 0.12;
  }
  // Wear: paint rubbed through along the edges, scuffs across the flats.
  if (pitKind == 0 || pitKind == 1) {
    float edge = vPbr.w;
    float chip = smoothstep(0.82, 0.95, edge * (0.36 + 0.46 * mA.g) + mB.r * 0.40);
    float scuff = mB.b * 0.35 * smoothstep(0.35, 0.8, mA.g);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.205, 0.21), chip * 0.75);
    diffuseColor.rgb += scuff * 0.055;
    pitMetal = mix(pitMetal, 0.7, chip);
    pitRough = mix(pitRough, 0.5, chip);
  }
  // Dust settles on whatever faces up and nobody touches.
  if (pitKind != 5) {
    float dust = smoothstep(0.45, 0.95, pitN.y) * (0.25 + 0.75 * mA.g) * (0.6 + 0.8 * mB.r);
    dust *= pitKind == 1 ? 0.10 : 0.13;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.28, 0.25), dust);
    pitRough = mix(pitRough, 0.95, dust * 1.5);
  }
  #ifdef PIT_LIVE
    if (vLive.z < 0.999 && vLive.y > vLive.z) discard;
  #endif
`

const FRAG_LIGHT = /* glsl */ `
  vec3 pitBent = normalize(normalMatrix * normalize(vOcc.xyz * 1.4 + pitNd * 0.6));
  float pitAO = vOcc.w * vOcc.w * (3.0 - 2.0 * vOcc.w) * 0.35 + vOcc.w * 0.65;
  vec3 pitR = reflect(normalize(vPitPos - uPitEye), pitNd);
  float pitSpec = mix(pitWindow(vPitPos, pitR, 0.03 + material.roughness * 0.55), pitAO, material.roughness * material.roughness);
  pitSpec *= mix(1.0, pitAO, 0.35);
`

function patch(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms)
  const C = THREE.ShaderChunk
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
    .replace('#include <begin_vertex>', VERT_MAIN)
  let begin = C.lights_fragment_begin
  // No shadow maps on the cheapest tier, and a cockpit with no shadows in it is
  // a cockpit with no walls. The same window the reflections use will do.
  begin = begin.replace(
    /(getDirectionalLightInfo\( directionalLight, directLight \);)/g,
    `$1
     #ifndef USE_SHADOWMAP
       directLight.color *= pitWindow(vPitPos, uPitSun, 0.012);
     #endif`,
  )
  const maps = C.lights_fragment_maps
    .replace('getIBLIrradiance( geometryNormal )', 'getIBLIrradiance( pitBent ) * pitAO + uBounce * (0.65 + 0.35 * pitAO)')
    .replace(
      'getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )',
      'getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * pitSpec + uBounce * 0.22 * (1.0 - pitSpec)',
    )
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
    .replace('#include <color_fragment>', FRAG_SURFACE)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(pitRough, 0.05, 1.0);')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pitMetal;')
    .replace(
      '#include <normal_fragment_maps>',
      `vec3 pitNd = normalize(pitN + pT * bump.x + pB * bump.y);
       normal = normalize(normalMatrix * pitNd);`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       #ifdef PIT_LIVE
         if (vLive.z > 0.999) totalEmissiveRadiance += diffuseColor.rgb * vLive.x;
       #endif`,
    )
    .replace('#include <lights_fragment_begin>', `${FRAG_LIGHT}\n${begin}`)
    .replace('#include <lights_fragment_maps>', maps)
}

/**
 * @param {object} shared uniforms every pit material uses, as `{ value }` objects
 * @param {{live?: boolean, origin?: number[], map?: THREE.Texture}} o
 */
export function pitMaterial(shared, { live = false, origin = [0, 0, 0], map } = {}) {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1, metalness: 1 })
  // At arm's length there is no haze to speak of.
  m.fog = false
  m.defines = { ...m.defines }
  if (live) m.defines.PIT_LIVE = 1
  const uniforms = { ...shared, uPitOrigin: { value: new THREE.Vector3(...origin) } }
  m.onBeforeCompile = (s) => patch(s, uniforms)
  // SunShadows wraps the hook above and keeps this key, so it has to say which
  // of the two it is.
  m.customProgramCacheKey = () => (live ? 'pit-live' : 'pit')
  return m
}
