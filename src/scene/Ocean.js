import * as THREE from 'three'

import { ENV } from '../config/constants.js'
import { ATMO_GLSL } from './Atmosphere.js'
import { OceanWaves, PATCH_M } from './OceanWaves.js'
import { SHIP_GLSL, ShipWakes, WAKE_GLSL, WRAP_M } from './Wake.js'
import { DEG } from '../util/units.js'

/**
 * The sea.
 *
 * OceanWaves.js works out the shape of the water and Wake.js what the ships
 * have done to it. This file draws it: one surface from under the camera to the
 * horizon, sixty kilometres off, lit by the same sky as everything else.
 *
 * THE MESH is a set of nested square grids centred on the camera, each with
 * cells twice the size of the one inside it. Every grid is snapped to its own
 * spacing in the WORLD, and toward its outer edge its odd vertices slide onto
 * the even ones until it matches the next grid out exactly. Without the first,
 * crests crawl under the aeroplane as it moves; without the second there is a
 * crack, or a pop, at every ring.
 *
 * It curves with the Earth, because from 800 feet the horizon is a real edge
 * half a degree below eye level and not a fade to nothing.
 *
 * THE SHADING rests on one idea: a pixel of distant sea is not one mirror but
 * thousands of tilted ones, and what it looks like depends on the spread of
 * their tilts. The slope textures carry that spread (see OceanWaves.js), and it
 * drives the glitter path, the sharpness of the reflected sky and how reflective
 * the water is near the horizon. Nothing is faded by distance to stop it
 * sparkling, because nothing sparkles.
 */

/** The curve starts a little way out, so nearby ships sit exactly at y = 0. */
const FLAT_M = 3000
const EARTH_R = 6371000

/**
 * Metres of sideways bend in the largest patch, so that its repeats do not line
 * up in rows. The same function in both stages, or the light would come off
 * waves that are somewhere else.
 */
const PATCH_GLSL = /* glsl */ `
  uniform vec2 uCam;          // the camera, x and z, wrapped to ${WRAP_M} m
  uniform vec2 uPatchAt[3];   // and wrapped to each patch
  vec2 bend(vec2 p) {
    const float T = ${((2 * Math.PI) / WRAP_M).toExponential(8)};
    vec2 w = (p + uCam) * T;
    return vec2(sin(w.y * 3.0 + 1.1) * 52.0 + sin(w.x * 5.0 + w.y * 4.0) * 26.0,
                sin(w.x * 4.0 + 2.3) * 47.0 + sin(w.y * 7.0 - w.x * 3.0 + 0.7) * 21.0);
  }
  vec2 patchUV0(vec2 p) { return (p + uPatchAt[0] + bend(p)) * ${(1 / PATCH_M[0]).toFixed(9)}; }
  vec2 patchUV1(vec2 p) { return (p + uPatchAt[1]) * ${(1 / PATCH_M[1]).toFixed(9)}; }
  vec2 patchUV2(vec2 p) { return (p + uPatchAt[2]) * ${(1 / PATCH_M[2]).toFixed(9)}; }
`

const vertexShader = /* glsl */ `
  ${PATCH_GLSL}
  ${SHIP_GLSL}
  attribute float aLevel;
  uniform float uCell;
  uniform float uBase;
  uniform float uHalfGrid;
  uniform vec2 uTexel;        // metres per texel of the two larger patches
  uniform sampler2D uDisp0;
  uniform sampler2D uDisp1;

  varying vec2 vStill;        // where this bit of water rests, from the camera
  varying vec3 vRel;          // and where it is now
  varying float vHeight;

  void main() {
    float s = uCell * exp2(uBase + aLevel);
    vec2 grid = position.xy;
    vec2 snap = mod(uCam, 2.0 * s);
    vec2 p = grid * s - snap;
    float d = max(abs(p.x), abs(p.y)) / s;
    float melt = clamp((d - uHalfGrid * 0.6) / (uHalfGrid * 0.4 - 4.0), 0.0, 1.0);
    grid -= mod(grid, 2.0) * melt;
    p = grid * s - snap;
    vStill = p;

    // Read the waves no finer than the grid can carry them.
    vec2 lod = max(log2(s / uTexel) + melt, 0.0);
    vec3 wave = textureLod(uDisp0, patchUV0(p), lod.x).xyz + textureLod(uDisp1, patchUV1(p), lod.y).xyz;
    vHeight = wave.y;

    vec3 q = vec3(p.x + wave.x, wave.y, p.y + wave.z);
    q.y += shipLift(q.xz);
    float out_ = max(length(p) - ${FLAT_M.toFixed(1)}, 0.0);
    q.y -= out_ * out_ / ${(2 * EARTH_R).toFixed(1)};
    vRel = vec3(q.x, q.y - cameraPosition.y, q.z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  ${ATMO_GLSL}
  ${PATCH_GLSL}
  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform sampler2D uSlope2;
  uniform sampler2D uNoise;
  uniform sampler2D uFoamTex;
  uniform vec2 uWind;         // the way it is blowing, x and z
  uniform float uSkyLight;    // irradiance from the sky, less the sun
  uniform float uHorizon;     // how far off the edge of the world is, metres
  // One pixel's step across the water.
  vec2 gStepX, gStepY;
  ${SHIP_GLSL}
  ${WAKE_GLSL}

  varying vec2 vStill;
  varying vec3 vRel;
  varying float vHeight;

  const float PI = 3.14159265;

  // Foam is a froth of bubbles, not white paint: as it thins it breaks into a
  // lace of filaments round dark cells, and a thin film of it is only half
  // white. x is how white, y how high it is piled, for the light to catch.
  vec2 froth(float cover, vec2 p, float px) {
    if (cover <= 0.004) return vec2(0.0);
    vec4 a = textureGrad(uFoamTex, p / 32.0, gStepX / 32.0, gStepY / 32.0);
    vec4 b = textureGrad(uFoamTex, p.yx / 8.0 + 0.37, gStepX.yx / 8.0, gStepY.yx / 8.0);
    vec4 c = textureGrad(uFoamTex, p / 128.0 + 0.19, gStepX / 128.0, gStepY / 128.0);
    // Evened out, so that 'cover' is honestly the fraction covered.
    vec3 r = pow(clamp((vec3(a.r, b.r, c.r) - 0.2) * 1.25, 0.0, 1.0), vec3(1.35));
    float v = clamp((dot(r, vec3(0.45, 0.22, 0.33)) - 0.5) * 1.7 + 0.5, 0.0, 1.0);
    float lace = smoothstep(0.86 - cover, 1.34 - cover, v);
    float even = clamp(cover * 0.9 - 0.04, 0.0, 1.0);
    float thick = mix(max(lace, even * even * 0.5), max(cover - 0.08, cover * cover * 0.6), smoothstep(0.8, 6.0, px));
    thick = min(thick, 1.0);
    float bubbles = mix(b.g, 0.7, smoothstep(0.01, 0.06, px));
    return vec2(thick * mix(0.80, 1.0, bubbles), v * thick);
  }

  // Smith's masking term for a Gaussian spread of slopes.
  float lambda(float c, float v) {
    float a = c / sqrt(max(2.0 * v * (1.0 - c * c), 1e-7));
    return a > 1.6 ? 0.0 : (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a);
  }

  void main() {
    float dist = length(vRel);
    vec3 ray = vRel / dist;
    vec3 V = -ray;
    vec2 at = vRel.xz;
    vec3 world = vec3(at.x + cameraPosition.x, 0.0, at.y + cameraPosition.z);
    gStepX = dFdx(vStill);
    gStepY = dFdy(vStill);
    float px = length(abs(gStepX) + abs(gStepY)) * 0.7;

    // ---- the big picture ------------------------------------------------
    // Wind is never even. Gusts roughen the water in patches and streaks, and
    // between them lie slicks where a film on the surface has killed the
    // ripples. From the air this is most of what there is to see.
    vec2 w = vStill + uCam;
    vec2 along = vec2(dot(w, uWind), dot(w, vec2(-uWind.y, uWind.x)));
    vec4 n0 = texture(uNoise, w / 4096.0);
    vec4 n1 = texture(uNoise, w / 1024.0 + n0.xy * 0.35);
    vec4 n2 = OCEAN_LITE ? n1.zwxy : texture(uNoise, vec2(w.x + w.y * 0.5, w.y - w.x * 0.5) / vec2(2048.0, 1024.0) + n0.zw * 0.2);
    float gust = clamp(0.5 + (n0.x - 0.5) * 1.5 + (n1.y - 0.5) * 1.3 + (n2.z - 0.5) * 0.7, 0.0, 1.0);
    float film = abs(n1.z - 0.5 + (n0.z - 0.5) * 0.45) * 2.0;
    float slick = (1.0 - smoothstep(0.02, 0.16, film)) * smoothstep(0.50, 0.66, n0.w * 0.65 + n2.x * 0.35);

    Wake wake = Wake(0.0, 0.0, 0.0, vec2(0.0), 0.0);
    for (int i = 0; i < SHIPS; i++) shipWake(i, at, wake);

    // ---- slopes, and the spread of the ones too small to see ------------
    vec4 s0 = texture(uSlope0, patchUV0(vStill));
    vec4 s1 = texture(uSlope1, patchUV1(vStill));
    vec4 s2 = texture(uSlope2, patchUV2(vStill));
    float smoothing = (1.0 - wake.calm) * (1.0 - 0.45 * slick);
    float g0 = mix(0.86, 1.10, gust) * (1.0 - 0.45 * wake.calm);
    float g1 = mix(0.62, 1.26, gust) * mix(1.0, smoothing, 0.8);
    float g2 = mix(0.45, 1.34, gust) * smoothing;
    vec2 slope = s0.xy * g0 + s1.xy * g1 + s2.xy * g2 + wake.slope;
    float lost = max(s0.z - dot(s0.xy, s0.xy), 0.0) * g0 * g0
               + max(s1.z - dot(s1.xy, s1.xy), 0.0) * g1 * g1
               + max(s2.z - dot(s2.xy, s2.xy), 0.0) * g2 * g2;
    // Per axis, plus ripples shorter than the smallest patch can hold.
    float var = lost * 0.5 + 0.0016 * g2 * g2 + 0.0005;
    float rough = sqrt(var);

    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
    float nv = dot(N, V);
    // Waves hide their own far sides, so a slope facing away is never seen.
    if (nv < 0.03) {
      N = normalize(N + V * (0.03 - nv));
      nv = max(dot(N, V), 0.03);
    }

    // ---- light ----------------------------------------------------------
    float cloud = cloudShadow(world);
    float blockedAt;
    float sun = 1.0;
    float ship = 0.0;
    float nearShip = 1e9;
    for (int i = 0; i < SHIPS; i++) nearShip = min(nearShip, length(at - uShip[i].xy) - uShipSize[i].x);
    if (nearShip < 420.0) sun = 1.0 - shipBlocks(at, uSunDir, 0.006, blockedAt);
    float lit = cloud * sun;
    vec3 E = uSunColor * uSunDir.y * lit;
    vec3 sky = vec3(0.62, 0.86, 1.18) * uSkyLight * mix(0.85, 1.0, cloud) * (1.0 - 0.55 * wake.lee);

    // ---- what is reflected ----------------------------------------------
    // Seen edge-on, the facets that face you are the ones tilted toward you,
    // so rough water shows sky from well above the horizon.
    vec2 toEye = V.xz / max(length(V.xz), 1e-4);
    float tanv = length(V.xz) / max(V.y, 0.02);
    float lean = var * tanv / (1.0 + 0.75 * rough * tanv);
    vec3 M = normalize(vec3(N.xz / max(N.y, 0.2) + toEye * lean, 1.0).xzy);
    vec3 R = reflect(ray, M);
    float dip = smoothstep(0.02, -0.22, R.y);
    R.y = abs(R.y) + 0.004;
    R = normalize(R);
    float size = float(textureSize(uSkyMap, 0).x);
    float lod = max(0.0, log2(rough * 2.2 * size / 6.2831853));
    vec3 mirror = skyRadiance(R, min(lod, 6.5));
    // A ray that comes off one wave into the next sees water, not sky.
    mirror *= (1.0 - 0.55 * dip) * mix(vec3(1.0), vec3(0.90, 0.98, 1.07), nv);
    // A phone's screen is too small to miss the hull's reflection.
    if (nearShip < 420.0 && !OCEAN_LITE) {
      ship = shipBlocks(at, R, 0.05 + rough * 1.1, blockedAt);
      vec3 steel = vec3(0.115, 0.125, 0.135) * (sky * 0.45 + E * 0.10) * mix(0.35, 1.0, smoothstep(0.0, 9.0, blockedAt));
      mirror = mix(mirror, steel, ship);
    }

    float f0 = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * rough)) / (1.0 + 22.7 * pow(rough, 1.5));

    // ---- the sun's path -------------------------------------------------
    vec3 H = normalize(V + uSunDir);
    vec2 need = -H.xz / H.y;
    vec2 off = need - slope;
    float gv = var + 0.0012;
    float D = exp(-dot(off, off) / (2.0 * gv)) / (2.0 * PI * gv);
    // Real slopes have longer tails than a bell curve: the stray sparks.
    float wide = gv * 3.2;
    D = D * 0.86 + 0.14 * exp(-dot(off, off) / (2.0 * wide)) / (2.0 * PI * wide);
    float hv = max(dot(H, V), 0.0);
    float fs = 0.02 + 0.98 * pow(1.0 - hv, 5.0);
    float cv = max(nv, 0.03);
    float mask = 1.0 / (1.0 + lambda(cv, gv) + lambda(uSunDir.y, gv));
    float h2 = H.y * H.y;
    vec3 glint = uSunColor * lit * fs * D * mask / (4.0 * h2 * h2 * cv) * (1.0 - ship);

    // ---- what comes up from below ---------------------------------------
    const vec3 DEEP = vec3(0.0026, 0.0190, 0.0415);
    const vec3 GREEN = vec3(0.006, 0.090, 0.092);
    // Light spreads sideways down there, so a shadow on the water is much softer
    // in the blue of it than on the surface.
    vec3 down = (uSunColor * uSunDir.y * cloud * mix(0.42, 1.0, sun) + sky) / PI;
    // No two miles of sea are quite the same colour.
    vec3 water = DEEP * (1.0 + (n0.w - 0.5) * vec3(0.9, 0.75, 0.30) + (n1.x - 0.5) * vec3(0.5, 0.45, 0.25));
    vec3 body = water * PI * down * 1.05;
    // Sunlight through the thin upper part of a wave, green against the navy.
    float thin = clamp(vHeight * 0.75 + 0.30, 0.0, 1.4);
    float through = pow(max(dot(uSunDir, vec3(ray.x, ray.y * 0.4, ray.z)), 0.0), 3.0);
    float facing = clamp(dot(slope, V.xz) * -1.0 + 0.12, 0.0, 1.0);
    body += GREEN * uSunColor * lit * thin * (0.055 + 0.60 * through * facing);
    // Whitecaps only where the wind is up. Sea state 2 has a few.
    float breaking = smoothstep(0.34, 0.72, gust) * (1.0 - wake.calm);
    float caps = s0.w * 1.15 + s1.w * smoothstep(0.05, 0.55, vHeight) * 0.9;
    float cover = clamp(caps * breaking * 1.45, 0.0, 1.2);
    // Bubbles under the surface scatter light straight back, and take on the
    // colour of the metre or two of water it crossed.
    float milk = 1.0 - exp(-wake.milk * 1.2 - cover * 0.7);
    body = mix(body, mix(vec3(0.050, 0.225, 0.290), vec3(0.27, 0.50, 0.54), milk * milk) * down, milk * 0.82);

    vec3 col = body * (1.0 - f0) + mirror * f0 + glint;

    // ---- white water ----------------------------------------------------
    vec2 cap = froth(cover, vStill + uCam, px);
    vec2 wash = froth(clamp(wake.foam, 0.0, 1.35), vStill + uCam, px);
    float white = 1.0 - (1.0 - cap.x) * (1.0 - wash.x);
    // Heaped froth shades itself: bright on top, grey-blue in the hollows.
    float pile = mix(0.52, 1.0, smoothstep(0.1, 0.85, max(cap.y, wash.y)));
    vec3 Nf = normalize(vec3(N.xz * 1.3, N.y).xzy);
    vec3 foamLight = (uSunColor * lit * max(dot(Nf, uSunDir), 0.0) * pile + sky * (0.6 + 0.4 * pile)) / PI;
    col = mix(col, vec3(0.80, 0.84, 0.86) * foamLight, white * 0.94);

    // ---- the air between ------------------------------------------------
    col = applyAerial(col, ray, dist);
    // And at the very edge, exactly what the dome shows there.
    vec3 edge = skyRadiance(normalize(vec3(ray.x, 0.0, ray.z)), 0.0);
    col = mix(col, edge, smoothstep(0.35, 0.98, dist / uHorizon));

    gl_FragColor = vec4(min(col, vec3(400.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** Exported for scripts/test-shaders.mjs, which has no other way to see them. */
export const OCEAN_SHADERS = { vertexShader, fragmentShader }

/* ------------------------------------------------------------------ *
 *  Two tiling pictures: broad noise, and foam.                        *
 * ------------------------------------------------------------------ */

const bakeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const HASH = /* glsl */ `
  vec2 hash2(vec2 p, float per) {
    p = mod(p, per);
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
`

const noiseFragment = /* glsl */ `
  varying vec2 vUv;
  ${HASH}
  float grad(vec2 p, float per, float seed) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float v = 0.0;
    for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 g = normalize(hash2(mod(i + o, per) + seed, 1e5) * 2.0 - 1.0 + 1e-4);
      vec2 w = mix(1.0 - u, u, o);
      v += w.x * w.y * dot(g, f - o);
    }
    return v;
  }
  float fbm(float seed) {
    float v = 0.0, a = 1.0, per = 4.0;
    for (int i = 0; i < 6; i++) { v += a * grad(vUv * per, per, seed + float(i) * 17.0); a *= 0.52; per *= 2.0; }
    return clamp(v * 0.62 + 0.5, 0.0, 1.0);
  }
  void main() { gl_FragColor = vec4(fbm(3.0), fbm(151.0), fbm(307.0), fbm(463.0)); }
`

const foamFragment = /* glsl */ `
  varying vec2 vUv;
  ${HASH}
  // Distance to the nearest wall between cells.
  float walls(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p);
    float a = 9.0, b = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 r = o + hash2(i + o, per) - f;
      float d = length(r);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return b - a;
  }
  float soft(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i, per).x, hash2(i + vec2(1, 0), per).x, u.x),
               mix(hash2(i + vec2(0, 1), per).x, hash2(i + vec2(1, 1), per).x, u.x), u.y);
  }
  void main() {
    vec2 q = vUv + (vec2(soft(vUv * 8.0, 8.0), soft(vUv * 8.0 + 4.0, 8.0)) - 0.5) * 0.10
                 + (vec2(soft(vUv * 24.0, 24.0), soft(vUv * 24.0 + 9.0, 24.0)) - 0.5) * 0.035;
    float big = 1.0 - smoothstep(0.0, 0.42, walls(q * 7.0, 7.0));
    float mid = 1.0 - smoothstep(0.0, 0.46, walls(q * 17.0, 17.0));
    float small = 1.0 - smoothstep(0.0, 0.50, walls(q * 43.0, 43.0));
    float clot = soft(vUv * 6.0, 6.0) * 0.5 + soft(vUv * 13.0, 13.0) * 0.3 + soft(vUv * 31.0, 31.0) * 0.2;
    float lace = max(big, mid * 0.86) * 0.55 + small * 0.22 + clot * 0.38;
    float bubble = 1.0 - smoothstep(0.1, 0.6, walls(vUv * 90.0, 90.0));
    gl_FragColor = vec4(clamp(lace, 0.0, 1.0), bubble, clot, 1.0);
  }
`

function bake(renderer, fragmentShader, size) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  })
  const material = new THREE.ShaderMaterial({
    vertexShader: bakeVertex,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1))
  renderer.setRenderTarget(was)
  quad.geometry.dispose()
  material.dispose()
  return target
}

/**
 * A square grid of integer points, `half` cells to a side from the middle.
 * With `hole`, the part the next grid in always covers is left out — one row
 * less than half of it, since the two snap to different spacings.
 */
function gridGeometry(half, hole, levels) {
  const side = 2 * half + 1
  const pos = new Float32Array(side * side * 3)
  for (let j = 0, k = 0; j < side; j++) {
    for (let i = 0; i < side; i++, k += 3) {
      pos[k] = i - half
      pos[k + 1] = j - half
    }
  }
  const index = []
  const lo = -half / 2 + 1
  const hi = half / 2
  for (let j = -half; j < half; j++) {
    for (let i = -half; i < half; i++) {
      if (hole && i >= lo && i < hi && j >= lo && j < hi) continue
      const a = (j + half) * side + i + half
      index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
    }
  }
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aLevel', new THREE.InstancedBufferAttribute(new Float32Array(levels), 1))
  geo.setIndex(index)
  geo.instanceCount = levels.length
  return geo
}

/** Smallest grid cell, metres. A power of two, so that the wrap is seamless. */
const CELL_M = 0.5
/** How far the surface has to reach: past the horizon from any pattern height. */
const REACH_M = 66000

export class Ocean {
  /**
   * @param {object} o
   * @param {import('./Atmosphere.js').Atmosphere} o.atmosphere
   * @param {THREE.WebGLRenderer} o.renderer
   * @param {object} [o.quality] oceanSegments (cells across each grid),
   *        oceanWaves (size of the wave transform), oceanLite (skip the costlier
   *        touches)
   */
  constructor({ atmosphere, renderer, quality = {} }) {
    this.group = new THREE.Group()
    this.group.name = 'Ocean'

    this.waves = new OceanWaves(renderer, { size: quality.oceanWaves ?? 256 })
    this.wakes = new ShipWakes()
    this.noise = bake(renderer, noiseFragment, 512)
    this.foam = bake(renderer, foamFragment, 1024)
    // Painted by the graphics card, so they go when the card's memory does, and
    // without them there is no wake and not a whitecap on the sea.
    this._canvas = renderer.domElement
    this._onRestored = () => {
      this.noise = bake(renderer, noiseFragment, 512)
      this.foam = bake(renderer, foamFragment, 1024)
      this.uniforms.uNoise.value = this.noise.texture
      this.uniforms.uFoamTex.value = this.foam.texture
    }
    this._canvas?.addEventListener('webglcontextrestored', this._onRestored)
    this.half = (quality.oceanSegments ?? 112) / 2

    const wind = ENV.WIND_FROM_DEG * DEG
    this.uniforms = {
      ...atmosphere.uniforms,
      ...this.wakes.uniforms,
      uCam: { value: new THREE.Vector2() },
      uPatchAt: { value: PATCH_M.map(() => new THREE.Vector2()) },
      uCell: { value: CELL_M },
      uBase: { value: 0 },
      uHalfGrid: { value: this.half },
      uTexel: { value: new THREE.Vector2(PATCH_M[0] / this.waves.size, PATCH_M[1] / this.waves.size) },
      uDisp0: this.waves.displacement[0],
      uDisp1: this.waves.displacement[1],
      uSlope0: this.waves.slope[0],
      uSlope1: this.waves.slope[1],
      uSlope2: this.waves.slope[2],
      uNoise: { value: this.noise.texture },
      uFoamTex: { value: this.foam.texture },
      uWind: { value: new THREE.Vector2(-Math.sin(wind), Math.cos(wind)) },
      uSkyLight: { value: 0.85 },
      uHorizon: { value: 50000 },
    }

    this.material = new THREE.ShaderMaterial({
      defines: { OCEAN_LITE: quality.oceanLite ? 'true' : 'false' },
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
    })

    const levels = Array.from({ length: 16 }, (_, i) => i + 1)
    this.meshes = [gridGeometry(this.half, false, [0]), gridGeometry(this.half, true, levels)].map((geo) => {
      const m = new THREE.Mesh(geo, this.material)
      m.frustumCulled = false
      // After the ships and the aeroplane, which hide a good deal of it.
      m.renderOrder = 5
      this.group.add(m)
      return m
    })
    this._time = 0
  }

  /**
   * @param {object} o
   * @param {number} o.elapsed seconds
   * @param {THREE.Camera} o.camera
   * @param {import('../world/Carrier.js').Carrier} o.carrier
   */
  update({ elapsed, camera, carrier }) {
    const eye = camera.position
    this._time = elapsed
    if (carrier) this.wakes.update(carrier, eye)

    // The mesh rides with the camera and is told where in the world that is.
    // Everything the shader handles is then a small number: at thirty
    // kilometres from the origin a 32-bit float cannot tell two neighbouring
    // ripples apart.
    this.group.position.set(eye.x, 0, eye.z)
    const wrap = (v, m) => ((v % m) + m) % m
    this.uniforms.uCam.value.set(wrap(eye.x, WRAP_M), wrap(eye.z, WRAP_M))
    PATCH_M.forEach((m, i) => {
      const d = this.waves.drift[i]
      this.uniforms.uPatchAt.value[i].set(wrap(eye.x + d.x, m), wrap(eye.z + d.y, m))
    })

    // From high up the finest grids are smaller than a pixel. Leave them out.
    const height = Math.max(eye.y, 1)
    const base = Math.max(0, Math.floor(Math.log2(height / 14)))
    this.uniforms.uBase.value = base
    const rings = Math.ceil(Math.log2(REACH_M / (CELL_M * 2 ** base * this.half)))
    this.meshes[1].geometry.instanceCount = Math.min(16, Math.max(1, rings))

    this.uniforms.uHorizon.value = Math.min(62000, FLAT_M + Math.sqrt(FLAT_M ** 2 + 2 * EARTH_R * height))
  }

  /**
   * Work out this frame's waves. Separate from update() because it draws, and
   * because a frame nobody will see does not need a sea.
   */
  simulate() {
    this.waves.update(this._time)
  }

  dispose() {
    this._canvas?.removeEventListener('webglcontextrestored', this._onRestored)
    for (const m of this.meshes) m.geometry.dispose()
    this.material.dispose()
    this.noise.dispose()
    this.foam.dispose()
    this.waves.dispose()
  }
}
