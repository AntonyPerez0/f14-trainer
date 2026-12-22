import * as THREE from 'three'
import { CSM } from 'three/addons/csm/CSM.js'

/** How far up-sun of the view something can be and still cast into it, metres. */
const CASTER_REACH_M = 400

/** The stretch at the far end of each slice over which it hands on to the next. */
const BLEND = 0.12

/** Where the slices end, metres from the eye. */
const SPLITS = { 2: [26, 700], 3: [8, 100, 1100], 4: [5, 40, 260, 1400] }

/**
 * three's CSM fades between slices over a margin that goes as the SQUARE of the
 * distance, which at seven metres out of eleven hundred is a tenth of a
 * millimetre: a seam. Make it a fixed share of the distance instead. The near
 * edge of the first slice has no margin to divide by, hence the max().
 */
export function softenSeams() {
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
    'margin = 0.25 * pow( closestEdge, 2.0 );',
    `margin = max( ${BLEND.toFixed(3)} * closestEdge, 1e-6 );`,
  )
}

/**
 * The sun, and what it cannot reach.
 *
 * One shadow map cannot serve both the inside of a cockpit and a ship a
 * thousand feet long: stretched over the ship, a texel is a third of a metre,
 * and everything in the cockpit falls into the same few of them. So the view is
 * cut into slices by distance and each gets a map of its own.
 */
export class SunShadows {
  constructor({ scene, camera, renderer, sunDir, sunColor, quality = {} }) {
    this.scene = scene
    this.camera = camera
    this.sunDir = sunDir
    this.color = sunColor
    this.cascades = quality.shadows === false ? 0 : (quality.shadowCascades ?? 3)
    renderer.shadowMap.enabled = this.cascades > 0
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this._adopted = new WeakSet()

    if (!this.cascades) {
      this.light = new THREE.DirectionalLight(sunColor, 1)
      this.light.position.copy(sunDir).multiplyScalar(600)
      scene.add(this.light, this.light.target)
      return
    }

    const splits = SPLITS[this.cascades]
    this.csm = new CSM({
      camera,
      parent: scene,
      cascades: this.cascades,
      maxFar: splits[splits.length - 1],
      mode: 'custom',
      customSplitsCallback: (n, near, far, out) => {
        for (const s of splits) out.push(s / far)
      },
      shadowMapSize: quality.shadowMapSize ?? 2048,
      lightDirection: sunDir.clone().negate(),
      lightIntensity: 1,
      lightMargin: CASTER_REACH_M,
      shadowBias: 0,
    })
    this.csm.fade = true
    softenSeams()
    for (const l of this.csm.lights) l.color.copy(sunColor)
    this._fit()
  }

  /**
   * Size the maps to the slices, and the bias to the texels.
   *
   * Shadow bias is a distance: too little and a surface shades itself in
   * stripes, too much and shadows come away from what casts them. The right
   * amount is about one texel, and a texel is five millimetres in the cockpit
   * and a metre at the far end of the deck, so one number for all of them, which
   * is how this began, was sixty centimetres of gap in the cockpit.
   */
  _fit() {
    this.csm.updateFrustums()
    for (const l of this.csm.lights) {
      const c = l.shadow.camera
      // Wide enough that the far end of the hand-over is still on the map.
      const half = c.right * (1 + BLEND)
      c.left = c.bottom = -half
      c.right = c.top = half
      c.near = 1
      c.far = CASTER_REACH_M + half * 2 + 50
      c.updateProjectionMatrix()
      const texel = (half * 2) / l.shadow.mapSize.x
      // Along the normal for slopes, plus a little along the ray for the rest.
      l.shadow.normalBias = texel * 1.6
      l.shadow.bias = -(texel * 0.6 + 0.002) / (c.far - c.near)
    }
  }

  /**
   * Every lit material has to be told about the slices once. Call again after
   * adding anything to the scene; materials already done are skipped.
   */
  adopt(root) {
    if (!this.csm) return
    root.traverse((o) => {
      if (!o.material) return
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m.lights && !m.isMeshStandardMaterial && !m.isMeshLambertMaterial && !m.isMeshPhongMaterial) continue
        if (m.isShaderMaterial || this._adopted.has(m)) continue
        this._adopted.add(m)
        const before = m.onBeforeCompile
        const key = m.customProgramCacheKey()
        this.csm.setupMaterial(m)
        // CSM takes the hook for itself; a material that already had one keeps it.
        const mine = m.onBeforeCompile
        if (before && before !== THREE.Material.prototype.onBeforeCompile) {
          m.onBeforeCompile = (shader, r) => {
            before.call(m, shader, r)
            mine.call(m, shader, r)
          }
          m.customProgramCacheKey = () => key
        }
        m.needsUpdate = true
      }
    })
  }

  update() {
    if (!this.csm) return
    const c = this.camera
    if (c.fov !== this._fov || c.aspect !== this._aspect || c.near !== this._near) {
      this._fov = c.fov
      this._aspect = c.aspect
      this._near = c.near
      this._fit()
    }
    this.csm.update()
  }

  dispose() {
    this.csm?.remove()
    this.csm?.dispose()
  }
}
