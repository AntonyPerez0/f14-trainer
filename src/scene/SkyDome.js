import * as THREE from 'three'

import { ATMO_GLSL, sunDirectionFromEnv } from './Atmosphere.js'

/**
 * The visible sky: the baked panorama from Atmosphere.js, plus the one thing
 * that cannot be baked because it is far smaller than a texel — the sun.
 *
 * What the dome does need to get right is the horizon line, because at 600 feet
 * on the downwind the horizon is the only pitch reference you have. Below it
 * the dome takes the haze colour, which is also what the sea fades to, so there
 * is no seam where the two meet.
 */

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Translation is stripped so the dome is locked to the camera.
    vec4 pos = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = pos.xyww;
  }
`

const fragmentShader = /* glsl */ `
  varying vec3 vDir;
  uniform float uGlare;
  ${ATMO_GLSL}

  // Through a long lens a texel of sky is several pixels wide, and the ordinary
  // filter shows the edge of every one. This is the smooth one, in four reads.
  vec4 skySmooth(vec3 d) {
    vec2 size = vec2(textureSize(uSkyMap, 0));
    vec2 p = skyUV(d) * size - 0.5;
    vec2 i = floor(p), f = p - i;
    vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 b = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
    vec2 e = f * f * f / 6.0;
    vec2 g0 = a + b, g1 = 1.0 - g0;
    vec2 p0 = (i - 0.5 + b / g0) / size, p1 = (i + 1.5 + e / g1) / size;
    vec4 s = (textureLod(uSkyMap, p0, 0.0) * g0.x + textureLod(uSkyMap, vec2(p1.x, p0.y), 0.0) * g1.x) * g0.y
           + (textureLod(uSkyMap, vec2(p0.x, p1.y), 0.0) * g0.x + textureLod(uSkyMap, p1, 0.0) * g1.x) * g1.y;
    if (uSkyRange > 0.0) s.rgb *= s.rgb * uSkyRange;
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    vec4 sky = skySmooth(d);
    vec3 col = sky.rgb;

    // The disc, dimmed by whatever cloud is in front of it, with the limb
    // slightly darker than the centre the way the real one is.
    float c = dot(d, uSunDir);
    float disc = smoothstep(0.999982, 0.999990, c);
    float limb = 0.6 + 0.4 * smoothstep(0.999982, 1.0, c);
    float aureole = pow(max(c, 0.0), 1800.0) * 0.045 + pow(max(c, 0.0), 220.0) * 0.012;
    col += uSunColor * (disc * limb * 600.0 + aureole * 18.0) * sky.a * sky.a;

    // Without the post pipeline there is no lens to dazzle, so the sky around the
    // sun does it. Same curve as PostPipeline, so that a phone is not a duller day.
    if (uGlare > 0.0 && c > 0.0) {
      float r2 = 2.0 * (1.0 - c);
      col += vec3(1.0, 0.95, 0.86) * uGlare * sky.a * (0.95 / (1.0 + pow(r2 / 0.0026, 1.25)) + 0.035 * exp(-3.4 * sqrt(r2)));
    }

    gl_FragColor = vec4(min(col, vec3(4000.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export class SkyDome {
  /**
   * @param {import('./Atmosphere.js').Atmosphere} atmosphere
   * @param {boolean} [glare] draw the sun's glare here, there being no lens to
   */
  constructor(atmosphere, glare = false) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...atmosphere.uniforms, uGlare: { value: glare ? 1 : 0 } },
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    })

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1000
    this.mesh.name = 'SkyDome'
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}

export { sunDirectionFromEnv }
