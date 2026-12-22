import * as THREE from 'three'

import { ENV } from '../config/constants.js'
import { DEG } from '../util/units.js'

/**
 * The shape of the sea, made the way the sea makes it.
 *
 * A handful of sine waves always looks like a handful of sine waves. A real
 * surface is tens of thousands of them, whose heights follow a well-measured
 * spectrum and whose speeds follow from their lengths, and the only affordable
 * way to add up that many is an inverse Fourier transform. So this does one on
 * the graphics card every frame (Tessendorf's method), three times over: once
 * for a patch half a kilometre across, once for ninety metres and once for
 * fifteen. Each owns its own band of wavelengths, so nothing is counted twice.
 *
 * What comes out, per patch, is two textures:
 *
 *   displacement   x, height, z of the surface, and the fold (below) in alpha
 *   slope          slope in x and z, slope squared, and foam
 *
 * SLOPE SQUARED IS NOT REDUNDANT. When a texture is shrunk for a distant pixel
 * its slopes average toward zero and the sea turns into a mirror, which is why
 * so many simulated oceans go glassy toward the horizon and glitter like tin
 * foil on the way. The mipmap of the square minus the square of the mipmap is
 * exactly the variance that was lost, and the shader puts it back as roughness.
 *
 * Foam comes from the fold: choppy waves pull the surface sideways toward the
 * crests, and where it is pulled so far that it doubles over, a wave is
 * breaking. What breaks leaves foam, which decays, so foam is a running total.
 */

const G = 9.81
/** Everything repeats after this long, so the phases never lose precision. */
export const LOOP_S = 600
/** Patch sizes, metres. Mutually awkward, so the repeats never line up. */
export const PATCH_M = [512, 93, 16.3]
/** How far the crests are pulled together. 1 is the linear-theory value. */
const CHOP = 1.15
/**
 * How far each patch folds before it breaks, and how fast it whitens past that.
 * Set against the measured spread of the fold: about one part in a hundred
 * of the surface at any moment, most of which Ocean.js then rejects for want of
 * wind, leaving the few whitecaps of sea state 2. The smallest patch only
 * ripples.
 */
const BREAKS = [[0.885, 11], [0.79, 9], [-9, 1]]

/** Cheap repeatable randomness: the same sea every time, or tests lie. */
function mulberry(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Energy per unit area of wavenumber space: a wind sea (JONSWAP) plus an old
 * swell from somewhere else, crossing it at an angle.
 */
export function makeSpectrum(seaState = ENV.SEA_STATE, windFromDeg = ENV.WIND_FROM_DEG) {
  // The wind that raises this sea state, not the five knots over the deck: the
  // sea remembers what blew this morning.
  const U = 1.6 + 2.15 * seaState
  const fetch = 32000
  const wp = 22 * Math.cbrt((G * G) / (U * fetch))
  const alpha = 0.076 * Math.pow((U * U) / (fetch * G), 0.22)
  const wind = Math.atan2(Math.cos(windFromDeg * DEG), -Math.sin(windFromDeg * DEG))

  const swellDir = wind + 52 * DEG
  const swellK = (2 * Math.PI) / 128
  const swellHs = 0.32 * seaState

  // Normalisation of the directional spread, tabulated once.
  const norms = new Float64Array(65)
  for (let i = 0; i <= 64; i++) {
    const s = i * 0.5
    let sum = 0
    for (let j = 0; j < 180; j++) sum += Math.pow(Math.abs(Math.cos((j / 180) * Math.PI)), 2 * s)
    norms[i] = 1 / (sum * ((2 * Math.PI) / 180))
  }

  return (kx, kz) => {
    const k = Math.hypot(kx, kz)
    if (k < 1e-5) return 0
    const w = Math.sqrt(G * k)
    const th = Math.atan2(kz, kx)

    const sigma = w <= wp ? 0.07 : 0.09
    const r = Math.exp(-((w - wp) ** 2) / (2 * sigma * sigma * wp * wp))
    const Sw = ((alpha * G * G) / w ** 5) * Math.exp(-1.25 * (wp / w) ** 4) * Math.pow(3.3, r)
    // Long waves run with the wind. Short ones run nearly every way, and that
    // is what keeps the surface from looking combed.
    const s = Math.max(1.1, w < wp ? 9 * (w / wp) ** 5 : 9 * (w / wp) ** -1.7)
    const D = norms[Math.min(64, Math.round(s * 2))] * Math.pow(Math.abs(Math.cos((th - wind) / 2)), 2 * s)
    // The very shortest are held up by surface tension and killed by viscosity.
    let S = ((Sw * D * 0.5 * Math.sqrt(G / k)) / k) * Math.exp(-((k / 90) ** 2))

    const dk = (k - swellK) / (swellK * 0.22)
    let da = th - swellDir
    da = Math.atan2(Math.sin(da), Math.cos(da)) / (13 * DEG)
    const area = swellK * swellK * 0.22 * 13 * DEG * 2 * Math.PI
    S += (((swellHs / 4) ** 2) / area) * Math.exp(-0.5 * (dk * dk + da * da))
    return S
  }
}

/** Which wavenumbers belong to patch i of a transform n across. */
function band(i, n) {
  const start = (p) => ((2 * Math.PI) / p) * 6
  return [
    i === 0 ? 0 : start(PATCH_M[i]),
    i === PATCH_M.length - 1 ? (Math.PI * n) / PATCH_M[i] : start(PATCH_M[i + 1]),
  ]
}

/** Starting amplitudes, all patches side by side: h0(k) and conj(h0(-k)). */
function initialSpectrum(n) {
  const C = PATCH_M.length
  const S = makeSpectrum()
  const rand = mulberry(240205)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
  const data = new Float32Array(C * n * n * 4)
  for (let c = 0; c < C; c++) {
    const dk = (2 * Math.PI) / PATCH_M[c]
    const [lo, hi] = band(c, n)
    const h = new Float32Array(n * n * 2)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const g1 = gauss()
        const g2 = gauss()
        // The Nyquist row has no partner to be symmetric with.
        if (i === n / 2 || j === n / 2) continue
        const kx = (i < n / 2 ? i : i - n) * dk
        const kz = (j < n / 2 ? j : j - n) * dk
        const k = Math.hypot(kx, kz)
        if (k < lo || k >= hi) continue
        const a = 0.5 * Math.sqrt(S(kx, kz)) * dk
        h[(j * n + i) * 2] = g1 * a
        h[(j * n + i) * 2 + 1] = g2 * a
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = (j * n * C + c * n + i) * 4
        const p = (j * n + i) * 2
        const q = (((n - j) % n) * n + ((n - i) % n)) * 2
        data[o] = h[p]
        data[o + 1] = h[p + 1]
        data[o + 2] = h[q]
        data[o + 3] = -h[q + 1]
      }
    }
  }
  return data
}

/* ------------------------------------------------------------------ *
 *  Shaders                                                            *
 * ------------------------------------------------------------------ */

const quadVertex = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/**
 * Advance every wave to the present and lay out the eight quantities wanted as
 * four complex pairs. The transform of a real field plus i times another real
 * field gives both back at once, which halves the work.
 */
const evolveFragment = /* glsl */ `
  layout(location = 0) out vec4 oA;
  layout(location = 1) out vec4 oB;
  uniform sampler2D uStart;
  uniform float uTime;
  uniform int uN;
  uniform vec3 uPatch;

  void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    int c = px.x / uN;
    ivec2 i = ivec2(px.x - c * uN, px.y);
    vec2 n = vec2(i) - vec2(greaterThanEqual(i, ivec2(uN / 2))) * float(uN);
    float len = c == 0 ? uPatch.x : (c == 1 ? uPatch.y : uPatch.z);
    vec2 k = n * 6.28318531 / len;
    float kl = max(length(k), 1e-6);

    // Deep water with surface tension, rounded to a whole number of cycles per
    // loop.
    const float W0 = 6.28318531 / ${LOOP_S.toFixed(1)};
    float w = floor(sqrt(${G} * kl * (1.0 + kl * kl * 7.4e-6)) / W0 + 0.5) * W0;
    float ph = w * uTime;
    float cs = cos(ph), sn = sin(ph);
    vec4 s = texelFetch(uStart, px, 0);
    // h0(k) e^(-iwt) + conj(h0(-k)) e^(+iwt): waves travel along +k.
    vec2 h = vec2(s.x * cs + s.y * sn, s.y * cs - s.x * sn)
           + vec2(s.z * cs - s.w * sn, s.w * cs + s.z * sn);
    vec2 ih = vec2(-h.y, h.x);
    vec2 d = k / kl;

    // (a) + i (b) for two hermitian spectra a and b.
    #define PAIR(a, b) ((a) + vec2(-(b).y, (b).x))
    oA = vec4(PAIR(ih * d.x, ih * d.y), PAIR(h, -h * k.x * d.y));
    oB = vec4(PAIR(ih * k.x, ih * k.y), PAIR(-h * k.x * d.x, -h * k.y * d.y));
  }
`

/** One pass of a Stockham transform: radix 4, or radix 2 for the odd one out. */
const fftFragment = /* glsl */ `
  layout(location = 0) out vec4 oA;
  layout(location = 1) out vec4 oB;
  uniform sampler2D uA;
  uniform sampler2D uB;
  uniform int uN;
  uniform int uSub;
  uniform int uRadix;
  uniform bool uVertical;

  vec4 turn(vec4 v, vec2 w) {
    return vec4(v.x * w.x - v.y * w.y, v.x * w.y + v.y * w.x,
                v.z * w.x - v.w * w.y, v.z * w.y + v.w * w.x);
  }
  void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    int base = uVertical ? 0 : (px.x / uN) * uN;
    int x = uVertical ? px.y : px.x - base;
    int span = uSub * uRadix;
    int inside = x % span;
    int j = (x / span) * uSub + inside % uSub;
    float ang = 6.28318531 * float(inside) / float(span);
    oA = vec4(0.0);
    oB = vec4(0.0);
    for (int r = 0; r < uRadix; r++) {
      int at = base + j + r * (uN / uRadix);
      ivec2 p = uVertical ? ivec2(px.x, at) : ivec2(at, px.y);
      vec2 w = vec2(cos(ang * float(r)), sin(ang * float(r)));
      oA += turn(texelFetch(uA, p, 0), w);
      oB += turn(texelFetch(uB, p, 0), w);
    }
  }
`

/** Unpack one patch, work out where it is breaking, and age the old foam. */
const resolveFragment = /* glsl */ `
  layout(location = 0) out vec4 oDisplace;
  layout(location = 1) out vec4 oSlope;
  uniform sampler2D uA;
  uniform sampler2D uB;
  uniform sampler2D uHistory;
  uniform int uN;
  uniform int uCascade;
  uniform float uDt;
  uniform vec3 uBreak;

  void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    ivec2 at = px + ivec2(uCascade * uN, 0);
    vec4 a = texelFetch(uA, at, 0);
    vec4 b = texelFetch(uB, at, 0);
    const float L = ${CHOP.toFixed(3)};
    float jx = 1.0 + L * b.z, jz = 1.0 + L * b.w, jc = L * a.w;
    float fold = jx * jz - jc * jc;
    // The slope of the surface as it ends up, not as it was before the crests
    // were drawn together.
    vec2 s = b.xy / max(vec2(jx, jz), 0.35);

    float was = texelFetch(uHistory, px, 0).a;
    float fresh = clamp((uBreak.x - fold) * uBreak.y, 0.0, 1.0);
    float foam = max(was * exp(-uDt / uBreak.z), fresh);

    oDisplace = vec4(a.x * L, a.z, a.y * L, fold);
    oSlope = vec4(s, dot(s, s), foam);
  }
`

/** Exported for scripts/test-shaders.mjs, which has no other way to see them. */
export const WAVE_SHADERS = { quadVertex, evolveFragment, fftFragment, resolveFragment }

/* ------------------------------------------------------------------ */

export class OceanWaves {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{size?: number}} [o] transform size, 128 or 256
   */
  constructor(renderer, { size = 256, forceStill = false } = {}) {
    this.renderer = renderer
    this.size = size
    this.patches = PATCH_M
    /** Metres each patch has drifted. Only the still fallback moves this way. */
    this.drift = PATCH_M.map(() => new THREE.Vector2())
    this.displacement = PATCH_M.map(() => ({ value: null }))
    this.slope = PATCH_M.map(() => ({ value: null }))

    const ext = renderer.extensions
    const full = ext.has('EXT_color_buffer_float')
    const half = full || ext.has('EXT_color_buffer_half_float')
    this.live = half && !forceStill
    if (this.live) this._buildLive(full ? THREE.FloatType : THREE.HalfFloatType)
    else this._buildStill()
  }

  _buildLive(type) {
    const n = this.size
    const C = PATCH_M.length

    this.start = new THREE.DataTexture(initialSpectrum(n), C * n, n, THREE.RGBAFormat, THREE.FloatType)
    this.start.needsUpdate = true

    const work = () =>
      new THREE.WebGLRenderTarget(C * n, n, {
        count: 2,
        type,
        depthBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
      })
    this.work = [work(), work()]

    const out = () => {
      const t = new THREE.WebGLRenderTarget(n, n, {
        count: 2,
        type: THREE.HalfFloatType,
        depthBuffer: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: true,
      })
      // Seen edge-on nearly everywhere, which is the case ordinary mipmapping
      // blurs most.
      t.textures[1].anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
      return t
    }
    // Two of each, because the foam needs to read the last one while writing
    // the next.
    this.out = PATCH_M.map(() => [out(), out()])
    this.flip = 0

    const mat = (fragmentShader, uniforms) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: quadVertex,
        fragmentShader: `precision highp int;\nprecision highp sampler2D;\n${fragmentShader}`,
        uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    this.evolve = mat(evolveFragment, {
      uStart: { value: this.start },
      uTime: { value: 0 },
      uN: { value: n },
      uPatch: { value: new THREE.Vector3().fromArray(PATCH_M) },
    })
    this.fft = mat(fftFragment, {
      uA: { value: null },
      uB: { value: null },
      uN: { value: n },
      uSub: { value: 1 },
      uRadix: { value: 4 },
      uVertical: { value: false },
    })
    this.resolve = mat(resolveFragment, {
      uA: { value: null },
      uB: { value: null },
      uHistory: { value: null },
      uN: { value: n },
      uCascade: { value: 0 },
      uDt: { value: 0 },
      uBreak: { value: new THREE.Vector3() },
    })
    // And how many seconds the foam lives.
    this.breaking = [
      new THREE.Vector3(...BREAKS[0], 4.5),
      new THREE.Vector3(...BREAKS[1], 2.6),
      new THREE.Vector3(...BREAKS[2], 1),
    ]

    this.passes = []
    for (let sub = 1; sub < n; ) {
      const radix = n / sub >= 4 ? 4 : 2
      this.passes.push([sub, radix])
      sub *= radix
    }

    this._cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
    this._quad.frustumCulled = false
    this._scene = new THREE.Scene()
    this._scene.add(this._quad)
    this._last = null
    this._bind()
  }

  _bind() {
    for (let c = 0; c < PATCH_M.length; c++) {
      const t = this.out[c][this.flip].textures
      this.displacement[c].value = t[0]
      this.slope[c].value = t[1]
    }
  }

  _pass(material, target) {
    this._quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this._scene, this._cam)
  }

  _step(time, dt) {
    let [src, dst] = this.work
    this.evolve.uniforms.uTime.value = time % LOOP_S
    this._pass(this.evolve, src)

    const u = this.fft.uniforms
    for (let axis = 0; axis < 2; axis++) {
      u.uVertical.value = axis === 1
      for (const [sub, radix] of this.passes) {
        u.uA.value = src.textures[0]
        u.uB.value = src.textures[1]
        u.uSub.value = sub
        u.uRadix.value = radix
        this._pass(this.fft, dst)
        const t = src
        src = dst
        dst = t
      }
    }

    const r = this.resolve.uniforms
    r.uA.value = src.textures[0]
    r.uB.value = src.textures[1]
    r.uDt.value = dt
    const next = 1 - this.flip
    for (let c = 0; c < PATCH_M.length; c++) {
      r.uCascade.value = c
      r.uBreak.value.copy(this.breaking[c])
      r.uHistory.value = this.out[c][this.flip].textures[1]
      this._pass(this.resolve, this.out[c][next])
    }
    this.flip = next
  }

  /** Bring the sea up to date. Costs nothing if no time has passed. */
  update(time) {
    if (!this.live) {
      // Frozen waves sliding downwind at the speed their longest would travel.
      const a = ENV.WIND_FROM_DEG * DEG
      PATCH_M.forEach((p, c) => {
        const v = [6.5, 3.4, 1.5][c] * time
        this.drift[c].set((Math.sin(a) * v) % p, (-Math.cos(a) * v) % p)
      })
      return
    }
    if (time === this._last) return
    const r = this.renderer
    const was = { target: r.getRenderTarget(), auto: r.autoClear, shadow: r.shadowMap.autoUpdate, xr: r.xr.enabled }
    r.autoClear = false
    r.shadowMap.autoUpdate = false
    r.xr.enabled = false

    if (this._last === null || time < this._last) {
      // Foam is a history. Give it one, or the sea starts clean and the first
      // few whitecaps all appear together.
      for (let i = 14; i > 0; i--) this._step(Math.max(0, time - i * 0.3) + LOOP_S, 0.3)
      this._step(time, 0.3)
    } else {
      this._step(time, Math.min(time - this._last, 0.5))
    }
    this._last = time
    this._bind()

    r.setRenderTarget(was.target)
    r.autoClear = was.auto
    r.shadowMap.autoUpdate = was.shadow
    r.xr.enabled = was.xr
  }

  /**
   * No floating-point render targets: do one transform here, once, and slide
   * the result about. Filtering half floats is guaranteed even where drawing
   * into them is not, so the shading is unchanged, only the motion is poorer.
   */
  _buildStill() {
    const n = 128
    this.size = n
    const C = PATCH_M.length
    const start = initialSpectrum(n)
    this._still = []
    for (let c = 0; c < C; c++) {
      const dk = (2 * Math.PI) / PATCH_M[c]
      // Dx + i Dz, h + i Dxz, sx + i sz, Dxx + i Dzz
      const f = [0, 1, 2, 3].map(() => new Float32Array(n * n * 2))
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const o = (j * n * C + c * n + i) * 4
          const re = start[o] + start[o + 2]
          const im = start[o + 1] + start[o + 3]
          const kx = (i < n / 2 ? i : i - n) * dk
          const kz = (j < n / 2 ? j : j - n) * dk
          const k = Math.hypot(kx, kz) || 1
          const put = (a, ar, ai, br, bi) => {
            a[(j * n + i) * 2] = ar - bi
            a[(j * n + i) * 2 + 1] = ai + br
          }
          put(f[0], (-im * kx) / k, (re * kx) / k, (-im * kz) / k, (re * kz) / k)
          put(f[1], re, im, (-re * kx * kz) / k, (-im * kx * kz) / k)
          put(f[2], -im * kx, re * kx, -im * kz, re * kz)
          put(f[3], (-re * kx * kx) / k, (-im * kx * kx) / k, (-re * kz * kz) / k, (-im * kz * kz) / k)
        }
      }
      f.forEach((a) => inverseFFT2(a, n))
      const disp = new Float32Array(n * n * 4)
      const slope = new Float32Array(n * n * 4)
      const [edge, gain] = BREAKS[c]
      for (let p = 0; p < n * n; p++) {
        const jx = 1 + CHOP * f[3][p * 2]
        const jz = 1 + CHOP * f[3][p * 2 + 1]
        const jc = CHOP * f[1][p * 2 + 1]
        const fold = jx * jz - jc * jc
        const sx = f[2][p * 2] / Math.max(jx, 0.35)
        const sz = f[2][p * 2 + 1] / Math.max(jz, 0.35)
        disp.set([f[0][p * 2] * CHOP, f[1][p * 2], f[0][p * 2 + 1] * CHOP, fold], p * 4)
        slope.set([sx, sz, sx * sx + sz * sz, Math.min(1, Math.max(0, (edge - fold) * gain))], p * 4)
      }
      this.displacement[c].value = halfTexture(disp, n)
      this.slope[c].value = halfTexture(slope, n)
      this._still.push(this.displacement[c].value, this.slope[c].value)
    }
  }

  dispose() {
    this._still?.forEach((t) => t.dispose())
    if (!this.live) return
    this.start.dispose()
    this.work.forEach((t) => t.dispose())
    this.out.flat().forEach((t) => t.dispose())
    this.evolve.dispose()
    this.fft.dispose()
    this.resolve.dispose()
    this._quad.geometry.dispose()
  }
}

/** In-place inverse transform of an n by n array of complex numbers. */
export function inverseFFT2(a, n) {
  const line = new Float64Array(n * 2)
  const run = (off, stride) => {
    for (let i = 0, j = 0; i < n; i++) {
      line[j * 2] = a[(off + i * stride) * 2]
      line[j * 2 + 1] = a[(off + i * stride) * 2 + 1]
      let bit = n >> 1
      while (j & bit) {
        j ^= bit
        bit >>= 1
      }
      j |= bit
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (2 * Math.PI) / len
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const c = Math.cos(ang * k)
          const s = Math.sin(ang * k)
          const p = (i + k) * 2
          const q = (i + k + len / 2) * 2
          const tr = line[q] * c - line[q + 1] * s
          const ti = line[q] * s + line[q + 1] * c
          line[q] = line[p] - tr
          line[q + 1] = line[p + 1] - ti
          line[p] += tr
          line[p + 1] += ti
        }
      }
    }
    for (let i = 0; i < n; i++) {
      a[(off + i * stride) * 2] = line[i * 2]
      a[(off + i * stride) * 2 + 1] = line[i * 2 + 1]
    }
  }
  for (let j = 0; j < n; j++) run(j * n, 1)
  for (let i = 0; i < n; i++) run(i, n)
}

/** A half-float texture with its mipmaps worked out here, not by the driver. */
function halfTexture(data, n) {
  const levels = []
  let cur = data
  for (let w = n; ; w >>= 1) {
    const h = new Uint16Array(cur.length)
    for (let i = 0; i < cur.length; i++) h[i] = THREE.DataUtils.toHalfFloat(Math.max(-60000, Math.min(60000, cur[i])))
    levels.push({ data: h, width: w, height: w })
    if (w === 1) break
    const m = w >> 1
    const next = new Float32Array(m * m * 4)
    for (let y = 0; y < m; y++) {
      for (let x = 0; x < m; x++) {
        for (let k = 0; k < 4; k++) {
          const p = (y * 2 * w + x * 2) * 4 + k
          next[(y * m + x) * 4 + k] = (cur[p] + cur[p + 4] + cur[p + w * 4] + cur[p + w * 4 + 4]) / 4
        }
      }
    }
    cur = next
  }
  const t = new THREE.DataTexture(levels[0].data, n, n, THREE.RGBAFormat, THREE.HalfFloatType)
  t.mipmaps = levels
  t.generateMipmaps = false
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}
