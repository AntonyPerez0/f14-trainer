import * as THREE from 'three'

import { HAZE_GLSL } from '../scene/Atmosphere.js'
import { archPoint, bowPoint, glassOutline, mirrorMatrix, MIRRORS, postPoint, sillX } from './shell.js'
import { onHudGlass, SILL } from './pitLayout.js'

/**
 * The glass, which is there to be looked through.
 *
 * It adds light and never takes any away: a few per cent of reflection that
 * grows where the canopy curves off, dust that lights up in the few degrees
 * round the sun, and the fine circular scratching every canopy has, of which
 * you only ever see the scratches that happen to lie square to the sun. Away
 * from the sun there is next to nothing - the old glass was a tinted sheet,
 * and it turned the whole sky grey.
 */

function scratchTexture(n) {
  // Direction in red and green, as the cosine and sine of TWICE the angle (a
  // scratch has no front), brightness in blue, dust in alpha.
  const d = new Uint8Array(n * n * 4)
  let s = 77
  const rand = () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return s / 4294967296
  }
  for (let i = 0; i < n * n; i++) {
    d[i * 4] = d[i * 4 + 1] = 128
    // A speck here and there; most of the glass is clean.
    const r = rand()
    d[i * 4 + 3] = r > 0.985 ? 90 + rand() * 165 : r * r * 22
  }
  for (let i = 0; i < n * 2.6; i++) {
    let x = rand() * n
    let y = rand() * n
    let a = rand() * Math.PI * 2
    const bend = (rand() - 0.5) * 0.03
    const len = 10 + rand() * rand() * 130
    const amp = 40 + rand() * rand() * 215
    for (let t = 0; t < len; t++) {
      x += Math.cos(a)
      y += Math.sin(a)
      a += bend
      const k = ((((y | 0) % n) + n) % n) * n + ((((x | 0) % n) + n) % n)
      const b = amp * Math.sin((t / len) * Math.PI)
      if (b > d[k * 4 + 2]) {
        d[k * 4] = 128 + Math.cos(a * 2) * 127
        d[k * 4 + 1] = 128 + Math.sin(a * 2) * 127
        d[k * 4 + 2] = b
      }
    }
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const VERT = /* glsl */ `
  attribute vec3 tangent3;
  attribute float aPane;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vN;
  varying vec3 vT;
  varying vec3 vWorldDir;
  varying float vPane;
  void main() {
    vUv = uv;
    vPos = position;
    vN = normal;
    vT = tangent3;
    vPane = aPane;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorldDir = w.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`

const FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vN;
  varying vec3 vT;
  varying vec3 vWorldDir;
  varying float vPane;
  uniform sampler2D uScratch;
  uniform vec3 uPitEye;
  uniform vec3 uPitSun;
  uniform vec3 uSunCol;
  uniform vec3 uBounce;
  ${HAZE_GLSL}
  void main() {
    vec3 v = normalize(vPos - uPitEye);
    vec3 n = normalize(vN);
    float c = abs(dot(v, n));
    // Two surfaces, so twice the reflection of one.
    float fres = 0.075 + 0.55 * pow(1.0 - c, 5.0);
    // What a reflection at this spot would be OF. Up through the far side of
    // the canopy it is sky; down, it is the pilot's lap.
    vec3 r = reflect(v, n);
    float up = smoothstep(-0.25, 0.5, r.y);
    vec3 dirW = normalize(vWorldDir);
    vec3 sky = atmoHaze(vec3(dirW.x, abs(dirW.y) * 0.5 + 0.1, dirW.z)) * 0.5;
    vec3 col = mix(uBounce * 0.10, sky, up * 0.35) * fres * (0.55 + 0.45 * vPane);

    float mu = dot(v, uPitSun);
    vec4 a = texture2D(uScratch, vUv);
    vec4 b = texture2D(uScratch, vUv * 2.37 + 0.13);
    float halo = pow(max(mu, 0.0), 40.0);
    float near = pow(max(mu, 0.0), 220.0);
    // The way across the glass that runs round the sun: only scratches lying
    // along it can bounce light at the eye, which is what makes them look like
    // rings.
    vec3 bit = cross(n, normalize(vT));
    vec3 toSun = uPitSun - v * mu;
    vec2 sd = normalize(vec2(dot(toSun, vT), dot(toSun, bit)) + 1e-5);
    vec2 s2 = vec2(sd.x * sd.x - sd.y * sd.y, 2.0 * sd.x * sd.y);
    float ga = max(-dot(a.xy * 2.0 - 1.0, s2), 0.0);
    float gb = max(-dot(b.xy * 2.0 - 1.0, s2), 0.0);
    float glint = pow(ga, 10.0) * a.b * a.b + pow(gb, 10.0) * b.b * b.b * 0.6;
    col += uSunCol * glint * (halo * 0.16 + near * 0.5);
    // Dust and grease, lit from behind.
    float dust = a.a * a.a + b.a * b.a * 0.7;
    col += uSunCol * (dust * (halo * 0.02 + near * 0.16 + 0.0008) + near * 0.006);

    gl_FragColor = vec4(col, 0.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** Collects panes as grids and works out the tangent the scratches are laid on. */
class Panes {
  constructor() {
    this.pos = []
    this.nrm = []
    this.uv = []
    this.tan = []
    this.pane = []
    this.idx = []
  }

  sheet(nu, nv, f, flat = 0) {
    const base = this.pos.length / 3
    const P = (i, j) => f(i / nu, j / nv)
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const p = P(i, j)
        const a = P(Math.min(i + 1, nu), j)
        const b = P(Math.max(i - 1, 0), j)
        const c = P(i, Math.min(j + 1, nv))
        const d = P(i, Math.max(j - 1, 0))
        const u = new THREE.Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        const v = new THREE.Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2])
        const n = new THREE.Vector3().crossVectors(u, v).normalize()
        const t = u.normalize()
        this.pos.push(...p)
        this.nrm.push(n.x, n.y, n.z)
        this.tan.push(t.x, t.y, t.z)
        this.uv.push((i / nu) * this.size[0], (j / nv) * this.size[1])
        this.pane.push(flat)
      }
    const w = nu + 1
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const q = base + j * w + i
        this.idx.push(q, q + 1, q + w + 1, q, q + w + 1, q + w)
      }
  }

  build() {
    const g = new THREE.BufferGeometry()
    const f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n)
    g.setAttribute('position', f(this.pos, 3))
    g.setAttribute('normal', f(this.nrm, 3))
    g.setAttribute('uv', f(this.uv, 2))
    g.setAttribute('tangent3', f(this.tan, 3))
    g.setAttribute('aPane', f(this.pane, 1))
    g.setIndex(this.idx)
    return g
  }
}

const lerp = (a, b, t) => a + (b - a) * t

export function buildCanopyGlass() {
  const P = new Panes()
  // Centre pane of the windscreen: flat, between the posts.
  P.size = [1.6, 3]
  P.sheet(6, 8, (u, v) => {
    const l = postPoint(-1, v)
    const r = postPoint(1, v)
    return [lerp(l[0], r[0], u), lerp(l[1], r[1], u) + 0.012, l[2] - 0.012]
  }, 1)
  // The quarter panes, from post back to bow.
  for (const s of [-1, 1]) {
    P.size = [2, 3]
    P.sheet(8, 10, (u, v) => {
      const p = postPoint(s, v)
      // Along the bow from where the post joins it, down to the sill.
      const a = s < 0 ? lerp(0.345, 0, v) : lerp(0.655, 1, v)
      const b = bowPoint(a, 0.012, -0.012)
      const q = [s * (sillX(p[2]) + 0.01), SILL.y, p[2]]
      const mid = v > 0.96 ? q : p
      const bulge = Math.sin(u * Math.PI) * 0.035
      return [lerp(mid[0], b[0], u) + s * bulge, lerp(mid[1], b[1], u) + bulge * 0.4, lerp(mid[2], b[2], u)]
    }, 0.4)
  }
  // The clamshell.
  P.size = [6, 5]
  P.sheet(26, 14, (u, v) => archPoint(lerp(-7.36, -4.28, v), u, 0.012), 0)
  return P.build()
}

export function canopyGlassMaterial(shared) {
  const scratch = scratchTexture(512)
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uScratch: { value: scratch },
      uPitEye: shared.uPitEye,
      uPitSun: shared.uPitSun,
      uSunCol: shared.uSunCol,
      uBounce: shared.uBounce,
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  })
  m.userData.scratch = scratch
  return m
}

/**
 * The combiner itself: a coating that passes everything but a little green, and
 * throws back a ghost of the sky.
 */
export function buildCombinerGlass() {
  const loop = glassOutline(0)
  const pos = [...onHudGlass(0, 0)]
  const uv = [0.5, 0.5]
  const idx = []
  loop.forEach(([u, v], i) => {
    pos.push(...onHudGlass(u, v))
    uv.push(u * 2.6 + 0.5, v * 2.6 + 0.55)
    idx.push(0, 1 + i, 1 + ((i + 1) % loop.length))
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  return g
}

export function combinerMaterial(shared) {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uSunCol;
      uniform vec3 uBounce;
      void main() {
        // A soft diagonal sheen, brightest toward the top where the plate is
        // nearest the light, and the thickness of the glass showing at its rim.
        vec2 q = vUv - 0.5;
        float sheen = smoothstep(0.55, 0.0, abs(q.x * 0.8 + q.y - 0.22)) * 0.5 + 0.35;
        vec3 col = uBounce * vec3(0.012, 0.03, 0.02) * sheen + uSunCol * vec3(0.0010, 0.0022, 0.0015) * sheen;
        // The one pane that does take light away. A combiner is coated to throw
        // the symbols back at you, and the world behind it is dimmer for it -
        // which is what lets green lines be read against a white cloud.
        gl_FragColor = vec4(col, 0.34);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    uniforms: { uSunCol: shared.uSunCol, uBounce: shared.uBounce },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  })
}

/* ------------------------------------------------------------------ */

/**
 * The view aft, in three bits of polished glass.
 *
 * The sky and sea in them are really reflected. What stands in front of those -
 * the headbox, the second man's bow, the fins - is painted, because rendering
 * the scene three more times for something the size of a playing card is not a
 * trade anybody would make.
 */
export function buildMirrors() {
  const pos = []
  const nrm = []
  const uv = []
  const idx = []
  MIRRORS.forEach((m, k) => {
    const M = mirrorMatrix(m)
    const base = pos.length / 3
    const N = 6
    for (let j = 0; j <= 2; j++)
      for (let i = 0; i <= N; i++) {
        const a = i / N - 0.5
        const b = j / 2 - 0.5
        // Slightly convex, so the horizon curves in them.
        const p = new THREE.Vector3(a * m.w, b * m.h, 0.0005).applyMatrix4(M)
        const q = new THREE.Vector3(a * 0.34, b * 0.16, 1).normalize().transformDirection(M)
        pos.push(p.x, p.y, p.z)
        nrm.push(q.x, q.y, q.z)
        uv.push((k + 0.5 - a) / 3, b + 0.5)
        if (i < N && j < 2) {
          const c = base + j * (N + 1) + i
          idx.push(c, c + 1, c + N + 2, c, c + N + 2, c + N + 1)
        }
      }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3))
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  return g
}

export function mirrorTexture() {
  const c = document.createElement('canvas')
  c.width = 768
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 768, 128)
  const dark = '#14171a'
  const jet = '#6f767b'
  const side = (x, s) => {
    g.save()
    g.translate(x + 128, 0)
    g.scale(s, 1)
    // Fin, wing root and the sweep of the canopy sill.
    g.fillStyle = jet
    g.beginPath()
    g.moveTo(-34, 86)
    g.lineTo(-12, 26)
    g.lineTo(6, 26)
    g.lineTo(12, 86)
    g.fill()
    g.beginPath()
    g.moveTo(-130, 92)
    g.lineTo(130, 78)
    g.lineTo(130, 104)
    g.lineTo(-130, 128)
    g.fill()
    g.fillStyle = dark
    g.beginPath()
    g.moveTo(40, 128)
    g.quadraticCurveTo(70, 20, 130, -6)
    g.lineTo(130, 10)
    g.quadraticCurveTo(84, 36, 62, 128)
    g.fill()
    g.fillRect(-130, 114, 260, 14)
    g.restore()
  }
  side(0, 1)
  side(512, -1)
  // Middle: headbox, the rear bow, a helmet, two fins.
  g.save()
  g.translate(384, 0)
  g.fillStyle = jet
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(s * 52, 88)
    g.lineTo(s * 72, 34)
    g.lineTo(s * 84, 34)
    g.lineTo(s * 82, 88)
    g.fill()
  }
  g.fillRect(-128, 90, 256, 38)
  g.strokeStyle = dark
  g.lineWidth = 9
  g.beginPath()
  g.ellipse(0, 128, 108, 108, 0, Math.PI, 0)
  g.stroke()
  g.fillStyle = dark
  g.beginPath()
  g.moveTo(-46, 128)
  g.lineTo(-42, 62)
  g.quadraticCurveTo(0, 48, 42, 62)
  g.lineTo(46, 128)
  g.fill()
  g.fillStyle = '#8f8a7c'
  g.beginPath()
  g.arc(0, 60, 18, Math.PI, 0)
  g.fill()
  g.restore()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
