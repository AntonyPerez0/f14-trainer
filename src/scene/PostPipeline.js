import * as THREE from 'three'

/**
 * From light to picture.
 *
 * The scene is rendered into a half-float buffer, so that the sun's glint on
 * the water can be hundreds of times brighter than the water, and only then
 * squeezed onto a screen. Two things a camera does happen on the way: very
 * bright light spreads a little (bloom), and the whole range is rolled off
 * through a film curve instead of being clipped.
 *
 * Bloom is a chain of half-size copies blurred on the way down and added on the
 * way back up. No threshold: with real radiance values the sea simply is not
 * bright enough to glow and the sun simply is.
 */

const _v = new THREE.Vector3()

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const DOWN = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uTexel;
  uniform float uFirst;
  vec3 tap(vec2 o) { return min(textureLod(uTex, vUv + o * uTexel, 0.0).rgb, vec3(400.0)); }
  // On the first pass a sample counts for less the brighter it is, or a single
  // hot pixel on a wave turns into a flickering blob the size of a dinner plate.
  // A weighted MEAN, so that the sun, which fills all five groups, keeps all of
  // its light.
  vec4 k(vec3 c, float w) {
    w /= 1.0 + uFirst * max(c.r, max(c.g, c.b));
    return vec4(c * w, w);
  }
  void main() {
    vec3 a = tap(vec2(-2,-2)), b = tap(vec2(0,-2)), c = tap(vec2(2,-2));
    vec3 d = tap(vec2(-2, 0)), e = tap(vec2(0, 0)), f = tap(vec2(2, 0));
    vec3 g = tap(vec2(-2, 2)), h = tap(vec2(0, 2)), i = tap(vec2(2, 2));
    vec3 j = tap(vec2(-1,-1)), l = tap(vec2(1,-1)), m = tap(vec2(-1,1)), n = tap(vec2(1,1));
    vec4 o = k((j + l + m + n) * 0.25, 0.5)
           + k((a + b + d + e) * 0.25, 0.125) + k((b + c + e + f) * 0.25, 0.125)
           + k((d + e + g + h) * 0.25, 0.125) + k((e + f + h + i) * 0.25, 0.125);
    gl_FragColor = vec4(o.rgb / o.a, 1.0);
  }
`

const UP = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uTexel;
  void main() {
    vec4 d = vec4(1.0, 1.0, -1.0, 0.0);
    vec3 s = textureLod(uTex, vUv, 0.0).rgb * 4.0;
    s += textureLod(uTex, vUv - d.xy * uTexel, 0.0).rgb + textureLod(uTex, vUv - d.zy * uTexel, 0.0).rgb
       + textureLod(uTex, vUv + d.zy * uTexel, 0.0).rgb + textureLod(uTex, vUv + d.xy * uTexel, 0.0).rgb;
    s += 2.0 * (textureLod(uTex, vUv - d.wy * uTexel, 0.0).rgb + textureLod(uTex, vUv - d.xw * uTexel, 0.0).rgb
       + textureLod(uTex, vUv + d.xw * uTexel, 0.0).rgb + textureLod(uTex, vUv + d.wy * uTexel, 0.0).rgb);
    gl_FragColor = vec4(s / 16.0, 1.0);
  }
`

/**
 * Whether you can see the sun is asked once per corner of the screen, by looking
 * for it in the picture: anything in front of it, a cloud or a canopy bow, is
 * then in front of its glare as well, and nobody has to cast a ray.
 */
const COMPOSITE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vSun;
  uniform sampler2D uScene;
  uniform vec3 uSun;
  uniform vec2 uResolution;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
    vSun = 0.0;
    if (uSun.z > 0.0) {
      for (int i = 0; i < 13; i++) {
        float a = float(i) * 2.39996, r = sqrt(float(i) / 13.0) * uSun.z * 0.85;
        vec2 p = uSun.xy + vec2(cos(a) * uResolution.y / uResolution.x, sin(a)) * r;
        vec3 c = textureLod(uScene, p, 0.0).rgb;
        if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) vSun += clamp(c.g / 900.0, 0.0, 1.0);
      }
      vSun /= 13.0;
    }
  }
`

const COMPOSITE = /* glsl */ `
  varying vec2 vUv;
  varying float vSun;
  uniform vec3 uSun; // on the screen; z is its radius, in screen heights
  uniform vec3 uSunTint;
  uniform float uGhosts;
  uniform sampler2D uScene;
  uniform sampler2D uBloom;
  uniform float uBloomAmount;
  uniform float uBloomScale;
  uniform float uVignette;
  uniform vec2 uResolution;
  uniform float uSharpen;

  float spot(vec2 p, float r, float edge) { return smoothstep(r, r * edge, length(p)); }

  // What a lens, or a wet eyeball, adds when the sun is in the picture. Kept to
  // the neighbourhood of the sun: the ball and the ship have to stay readable.
  vec3 glare(vec2 uv) {
    float aspect = uResolution.x / uResolution.y;
    vec2 d = (uv - uSun.xy) * vec2(aspect, 1.0);
    float r = length(d);
    float a = atan(d.y, d.x);
    // Unequal spikes; equal ones are a Christmas card.
    float s1 = pow(abs(cos(a * 3.0 + 0.4)), 90.0);
    float s2 = pow(abs(cos(a * 4.0 + 1.9)), 160.0) * 0.55;
    float fine = 0.75 + 0.25 * cos(a * 37.0) * cos(a * 23.0 + 1.0);
    float star = (s1 + s2) * fine * exp(-r * 10.0) * smoothstep(0.0, 0.03, r);
    float veil = 0.95 / (1.0 + pow(r / 0.055, 2.5)) + 0.035 * exp(-r * 3.2);
    vec3 col = uSunTint * (star * 0.7 + veil);
    if (uGhosts > 0.0) {
      // Reflections between lens elements, on the line through the middle.
      vec2 c = (uSun.xy - 0.5) * vec2(aspect, 1.0), p = (uv - 0.5) * vec2(aspect, 1.0);
      float in_ = smoothstep(0.75, 0.35, length(c));
      vec3 g = vec3(0.30, 0.55, 0.42) * spot(p + c * 0.42, 0.050, 0.85) * 0.5
             + vec3(0.62, 0.42, 0.28) * spot(p + c * 0.80, 0.085, 0.92) * 0.32
             + vec3(0.30, 0.40, 0.70) * spot(p + c * 1.35, 0.150, 0.90) * 0.22
             + vec3(0.55, 0.60, 0.70) * spot(p - c * 0.45, 0.022, 0.55) * 0.7;
      col += g * uGhosts * in_;
    }
    return col * vSun;
  }

  float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

  void main() {
    vec2 px = 1.0 / uResolution;
    vec3 col = textureLod(uScene, vUv, 0.0).rgb;
    // A touch of sharpening, on compressed values so that it cannot ring round
    // the sun. Bilinear upscaling and MSAA both soften a little.
    if (uSharpen > 0.0) {
      vec3 n = textureLod(uScene, vUv + vec2(0.0, px.y), 0.0).rgb;
      vec3 s = textureLod(uScene, vUv - vec2(0.0, px.y), 0.0).rgb;
      vec3 e = textureLod(uScene, vUv + vec2(px.x, 0.0), 0.0).rgb;
      vec3 w = textureLod(uScene, vUv - vec2(px.x, 0.0), 0.0).rgb;
      vec3 c = col / (1.0 + col);
      vec3 avg = (n / (1.0 + n) + s / (1.0 + s) + e / (1.0 + e) + w / (1.0 + w)) * 0.25;
      c = clamp(c + (c - avg) * uSharpen, min(c, avg) * 0.9, vec3(0.997));
      col = c / (1.0 - c);
    }
    col = mix(col, textureLod(uBloom, vUv, 0.0).rgb * uBloomScale, uBloomAmount);

    if (vSun > 0.0) col += glare(vUv);

    vec2 q = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
    col *= 1.0 - uVignette * smoothstep(0.35, 1.25, length(q));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>

    #include <colorspace_fragment>
    // Half a code value of noise, which is what stops a clear sky from banding.
    gl_FragColor.rgb += (grain(gl_FragCoord.xy) - 0.5) / 255.0;
  }
`

export class PostPipeline {
  constructor(renderer, { samples = 4, levels = 6 } = {}) {
    this.renderer = renderer
    this.levels = levels
    this._cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
    this._quad.frustumCulled = false
    this._scene = new THREE.Scene()
    this._scene.add(this._quad)

    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    const make = () =>
      new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false })
    this.chain = Array.from({ length: levels }, make)

    const mat = (fragmentShader, uniforms, extra) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        ...extra,
      })
    this.down = mat(DOWN, { uTex: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } })
    this.up = mat(
      UP,
      { uTex: { value: null }, uTexel: { value: new THREE.Vector2() } },
      {
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        transparent: true,
      },
    )
    this.composite = mat(
      COMPOSITE,
      {
        uScene: { value: this.target.texture },
        uBloom: { value: this.chain[0].texture },
        uBloomAmount: { value: 0.07 },
        // Every level is ADDED on the way up, so the sum is this many times too
        // bright.
        uBloomScale: { value: 1 / levels },
        uVignette: { value: 0.22 },
        uResolution: { value: new THREE.Vector2(4, 4) },
        uSharpen: { value: 0.18 },
        uSun: { value: new THREE.Vector3() },
        uSunTint: { value: new THREE.Vector3(1.0, 0.95, 0.86) },
        uGhosts: { value: 0 },
      },
      { toneMapped: true, vertexShader: COMPOSITE_VERT },
    )
  }

  /** @param {number} w drawing-buffer pixels @param {number} h */
  setSize(w, h) {
    w = Math.max(2, Math.floor(w))
    h = Math.max(2, Math.floor(h))
    if (this.target.width === w && this.target.height === h) return
    this.target.setSize(w, h)
    this.composite.uniforms.uResolution.value.set(w, h)
    for (const t of this.chain) {
      w = Math.max(2, w >> 1)
      h = Math.max(2, h >> 1)
      t.setSize(w, h)
    }
  }

  _pass(material, target) {
    this._quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this._scene, this._cam)
  }

  /** Where the sun is on the screen, and how big. z = 0 if it is not on it. */
  _placeSun(camera, sunDir) {
    const s = this.composite.uniforms.uSun.value
    if (!sunDir) return s.set(0, 0, 0)
    _v.copy(sunDir).transformDirection(camera.matrixWorldInverse)
    if (_v.z > -0.05) return s.set(0, 0, 0)
    _v.applyMatrix4(camera.projectionMatrix)
    const x = _v.x * 0.5 + 0.5
    const y = _v.y * 0.5 + 0.5
    if (x < 0 || x > 1 || y < 0 || y > 1) return s.set(0, 0, 0)
    // Half the height of the picture is tan(fov / 2); the sun is 0.27 degrees.
    return s.set(x, y, 0.00465 * 0.5 * camera.projectionMatrix.elements[5])
  }

  /**
   * @param {THREE.Vector3} [sunDir] toward the sun
   * @param {boolean} [lens] seen through a camera and not by the pilot
   */
  render(scene, camera, sunDir, lens = false) {
    const r = this.renderer
    this._placeSun(camera, sunDir)
    this.composite.uniforms.uGhosts.value = lens ? 0.05 : 0
    r.setRenderTarget(this.target)
    r.clear()
    r.render(scene, camera)

    // The scene pass is the one worth reporting; a dozen full-screen quads
    // would otherwise reset the counters to one triangle.
    const auto = r.autoClear
    const info = r.info.autoReset
    const shadows = r.shadowMap.autoUpdate
    r.autoClear = false
    r.info.autoReset = false
    r.shadowMap.autoUpdate = false
    let src = this.target
    for (let i = 0; i < this.levels; i++) {
      this.down.uniforms.uTex.value = src.texture
      this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height)
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0
      this._pass(this.down, this.chain[i])
      src = this.chain[i]
    }
    for (let i = this.levels - 1; i > 0; i--) {
      const from = this.chain[i]
      this.up.uniforms.uTex.value = from.texture
      this.up.uniforms.uTexel.value.set(1 / from.width, 1 / from.height)
      this._pass(this.up, this.chain[i - 1])
    }
    this._pass(this.composite, null)
    r.autoClear = auto
    r.info.autoReset = info
    r.shadowMap.autoUpdate = shadows
  }

  dispose() {
    this.target.dispose()
    for (const t of this.chain) t.dispose()
    this.down.dispose()
    this.up.dispose()
    this.composite.dispose()
    this._quad.geometry.dispose()
  }
}
