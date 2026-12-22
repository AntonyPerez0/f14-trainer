import * as THREE from 'three'

import { ENV } from '../config/constants.js'
import { CLOUD_BASE_FT, FIELD_RADIUS_M, cumulusField, rng } from '../world/cloudField.js'
import { DEG, FT_TO_M } from '../util/units.js'

/**
 * The air, and everything that is lit by it.
 *
 * One physical model answers four questions that used to be answered by four
 * unrelated colour constants: what the sky looks like in any direction, how
 * bright and what colour the sun is once it has come down through the air, what
 * a metal surface reflects, and what colour a ship fades to when it is five
 * miles away. When those four agree a scene looks like a photograph, and when
 * they do not it looks like a video game from 2004, whatever the polygon count.
 *
 * WHY IT IS BAKED
 * The sun does not move during a recovery, so the sky is the same from the
 * first frame to the last. It is integrated once — Rayleigh, Mie and ozone,
 * then raymarched volumetric cumulus lit through their own thickness — into a
 * half-float panorama, and after that a pixel of sky costs one texture read.
 * That is what lets a phone have the same sky as a desktop.
 *
 * The expensive panorama is drawn in small tiles over the first few seconds so
 * that no single frame stalls; a coarse one stands in until it is finished.
 *
 * World frame: +Y up, north is -Z. Units are metres; light is in arbitrary
 * radiometric units in which the sun above the atmosphere is SUN_IRRADIANCE.
 */

const EARTH_R = 6371000
const ATMO_TOP = 80000
/** Scattering per metre at sea level. */
const BETA_R = [5.7e-6, 14.1e-6, 32.0e-6]
const BETA_O = [0.65e-6, 1.88e-6, 0.085e-6]
/** Marine haze. Thicker near the water than the textbook clear-air figure. */
const BETA_M = 2.7e-5
const H_R = 8000
const H_M = 1100
const MIE_G = 0.76
export const SUN_IRRADIANCE = 5.2

/** Everything a CASE 1 day needs from the clouds is in world/cloudField.js. */
const CLOUD_BASE_M = CLOUD_BASE_FT * FT_TO_M
const CLOUD_TOP_M = CLOUD_BASE_M + 3000
const WEATHER_SPAN_M = FIELD_RADIUS_M * 2
/** How far a cloud's base can sit above the lowest one. Never below it. */
const BASE_LIFT_M = 430
/** Past this the haze has swallowed them. */
const CLOUD_FAR_M = 88000
/** The panorama is painted in squares this many texels on a side. */
const PATCH = 64

const f = (n) => {
  const s = Number(n).toPrecision(7)
  return /[.e]/.test(s) ? s : `${s}.0`
}
const v3 = (a) => `vec3(${a.map(f).join(', ')})`

/* ------------------------------------------------------------------ *
 *  The same scattering integral, on the CPU.                          *
 *                                                                     *
 *  Only used for a handful of directions: the colour of the sun, and  *
 *  the colour distant things fade to.                                 *
 * ------------------------------------------------------------------ */

function depthToSpace(h0, mu, steps = 24) {
  const r0 = EARTH_R + h0
  const top = EARTH_R + ATMO_TOP
  const b = r0 * mu
  const len = -b + Math.sqrt(b * b - r0 * r0 + top * top)
  let r = 0
  let m = 0
  let o = 0
  for (let i = 0; i < steps; i++) {
    const a = i / steps
    const c = (i + 1) / steps
    const t = ((a * a + c * c) / 2) * len
    const ds = (c * c - a * a) * len
    const h = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * mu) - EARTH_R
    r += Math.exp(-h / H_R) * ds
    m += Math.exp(-h / H_M) * ds
    o += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds
  }
  return [0, 1, 2].map((i) => BETA_R[i] * r + BETA_M * 1.1 * m + BETA_O[i] * o)
}

export function skyRadianceCPU(dir, sunDir, steps = 40) {
  const h0 = 60
  const r0 = EARTH_R + h0
  const mu = Math.max(dir.y, 0.002)
  const b = r0 * mu
  const len = -b + Math.sqrt(b * b - r0 * r0 + (EARTH_R + ATMO_TOP) ** 2)
  const cos = dir.dot(sunDir)
  const g = MIE_G
  const pr = (3 / (16 * Math.PI)) * (1 + cos * cos)
  const pm =
    ((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + cos * cos))) /
    ((2 + g * g) * Math.pow(1 + g * g - 2 * g * cos, 1.5))
  const od = [0, 0, 0]
  const L = [0, 0, 0]
  for (let i = 0; i < steps; i++) {
    const a = i / steps
    const c = (i + 1) / steps
    const t = ((a * a + c * c) / 2) * len
    const ds = (c * c - a * a) * len
    const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * mu)
    const h = Math.max(r - EARTH_R, 0)
    const muS = (r0 * sunDir.y + t * cos) / r
    const dr = Math.exp(-h / H_R)
    const dm = Math.exp(-h / H_M)
    const sun = depthToSpace(h, muS, 12)
    for (let k = 0; k < 3; k++) {
      const ext = BETA_R[k] * dr + BETA_M * 1.1 * dm
      const T = Math.exp(-(od[k] + (ext * ds) / 2))
      const Ts = Math.exp(-sun[k])
      const single = Ts * (BETA_R[k] * dr * pr + BETA_M * dm * pm)
      const multi = ((BETA_R[k] * dr + BETA_M * dm) * (0.35 + 0.65 * Ts) * MULTI[k]) / (4 * Math.PI)
      L[k] += SUN_IRRADIANCE * T * (single + multi) * ds
      od[k] += ext * ds
    }
  }
  return L
}

/**
 * Strength of light scattered more than once, as a fraction of an even glow.
 *
 * Blue, because air scatters blue and has had several goes at it. Leave it
 * neutral and the horizon comes out the colour of old paper: along the surface
 * the direct sun is all that is left, and that has already lost its blue.
 */
const MULTI = [1.05, 1.42, 1.98]

/** Sunlight at sea level. */
function sunAtSea(sunDir) {
  return depthToSpace(10, sunDir.y, 48).map((d) => SUN_IRRADIANCE * Math.exp(-d))
}

/**
 * Fit the horizon colour as a function of the angle from the sun.
 *
 * Distant objects fade to this. It has to be cheap enough to evaluate in every
 * built-in material, so the integral above is sampled round the compass and
 * reduced to three coefficients per channel.
 */
function fitHaze(sunDir) {
  const basis = (c) => {
    const x = c * 0.5 + 0.5
    return [1, x * x, Math.pow(x, 10)]
  }
  const A = [0, 0, 0].map(() => [0, 0, 0])
  const B = [0, 0, 0].map(() => [0, 0, 0])
  const flat = new THREE.Vector3(sunDir.x, 0, sunDir.z).normalize()
  const side = new THREE.Vector3(-flat.z, 0, flat.x)
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI
    const d = new THREE.Vector3()
      .addScaledVector(flat, Math.cos(a))
      .addScaledVector(side, Math.sin(a))
      .setY(0.012)
      .normalize()
    const L = skyRadianceCPU(d, sunDir, 32)
    const p = basis(d.dot(sunDir))
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) A[r][c] += p[r] * p[c]
      for (let k = 0; k < 3; k++) B[r][k] += p[r] * L[k]
    }
  }
  const M = new THREE.Matrix3().set(...A[0], ...A[1], ...A[2]).invert()
  const e = M.elements
  return [0, 1, 2].map((r) =>
    [0, 1, 2].map((k) => e[r] * B[0][k] + e[r + 3] * B[1][k] + e[r + 6] * B[2][k]),
  )
}

/* ------------------------------------------------------------------ *
 *  Shared GLSL                                                        *
 * ------------------------------------------------------------------ */

const sunDirection = (() => {
  const el = ENV.SUN_ELEVATION_DEG * DEG
  const az = ENV.SUN_AZIMUTH_DEG * DEG
  // Azimuth is clockwise from north; world north is -Z.
  return new THREE.Vector3(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    -Math.cos(el) * Math.cos(az),
  ).normalize()
})()

/** Unit vector pointing from the scene toward the sun. */
export function sunDirectionFromEnv() {
  return sunDirection.clone()
}

const sunRadiance = sunAtSea(sunDirection)
/** The same, up where the clouds are: less air, so less yellow. */
const sunAtCloud = depthToSpace(2200, sunDirection.y, 48).map((d) => SUN_IRRADIANCE * Math.exp(-d))
const haze = fitHaze(sunDirection)
/** atmoHaze() below, on the CPU. */
export function hazeCPU(dir) {
  const c = dir.dot(sunDirection) * 0.5 + 0.5
  return [0, 1, 2].map((k) => Math.max(0, haze[0][k] + haze[1][k] * c * c + haze[2][k] * c ** 10))
}
/** Extinction per metre along the surface. */
const EXTINCTION = BETA_R.map((b) => b + BETA_M * 1.1)

/**
 * No uniforms, only numbers: the sun is fixed, so the haze can be compiled in.
 * That is what lets the built-in materials use it — see patchFog().
 */
export const HAZE_GLSL = /* glsl */ `
  vec3 atmoHaze(vec3 dir) {
    float c = dot(dir, ${v3(sunDirection.toArray())}) * 0.5 + 0.5;
    float c2 = c * c;
    float c10 = c2 * c2 * c2 * c2 * c2;
    return max(${v3(haze[0])} + ${v3(haze[1])} * c2 + ${v3(haze[2])} * c10, vec3(0.0));
  }
  vec3 atmoTransmittance(float dist) {
    return exp(-dist * ${v3(EXTINCTION)});
  }
  // col as seen through 'dist' metres of air along the unit direction 'dir'.
  vec3 applyAerial(vec3 col, vec3 dir, float dist) {
    vec3 T = atmoTransmittance(dist);
    return col * T + atmoHaze(normalize(vec3(dir.x, max(dir.y, 0.0), dir.z))) * (1.0 - T);
  }
`

/** Direction -> panorama coordinates. Rows are packed toward the horizon. */
const SKY_UV_GLSL = /* glsl */ `
  vec2 skyUV(vec3 d) {
    float az = atan(d.z, d.x) * 0.15915494 + 0.5;
    float el = asin(clamp(d.y, 0.0, 1.0)) * 0.63661977;
    return vec2(az, sqrt(el));
  }
`

/**
 * For any custom shader that wants to be lit by the same sky.
 * Spread `atmosphere.uniforms` into the material's uniforms to supply them.
 *
 *   skyRadiance(dir, lod)  linear HDR sky with clouds, without the sun's disc
 *   cloudShadow(worldPos)  1 in sunshine, falling toward 0.25 under a cloud
 *   applyAerial(col, dir, dist)   dir points FROM the camera TO the surface
 *   uSunDir, uSunColor     toward the sun; irradiance at sea level
 */
export const ATMO_GLSL = /* glsl */ `
  uniform sampler2D uSkyMap;
  uniform sampler2D uCloudShadow;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSkyRange;
  ${HAZE_GLSL}
  ${SKY_UV_GLSL}
  // rgb radiance, a how much of the sun would get through.
  vec4 skySample(vec3 d, float lod) {
    vec4 s = textureLod(uSkyMap, skyUV(d), lod);
    // Only on a machine that cannot draw to a float texture: see Atmosphere.
    if (uSkyRange > 0.0) s.rgb *= s.rgb * uSkyRange;
    return s;
  }
  vec3 skyRadiance(vec3 d, float lod) { return skySample(d, lod).rgb; }
  float cloudShadow(vec3 p) {
    return texture2D(uCloudShadow, p.xz * ${f(1 / WEATHER_SPAN_M)} + 0.5).r;
  }
`

/**
 * Teach every built-in material the same air.
 *
 * three's own fog is one flat colour, which is only right in one direction: the
 * haze toward the sun is several times brighter than the haze away from it.
 */
let fogPatched = false
export function patchFog() {
  if (fogPatched) return
  fogPatched = true
  const C = THREE.ShaderChunk
  C.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogRay;
    #endif`
  C.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
    #endif`
  C.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogRay;
      ${HAZE_GLSL}
    #endif`
  C.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      {
        float fogDist = length(vFogRay);
        gl_FragColor.rgb = applyAerial(gl_FragColor.rgb, vFogRay / max(fogDist, 1e-3), fogDist);
      }
    #endif`
  // Tone mapping and the colour-space conversion come BEFORE fog in every
  // built-in shader, which was tolerable with a fog colour picked by eye and is
  // wrong with a radiance. Fog first, then tone map.
  for (const s of Object.values(THREE.ShaderLib)) {
    if (!s.fragmentShader?.includes('#include <fog_fragment>')) continue
    s.fragmentShader = s.fragmentShader
      .replace('#include <fog_fragment>', '')
      .replace(
        '#include <tonemapping_fragment>',
        '#include <fog_fragment>\n\t#include <tonemapping_fragment>',
      )
  }
}

/* ------------------------------------------------------------------ *
 *  Baking shaders                                                     *
 * ------------------------------------------------------------------ */

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/** Tiling 3D noise: R billowy Perlin-Worley, G Worley fbm, B fine Worley. */
const NOISE_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uSlice;

  vec3 hash3(vec3 p, float per) {
    p = mod(p, per);
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return fract(sin(p) * 43758.5453);
  }
  float worley(vec3 p, float per) {
    p *= per;
    vec3 i = floor(p), g = fract(p);
    float d = 1.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 o = vec3(float(x), float(y), float(z));
      vec3 r = o + hash3(i + o, per) - g;
      d = min(d, dot(r, r));
    }
    return 1.0 - min(sqrt(d), 1.0);
  }
  float perlin(vec3 p, float per) {
    p *= per;
    vec3 i = floor(p), g = fract(p);
    vec3 u = g * g * g * (g * (g * 6.0 - 15.0) + 10.0);
    float v = 0.0;
    for (int x = 0; x <= 1; x++) for (int y = 0; y <= 1; y++) for (int z = 0; z <= 1; z++) {
      vec3 o = vec3(float(x), float(y), float(z));
      vec3 grad = hash3(i + o, per) * 2.0 - 1.0;
      vec3 w = mix(1.0 - u, u, o);
      v += w.x * w.y * w.z * dot(grad, g - o);
    }
    return v;
  }
  void main() {
    vec3 p = vec3(vUv, uSlice);
    float pf = perlin(p, 4.0) + 0.5 * perlin(p, 8.0) + 0.25 * perlin(p, 16.0) + 0.125 * perlin(p, 32.0);
    pf = clamp(pf * 0.62 + 0.5, 0.0, 1.0);
    float w4 = worley(p, 4.0), w8 = worley(p, 8.0), w16 = worley(p, 16.0), w32 = worley(p, 32.0);
    float wf = w4 * 0.55 + w8 * 0.28 + w16 * 0.17;
    // Perlin gives the wisps, inverted Worley the cauliflower.
    float pw = mix(wf, 1.0, pf * 0.62);
    gl_FragColor = vec4(clamp((pw - 0.35) / 0.65, 0.0, 1.0), w8 * 0.6 + w16 * 0.28 + w32 * 0.12, w16 * 0.6 + w32 * 0.4, pf);
  }
`

/**
 * Where there is cloud, and how thick.
 *
 * FAR_FIELD is defined for the view from the ship and not for the shadow map:
 * past the edge of the painted field the same map is read again turned and
 * shrunk, so that the rows running out to the horizon are not the clouds
 * overhead a second time.
 */
const CLOUD_GLSL = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform sampler2D uWeather;
  const float BASE = ${f(CLOUD_BASE_M)};
  const float TOP = ${f(CLOUD_TOP_M)};

  float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }
  vec4 noise3(vec3 p) { return textureLod(uNoise, p, 0.0); }

  // r how much cloud, g how tall (of 3 km), b lift of the base.
  vec4 weatherAt(vec2 p) {
    vec4 w = textureLod(uWeather, p * ${f(1 / WEATHER_SPAN_M)} + 0.5, 0.0);
  #ifdef FAR_FIELD
    float far = smoothstep(18000.0, 26000.0, length(p));
    if (far > 0.0) {
      vec2 q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6) * ${f(1.55 / WEATHER_SPAN_M)};
      vec4 v = textureLod(uWeather, q + vec2(0.17, 0.63), 0.0);
      v.g *= 0.72;
      w = mix(w, v, far);
    }
  #endif
    return w;
  }

  // How far inside a cloud a point is, very roughly in metres; negative is
  // outside. The painted field gives a flat-bottomed mound, and three sizes of
  // bulge are then added to its surface, each about half as tall as it is wide.
  // That, and not a threshold on noise, is what a cumulus is: a heap of heaps.
  // The finest bulges, added in crust(), stand out at most this much.
  const float CRUST = 26.0;
  // How soft an edge has to be not to look torn, given how far away it is.
  float blur = 0.0;
  float relief = 0.0; // of the last point asked about: + on a bulge, - in a crease
  float cloudHeap(vec3 p, float h, out float nh) {
    nh = 0.0;
    vec4 w = weatherAt(p.xz);
    if (w.r < 0.01) return -1000.0;
    float tall = max(w.g * 3000.0, 90.0);
    float up = h - BASE - w.b * ${f(BASE_LIFT_M)} - (1.0 - w.r) * 60.0;
    if (up < 0.0 || up > tall * 1.7) return -1000.0;
    // Bulges in proportion, or a small cloud would be all bulge.
    float k = min(1.0, tall / 900.0);
    if (tall * (w.r - pow(up / tall, 1.7)) * 0.8 < -380.0 * k) return -1000.0;
    vec4 n = noise3(p / 2900.0);
    float big = n.r - 0.42;
    // Pushed about by the size above, so that the cells never read as cells.
    float mid = noise3(p / 1870.0 + vec3(n.a, n.b, n.g) * 0.16 + 0.37).g - 0.46;
    relief = mid + big * 0.35;
    mid *= mid > 0.0 ? 0.85 : 1.25;
    // The base is level, not machined: it sags where the cloud is heaviest.
    up -= (90.0 + 190.0 * mid - 130.0 * big) * k;
    nh = up / tall;
    if (up < 0.0) return up - CRUST;
    float heap = tall * (w.r - pow(nh, 1.7)) * 0.8 - 120.0 * k;
    heap += (big * 700.0 + mid * 640.0 * (0.35 + 0.65 * min(nh * 3.0, 1.0))) * k;
    return heap;
  }

  float crust(vec3 p, float nh) {
    vec4 e = noise3(p / 560.0);
    // Heaped on top, torn underneath and at the hem.
    float n = mix(0.9 - e.g, e.g, clamp(nh * 5.0, 0.15, 1.0)) - 0.45;
    // Creases go deeper than the bulges between them stand out. The other way
    // round, the tips of the bulges come off as crumbs.
    return n * (n > 0.0 ? 50.0 : 120.0) * 26.0 / (26.0 + blur * 0.6);
  }

  // Extinction per metre from depth inside the cloud.
  float thickness(float depth, float nh) {
    float soft = mix(110.0, 46.0, clamp(nh * 3.0, 0.0, 1.0)) + blur;
    float d = clamp(depth / soft, 0.0, 1.0);
    return d * d * (3.0 - 2.0 * d) * mix(0.040, 0.075, clamp(nh * 1.5, 0.0, 1.0)) * smoothstep(0.0, 0.05, nh);
  }

  float cloudDensity(vec3 p, float h, bool fine) {
    float nh;
    float depth = cloudHeap(p, h, nh);
    if (depth < -CRUST) return 0.0;
    if (fine) depth += crust(p, nh);
    return thickness(depth, nh);
  }
`

/** The empty sky: smooth, so it is worked out once at a modest size. */
const CLEAR_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uEncode;
  const vec3 SUN = ${v3(sunDirection.toArray())};
  const vec3 SUN_E = ${v3([SUN_IRRADIANCE, SUN_IRRADIANCE, SUN_IRRADIANCE])};
  const float RE = ${f(EARTH_R)};
  const float RT = ${f(EARTH_R + ATMO_TOP)};
  const vec3 BR = ${v3(BETA_R)};
  const vec3 BO = ${v3(BETA_O)};
  const float BM = ${f(BETA_M)};
  const float EYE = 60.0;

  vec3 sunDepth(float h, float mu) {
    float r0 = RE + h, b = r0 * mu;
    float disc = b * b - r0 * r0 + RT * RT;
    float len = -b + sqrt(disc);
    vec3 od = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) / 8.0, c = float(i + 1) / 8.0;
      float t = (a * a + c * c) * 0.5 * len, ds = (c * c - a * a) * len;
      float hh = sqrt(r0 * r0 + t * t + 2.0 * r0 * t * mu) - RE;
      od += (BR * exp(-hh / ${f(H_R)}) + BM * 1.1 * exp(-hh / ${f(H_M)})
           + BO * max(0.0, 1.0 - abs(hh - 25000.0) / 15000.0)) * ds;
    }
    return od;
  }

  void main() {
    float az = (vUv.x - 0.5) * 6.2831853;
    float el = vUv.y * vUv.y * 1.5707963;
    vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
    float mu = max(d.y, 0.002), r0 = RE + EYE, b = r0 * mu;
    float len = -b + sqrt(b * b - r0 * r0 + RT * RT);
    float c = dot(d, SUN);
    const float g = ${f(MIE_G)};
    float pr = 0.0596831 * (1.0 + c * c);
    float pm = 0.1193662 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
    vec3 od = vec3(0.0), L = vec3(0.0);
    const int N = 40;
    for (int i = 0; i < N; i++) {
      float a = float(i) / float(N), e = float(i + 1) / float(N);
      float t = (a * a + e * e) * 0.5 * len, ds = (e * e - a * a) * len;
      float r = sqrt(r0 * r0 + t * t + 2.0 * r0 * t * mu);
      float h = max(r - RE, 0.0);
      float dr = exp(-h / ${f(H_R)}), dm = exp(-h / ${f(H_M)});
      vec3 Ts = exp(-sunDepth(h, (r0 * SUN.y + t * c) / r));
      vec3 ext = BR * dr + BM * 1.1 * dm;
      vec3 T = exp(-(od + ext * ds * 0.5));
      vec3 S = Ts * (BR * dr * pr + BM * dm * pm)
             + (BR * dr + BM * dm) * (0.35 + 0.65 * Ts) * ${v3(MULTI.map((m) => m / (4 * Math.PI)))};
      L += SUN_E * T * S * ds;
      od += ext * ds;
    }
    if (uEncode > 0.0) L = sqrt(clamp(L / uEncode, 0.0, 1.0));
    gl_FragColor = vec4(L, 1.0);
  }
`

const SKY_FRAG = /* glsl */ `
  #define FAR_FIELD
  varying vec2 vUv;
  ${HAZE_GLSL}
  ${CLOUD_GLSL}
  uniform sampler2D uClear;
  uniform float uEncode;
  uniform float uStep;
  uniform float uClouds;
  const vec3 SUN = ${v3(sunDirection.toArray())};
  const vec3 SUN_UP = ${v3(sunAtCloud)};
  const float RE = ${f(EARTH_R)};
  const float EYE = 60.0;

  float hg(float c, float g) {
    return 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
  }

  float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

  // Optical depth from a point toward the sun, through the cloud itself. Short
  // steps first: the shadow of one bulge on the next is what makes a cloud look
  // carved, and it is only tens of metres long.
  float lightDepth(vec3 p) {
    float od = 0.0, t = 0.0, s = 18.0;
    for (int i = 0; i < 9; i++) {
      vec3 q = p + SUN * (t + s * 0.5);
      if (i < 3) od += cloudDensity(q, q.y, true) * s;
      else {
        // A long step asks about a wide stretch of cloud, so it gets a soft
        // answer. A sharp one draws its own steps on the cloud as contours.
        float nh;
        float depth = cloudHeap(q, q.y, nh);
        od += clamp(depth / (1.9 * s) + 0.46, 0.0, 1.0) * 0.058 * s;
      }
      t += s; s *= 1.55;
    }
    return od;
  }

  // rgb: light from the clouds, a: how much of the sky shows through.
  vec4 clouds(vec3 d, vec3 sky) {
    if (d.y < 0.0015) return vec4(0.0, 0.0, 0.0, 1.0);
    // Distance to a shell, over a curved sea. Without the curvature the layer
    // runs out to infinity and piles up into a solid band on the horizon.
    float b = (RE + EYE) * d.y, r2 = (RE + EYE) * (RE + EYE);
    float t0 = -b + sqrt(b * b - r2 + (RE + BASE) * (RE + BASE));
    float t1 = -b + sqrt(b * b - r2 + (RE + TOP) * (RE + TOP));
    t1 = min(t1, ${f(CLOUD_FAR_M)});
    if (t0 > t1) return vec4(0.0, 0.0, 0.0, 1.0);

    float cosA = dot(d, SUN);
    // Light that has bounced further has been absorbed less and has forgotten
    // which way it was going: four steps from a sharp forward peak to nearly
    // even. The peak is what lights up a thin edge in front of the sun.
    float ph0 = mix(min(hg(cosA, 0.80), 2.4), hg(cosA, -0.20), 0.50);
    float ph1 = mix(hg(cosA, 0.45), hg(cosA, -0.12), 0.45);
    float ph2 = mix(hg(cosA, 0.22), hg(cosA, -0.06), 0.45);
    ph1 *= mix(0.60, 1.0, smoothstep(-1.0, 0.2, cosA));
    ph0 *= mix(0.80, 1.0, smoothstep(-1.0, 0.2, cosA));
    // Edges are dark with the sun behind you and bright with it in front.
    float powderAmount = mix(0.62, 0.12, smoothstep(-0.1, 0.8, cosA));

    float jitter = hash(gl_FragCoord.xy);
    float t = t0;
    float T = 1.0, tw = 0.0, ts = 0.0;
    vec3 L = vec3(0.0);
    // Strides through the clear air, and short steps once there is something to
    // see: a dense cloud is opaque within eighty metres, so almost all of the
    // work goes where the edge is.
    bool inside = false;
    float clear = 0.0, stride = 0.0;
    for (int i = 0; i < 420; i++) {
      if (t > t1 || T < 0.01) break;
      float fine = clamp(t * 0.0021, 11.0, 110.0) * uStep;
      float coarse = min(fine * 5.0, 260.0);
      blur = t * 0.0030;
      vec3 p = d * t;
      p.y += EYE + dot(p.xz, p.xz) * ${f(1 / (2 * EARTH_R))};
      if (!inside) {
        float nh;
        float depth = cloudHeap(p, p.y, nh);
        if (depth > -CRUST) {
          t = max(t - stride, t0) + fine * (jitter - 0.5) * 0.6;
          inside = true;
          clear = 0.0;
        } else {
          // Shorter strides near a cloud, or the thin hem of one falls between.
          stride = clamp((-depth - CRUST) * 0.4, fine, coarse);
          t += stride;
        }
        continue;
      }
      float rho = cloudDensity(p, p.y, t < 45000.0);
      float cavity = 1.0 - 0.42 * smoothstep(0.10, -0.24, relief);
      float ds = fine;
      if (rho > 1e-5) {
        clear = 0.0;
        // The first few metres are the ones you see, and how brightly they are lit
        // changes within them: tiptoe in, and stride once the edge is behind.
        ds *= 0.35 + (1.0 - T) * 1.8;
        float a = 1.0 - exp(-rho * ds);
        float od = lightDepth(p);
        float nh = clamp((p.y - BASE) / 1600.0, 0.0, 1.0);
        float beer = exp(-od) * ph0 * 0.95 + 0.46 * exp(-od * 0.30) * ph1
                   + 0.30 * exp(-od * 0.085) * ph2 + 0.10 * exp(-od * 0.022) * 0.0796;
        float powder = 1.0 - powderAmount * exp(-rho * 210.0 - od * 0.6);
        // The rest of the sky lights it from above, if the cloud lets it in.
        vec3 up = p + vec3(0.0, 90.0, 0.0);
        float odUp = cloudDensity(up, up.y, false) * 150.0;
        float open = exp(-odUp * 0.42);
        vec3 S = SUN_UP * 7.9 * beer * powder * cavity
               + vec3(0.165, 0.240, 0.370) * (0.24 + 0.76 * open) * (0.45 + 0.55 * nh)
               + vec3(0.030, 0.052, 0.070) * (1.0 - nh);
        L += T * a * S;
        tw += T * a * t; ts += T * a;
        T *= 1.0 - a;
      } else {
        clear += ds;
        if (clear > coarse) { inside = false; stride = 0.0; }
      }
      t += ds;
    }
    T = remap(T, 0.01, 1.0);
    float dist = tw / max(ts, 1e-4);
    // Air between here and there. Thinner than at the surface, on average.
    vec3 Ta = atmoTransmittance(dist * 0.85);
    // Half of the reddening is made good by light scattered back in on the way.
    Ta = mix(Ta, Ta.ggg, 0.5);
    L = L * Ta + (1.0 - T) * mix(sky, atmoHaze(normalize(vec3(d.x, 0.0, d.z))), 0.25) * (1.0 - Ta);
    float far = smoothstep(${f(CLOUD_FAR_M * 0.62)}, ${f(CLOUD_FAR_M * 0.98)}, dist);
    return vec4(L * (1.0 - far), mix(T, 1.0, far));
  }

  vec4 cirrus(vec3 d) {
    if (d.y < 0.02) return vec4(0.0);
    float t = 8600.0 / (d.y + 0.035);
    vec2 p = d.xz * t;
    vec2 q = vec2(p.x * 0.82 + p.y * 0.57, -p.x * 0.57 + p.y * 0.82);
    float cover = noise3(vec3(q / vec2(52000.0, 34000.0), 0.31)).a;
    float streak = noise3(vec3(q / vec2(21000.0, 3600.0), 0.62)).a;
    float fine = noise3(vec3(q / vec2(5200.0, 900.0), 0.13)).a;
    float a = smoothstep(0.50, 0.80, cover) * smoothstep(0.34, 0.86, streak * 0.7 + fine * 0.3);
    a *= smoothstep(0.02, 0.22, d.y) * 0.42;
    float c = dot(d, SUN);
    vec3 L = SUN_UP * (0.10 + 0.9 * hg(c, 0.62)) * 0.9 + vec3(0.12, 0.16, 0.22);
    return vec4(L, a);
  }

  void main() {
    float az = (vUv.x - 0.5) * 6.2831853;
    float el = vUv.y * vUv.y * 1.5707963;
    vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
    vec3 col = textureLod(uClear, vUv, 0.0).rgb;
    if (uEncode > 0.0) col *= col * uEncode;
    float open = 1.0;
    if (uClouds > 0.5) {
      vec4 ci = cirrus(d);
      vec3 sky = mix(col, ci.rgb, ci.a);
      vec4 cl = clouds(d, col);
      col = sky * cl.a + cl.rgb;
      open = cl.a * (1.0 - ci.a * 0.5);
    }
    if (uEncode > 0.0) col = sqrt(clamp(col / uEncode, 0.0, 1.0)) + (hash(gl_FragCoord.xy + 31.0) - 0.5) / 255.0;
    gl_FragColor = vec4(min(col, vec3(60.0)), open);
  }
`

const SHADOW_FRAG = /* glsl */ `
  varying vec2 vUv;
  ${CLOUD_GLSL}
  void main() {
    vec3 s = ${v3(sunDirection.toArray())};
    vec2 g = (vUv - 0.5) * ${f(WEATHER_SPAN_M)};
    float od = 0.0;
    for (int i = 0; i < 28; i++) {
      float h = BASE + (float(i) + 0.5) / 28.0 * (TOP - BASE);
      vec3 p = vec3(g.x, 0.0, g.y) + s * (h / s.y);
      od += cloudDensity(p, h, false) * (TOP - BASE) / 28.0 / s.y;
    }
    gl_FragColor = vec4(vec3(mix(0.24, 1.0, exp(-od * 0.5))), 1.0);
  }
`

/** What a metal surface sees: the panorama above, a plausible sea below. */
const ENV_FRAG = /* glsl */ `
  varying vec3 vDir;
  ${ATMO_GLSL}
  void main() {
    vec3 d = normalize(vDir);
    vec3 col;
    if (d.y > 0.0) {
      col = skyRadiance(d, 1.0);
    } else {
      float f = 0.02 + 0.98 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 5.0);
      // Rough water: the whole sky smeared together, not a mirror image of it.
      vec3 r = vec3(d.x, max(-d.y, 0.2), d.z);
      col = mix(vec3(0.016, 0.066, 0.098), skyRadiance(normalize(r), 6.5), f);
      // The sun's path on the water, broken up over a wide patch.
      vec3 m = normalize(vec3(uSunDir.x, -uSunDir.y, uSunDir.z));
      col += uSunColor * 0.045 * exp((dot(d, m) - 1.0) * 14.0);
    }
    gl_FragColor = vec4(min(col, vec3(24.0)), 1.0);
  }
`

/* ------------------------------------------------------------------ */

/**
 * Every cumulus in the sky: the big ones placed by world/cloudField.js, and a
 * scatter of fair-weather puffs between and beyond them.
 *
 * The small ones do two jobs. Twenty large clouds and nothing else look like
 * twenty objects; and seen edge-on toward the horizon it is the small ones that
 * line up into the ragged white rows that say how far away the horizon is.
 *
 * They run in streets, the way trade cumulus does, and like the big ones they
 * are placed by their BASE, which may not be below the ceiling.
 *
 * @returns {Array<{x:number,y:number,z:number,w:number,h:number}>} `y` is the
 *          centre, as in cumulusField()
 */
export function skyCumulus(clumps) {
  const big = cumulusField(clumps)
  const out = big.slice()
  const rand = rng(0xf1e1d)
  const wind = 0.62
  const cos = Math.cos(wind)
  const sin = Math.sin(wind)
  for (let i = 0; i < 480; i++) {
    const along = (rand() - 0.5) * WEATHER_SPAN_M
    // Streets about 4 km apart, ragged enough that you notice only from afar.
    const lane = Math.round((rand() - 0.5) * 13)
    const across = (lane + (rand() + rand() + rand() - 1.5) * 0.62) * 4000
    const gap = Math.sin(along / 2900 + lane * 2.4) + 0.6 * Math.sin(along / 1130 + lane * 5.1)
    if (gap < rand() * 1.5 - 0.95) continue
    const size = 420 + 1500 * rand() ** 2.4
    const h = size * (0.24 + 0.2 * rand())
    const base = (CLOUD_BASE_FT + 150 + rand() * 500) * FT_TO_M
    const w = size * (1.2 + 0.7 * rand())
    const puff = (shift, k) => {
      const a = along + shift * w
      out.push({ x: a * cos - across * sin, y: base + (h * k) / 2, z: a * sin + across * cos, w: w * k, h: h * k, small: true })
    }
    puff(0, 1)
    // A small one on its own is a cone. In company, on one base, it is a cloud.
    if (size < 1000) {
      puff(0.5, 0.7)
      puff(-0.5, 0.5)
    }
  }
  return out
}

/**
 * Paint the cumulus into a map the raymarcher can look things up in.
 * R how much cloud, G how tall (of 3 km), B how far above the lowest base.
 */
function weatherTexture(clumps, size = 1024) {
  const n = size * size
  const cover = new Float32Array(n)
  const top = new Float32Array(n)
  const base = new Float32Array(n)
  const weight = new Float32Array(n)
  for (const p of skyCumulus(clumps)) {
    const cu = (p.x / WEATHER_SPAN_M + 0.5) * size
    const cv = (p.z / WEATHER_SPAN_M + 0.5) * size
    // Pulled in overhead, where the gaps between clouds are what makes the sky
    // scattered rather than overcast; left wide in the distance.
    const away = Math.min(1, Math.max(0, (Math.hypot(p.x, p.z) - 2000) / 7000))
    const r = ((p.w * (p.small ? 0.52 : 0.27 + 0.29 * away)) / WEATHER_SPAN_M) * size
    const lift = (p.y - p.h / 2 - CLOUD_BASE_M) / BASE_LIFT_M
    // Painted wider than the cloud is, so that neighbours share one base. Left
    // at each puff's own height they overlap into a stack of saucers.
    const R = r * (p.small ? 1.3 : 2.0)
    const R2 = R * R
    const r2 = r * r
    for (let j = Math.ceil(cv - R); j <= cv + R; j++) {
      const row = ((j + size) % size) * size
      for (let i = Math.ceil(cu - R); i <= cu + R; i++) {
        const d2 = (i - cu) ** 2 + (j - cv) ** 2
        if (d2 >= R2) continue
        const k = row + ((i + size) % size)
        const w = (1 - d2 / R2) ** 2 + 1e-4
        base[k] += lift * w
        weight[k] += w
        if (d2 >= r2) continue
        const root = Math.sqrt(1 - d2 / r2)
        cover[k] = Math.max(cover[k], root * (0.45 + 0.55 * root))
        top[k] = Math.max(top[k], (p.h * (p.small ? 0.9 : 0.84) * (0.45 + 0.65 * root)) / 3000)
      }
    }
  }
  // The deck is lit by the sun and nothing dims it, so nothing may stand in
  // front of the sun: a clear lane, along the line from the ship to it.
  const sx = sunDirection.x / Math.hypot(sunDirection.x, sunDirection.z)
  const sz = sunDirection.z / Math.hypot(sunDirection.x, sunDirection.z)
  const near = CLOUD_BASE_M / Math.tan(ENV.SUN_ELEVATION_DEG * DEG)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i / size - 0.5) * WEATHER_SPAN_M
      const z = (j / size - 0.5) * WEATHER_SPAN_M
      const along = Math.max(near * 0.8, Math.min(near * 3.4, x * sx + z * sz))
      const off = Math.hypot(x - sx * along, z - sz * along)
      if (off > 2000) continue
      const t = Math.max(0, (off - 500) / 1500)
      cover[j * size + i] *= t * t * (3 - 2 * t)
    }
  }
  // Everything so far is round, and round clouds look like bowls of popcorn. Read
  // it back through rippled glass, and raise some parts of a cloud over others.
  // All of it repeats with the map: whole numbers of waves across it.
  const TAB = 4096
  const sine = Float32Array.from({ length: TAB }, (_, i) => Math.sin((i / TAB) * Math.PI * 2))
  const wave = (turns) => sine[((turns * TAB) | 0) & (TAB - 1)]
  const texel = size / WEATHER_SPAN_M
  const data = new Uint8Array(n * 4)
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let j = 0; j < size; j++) {
    const z = j / size + 8
    for (let i = 0; i < size; i++) {
      const x = i / size + 8
      const a = wave(17 * x + 9 * z + 0.35 * wave(23 * z - 11 * x))
      const b = wave(21 * z - 8 * x + 0.35 * wave(19 * x + 14 * z))
      const c = wave(47 * x - 31 * z + 0.4 * a)
      const d = wave(43 * z + 37 * x + 0.4 * b)
      const u = (i + (a * 430 + c * 70) * texel + size) & (size - 1)
      const v = (j + (b * 430 + d * 70) * texel + size) & (size - 1)
      const from = v * size + u
      const k = (j * size + i) * 4
      data[k] = byte(cover[from])
      data[k + 1] = byte(top[from] * (0.94 + 0.16 * a * b + 0.07 * c))
      data[k + 2] = byte((weight[from] ? base[from] / weight[from] : 0.4) * 0.55)
      data[k + 3] = 255
    }
  }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

/**
 * How much of the sky to paint this frame.
 *
 * The same patch of cloud takes a desktop card half a millisecond and an old
 * phone twenty, and a machine that is given more than it can draw does not say
 * so: the work queues up and the whole program goes sticky a few frames later.
 * So each batch is followed by a fence, no new batch goes out until the last
 * one has come back, and the batch grows while they come back promptly and
 * halves when one does not. No WebGL in here, so that it can be tested.
 */
export class BakePacer {
  constructor({ start = 4, max = 96 } = {}) {
    this.max = max
    this.size = Math.min(start, max)
    this.waits = 0
  }

  /**
   * Once a frame.
   * @param {boolean} idle has the GPU finished the previous batch?
   * @param {number} dt the last frame, ms
   * @returns {number} how many patches to draw now
   */
  next(idle, dt) {
    if (!idle) {
      this.waits++
      // A fence that never comes back must not leave the coarse sky up for good.
      if (this.waits < 90) return 0
    }
    // Where a frame takes a fifth of a second without any help from the sky, one
    // patch a frame would take minutes and save nothing you could feel.
    const least = Math.max(1, Math.floor(dt / 30))
    if (this.waits > 1 || dt > 45) this.size = Math.max(least, this.size >> 1)
    else if (this.waits === 0) this.size = Math.min(this.max, this.size + Math.max(1, this.size >> 3))
    this.waits = 0
    return this.size
  }
}

/** Can this context draw to a half-float texture? Nearly all can. */
function canRenderFloat(renderer) {
  const e = renderer.extensions
  return e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float')
}

/** Brightest sky an 8-bit panorama can hold, where that is all there is. */
const LDR_RANGE = 6

export class Atmosphere {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {object} [quality] skyWidth (panorama width), skySteps, cloudClumps
   */
  constructor(renderer, quality = {}) {
    patchFog()
    this.renderer = renderer
    this.quality = quality
    this.sunDir = sunDirectionFromEnv()
    /** Irradiance at sea level, linear. Also the DirectionalLight's colour. */
    this.sunColor = new THREE.Color().fromArray(sunRadiance)
    /** False on the rare machine that has to make do with an 8-bit sky. */
    this.hdr = canRenderFloat(renderer)
    const encode = this.hdr ? 0 : LDR_RANGE

    this._cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
    this._quad.frustumCulled = false
    this._scene = new THREE.Scene()
    this._scene.add(this._quad)

    this.weather = weatherTexture(quality.cloudClumps)
    this.width = quality.skyWidth ?? 4096
    this._tilesX = this.width / PATCH
    this._tilesY = this.width / 4 / PATCH

    this.skyMaterial = this._material(SKY_FRAG, {
      uNoise: { value: null },
      uWeather: { value: this.weather },
      uClear: { value: null },
      uEncode: { value: encode },
      uStep: { value: 1 },
      uClouds: { value: 1 },
    })
    this.uniforms = {
      uSkyMap: { value: null },
      uCloudShadow: { value: null },
      uSkyRange: { value: encode },
      uSunDir: { value: this.sunDir },
      uSunColor: { value: new THREE.Vector3().fromArray(sunRadiance) },
    }

    this.rebake()

    // Everything baked lives in GPU memory and nowhere else. When a phone takes
    // the context away and gives it back, three.js re-uploads what it has a copy
    // of; these it can only recreate empty, which is a black sky. three's own
    // listener was added first, so by the time this runs it is ready to draw.
    this._onRestored = () => {
      // What the old context held went with it. Letting go of the handles is all
      // there is to do; freeing them in the new one is an error apiece.
      this.noise = this.clear = this.shadow = this.sky = this._pending = this._env = this._fence = null
      this.rebake()
    }
    renderer.domElement.addEventListener('webglcontextrestored', this._onRestored)
  }

  /**
   * Paint it all again: the noise, the shadows, a coarse sky at once and the
   * good one over the next few seconds.
   */
  rebake() {
    this._freeBaked()
    this._bakeNoise(this.quality.noiseSize ?? 128)
    this.skyMaterial.uniforms.uNoise.value = this.noise.texture

    this.clear = this._skyTarget(768, 256, false)
    const clearMat = this._material(CLEAR_FRAG, { uEncode: { value: this.uniforms.uSkyRange.value } })
    this._draw(clearMat, this.clear)
    clearMat.dispose()
    this.skyMaterial.uniforms.uClear.value = this.clear.texture

    this.shadow = new THREE.WebGLRenderTarget(512, 512, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    })
    this.shadow.texture.wrapS = this.shadow.texture.wrapT = THREE.RepeatWrapping
    const shadowMat = this._material(SHADOW_FRAG, {
      uNoise: { value: this.noise.texture },
      uWeather: { value: this.weather },
    })
    this._draw(shadowMat, this.shadow)
    shadowMat.dispose()
    this.uniforms.uCloudShadow.value = this.shadow.texture

    const first = this._skyTarget(768, 192)
    this.skyMaterial.uniforms.uStep.value = 4
    this._draw(this.skyMaterial, first)
    this._use(first)

    this._pending = null
    this._tile = 0
    this._pacer = new BakePacer({ start: 2 * (this.quality.skyTilesPerFrame ?? 2) })
    this._fence = null
    this._then = 0
    this.done = false
  }

  _freeBaked() {
    this.noise?.dispose()
    this.clear?.dispose()
    this.shadow?.dispose()
    this._pending?.dispose()
    this._pending = null
    this._dropFence()
  }

  /** The colour things fade to in a direction, for anything that is not a shader. */
  get hazeColor() {
    return new THREE.Color().fromArray(skyRadianceCPU(new THREE.Vector3(1, 0.02, 0).normalize(), this.sunDir))
  }

  _material(fragmentShader, uniforms) {
    return new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  }

  _draw(material, target, layer = 0) {
    const r = this.renderer
    const was = { target: r.getRenderTarget(), auto: r.autoClear, xr: r.xr.enabled, shadow: r.shadowMap.autoUpdate }
    r.xr.enabled = false
    r.shadowMap.autoUpdate = false
    r.autoClear = false
    this._quad.material = material
    r.setRenderTarget(target, layer)
    r.render(this._scene, this._cam)
    r.setRenderTarget(was.target)
    r.autoClear = was.auto
    r.xr.enabled = was.xr
    r.shadowMap.autoUpdate = was.shadow
  }

  _bakeNoise(n) {
    this.noise = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false })
    const t = this.noise.texture
    t.format = THREE.RGBAFormat
    t.type = THREE.UnsignedByteType
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
    const m = this._material(NOISE_FRAG, { uSlice: { value: 0 } })
    for (let i = 0; i < n; i++) {
      m.uniforms.uSlice.value = (i + 0.5) / n
      this._draw(m, this.noise, i)
    }
    m.dispose()
  }

  _skyTarget(w, h, mips = true) {
    const t = new THREE.WebGLRenderTarget(w, h, {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: mips,
      minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    t.texture.wrapS = THREE.RepeatWrapping
    t.texture.wrapT = THREE.ClampToEdgeWrapping
    return t
  }

  _use(target) {
    const old = this.sky
    this.sky = target
    this.uniforms.uSkyMap.value = target.texture
    this._bakeEnvironment()
    old?.dispose()
  }

  /**
   * The scene's image-based light: everything shiny reflects this. Null without
   * float targets, which three's filter cannot do without; see SceneRoot.
   */
  _bakeEnvironment() {
    if (!this.hdr) {
      this.environment = null
      return
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: ENV_FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    })
    const scene = new THREE.Scene()
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), mat)
    scene.add(ball)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const old = this._env
    this._env = pmrem.fromScene(scene, 0, 0.1, 100)
    this.environment = this._env.texture
    pmrem.dispose()
    ball.geometry.dispose()
    mat.dispose()
    this.onEnvironment?.(this.environment)
    old?.dispose()
  }

  _dropFence() {
    if (this._fence) this.renderer.getContext().deleteSync?.(this._fence)
    this._fence = null
  }

  /** Has the GPU caught up with the last batch? */
  _idle() {
    if (!this._fence) return true
    const gl = this.renderer.getContext()
    const s = gl.getSyncParameter(this._fence, gl.SYNC_STATUS)
    if (s === gl.UNSIGNALED) return false
    this._dropFence()
    return true
  }

  /**
   * Draw a few more patches of the good sky. Call once a frame; does nothing
   * once the sky is finished.
   * @returns {boolean} true on the frame the finished sky goes in
   */
  update(now = performance.now()) {
    if (this.done || this.renderer.getContext().isContextLost()) return false
    const dt = this._then ? now - this._then : 16
    this._then = now
    const n = this._pacer.next(this._idle(), dt)
    if (!n) return false
    this._dropFence()
    const finished = this._paint(n)
    if (!finished) {
      const gl = this.renderer.getContext()
      this._fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
    }
    return finished
  }

  _paint(count) {
    const total = this._tilesX * this._tilesY
    if (!this._pending) {
      this._pending = this._skyTarget(this.width, this.width / 4)
      this._pending.scissorTest = true
      this._pending.texture.generateMipmaps = false
      this.skyMaterial.uniforms.uStep.value = 150 / (this.quality.skySteps ?? 150)
    }
    const p = this._pending
    // Runs along a row go out as one strip: fewer draws for the same pixels.
    while (count > 0 && this._tile < total) {
      const x = this._tile % this._tilesX
      const run = Math.min(count, this._tilesX - x)
      p.scissor.set(x * PATCH, Math.floor(this._tile / this._tilesX) * PATCH, run * PATCH, PATCH)
      this._tile += run
      count -= run
      // Mipmaps are made once the last patch is down, not after every one.
      if (this._tile === total) p.texture.generateMipmaps = true
      this._draw(this.skyMaterial, p)
    }
    if (this._tile < total) return false
    p.scissorTest = false
    this.done = true
    this._pending = null
    this._use(p)
    return true
  }

  /** All of it, now. For screenshots and tests. */
  finish() {
    while (!this.done) this._paint(64)
    this._dropFence()
  }

  dispose() {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this._onRestored)
    this._freeBaked()
    this.weather.dispose()
    this.sky?.dispose()
    this._env?.dispose()
    this.skyMaterial.dispose()
    this._quad.geometry.dispose()
  }
}
