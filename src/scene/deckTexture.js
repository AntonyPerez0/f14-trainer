import * as THREE from 'three'

import { CARRIER } from '../config/constants.js'
import { CATAPULTS, CRASH_CRANE, ELEVATORS, ISLAND_BLOCKS, deckToShip } from '../world/carrierLayout.js'
import { DECK_OUTLINE } from '../world/deckOutline.js'
import { DEG, FT_TO_M } from '../util/units.js'
import { BUMP_GLSL } from './ship/shipMaterials.js'

export { deckToShip }

/**
 * The flight deck: what is painted on it, and what has happened to it since.
 *
 * Deck markings carry real information — the landing area edges, the
 * centreline you line up on, where the wires are — so they are drawn from the
 * same constants the physics uses rather than eyeballed. Move a wire in
 * constants.js and the paint moves with it.
 *
 * Two canvases, neither of them a picture of a deck:
 *
 *   PAINT  how much of this spot is covered by white (red channel), yellow
 *          (green), foul-line red (both) or is a gap in the plating (blue).
 *          The shader sharpens the coverage back into an edge at whatever size
 *          a texel happens to be on screen, so a stripe is still a stripe with
 *          a crisp side when the wheels are three metres above it.
 *   WEAR   rubber, scorch and dirt, and how old this patch of non-skid is.
 *
 * Colour, grit, tie-down points and shine are worked out per pixel from those.
 *
 * Canvas mapping (ship frame, feet):
 *   u across  : starboard, PORT_FT on the left to STBD_FT on the right
 *   v down    : forward,   BOW_FT at the top to STERN_FT at the bottom
 */

export const DECK_BOUNDS = {
  PORT_FT: -132,
  STBD_FT: 96,
  STERN_FT: -560,
  BOW_FT: 560,
}

const spanS = DECK_BOUNDS.STBD_FT - DECK_BOUNDS.PORT_FT
const spanF = DECK_BOUNDS.BOW_FT - DECK_BOUNDS.STERN_FT

const WHITE = '#f00'
const YELLOW = '#0f0'
const RED = '#ff0'
const GAP = '#00f'

/** Half the painted width of the landing area, between its white edge lines. */
const LA_HALF = 40
const LA_LEN = CARRIER.LANDING_AREA_LENGTH_FT

function makeCanvas(k, background) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(spanS * k)
  canvas.height = Math.round(spanF * k)
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // From here on a unit is a foot: x is starboard, y is AFT.
  ctx.setTransform(k, 0, 0, k, -DECK_BOUNDS.PORT_FT * k, DECK_BOUNDS.BOW_FT * k)
  return { canvas, ctx }
}

/** Draw in the angled deck's own axes: x right of the centreline, y = -distance up the deck. */
function onDeck(ctx, fn) {
  ctx.save()
  ctx.translate(CARRIER.RAMP_SHIP_Y_FT, -CARRIER.RAMP_SHIP_X_FT)
  ctx.rotate(-CARRIER.ANGLE_DEG * DEG)
  fn()
  ctx.restore()
}

const FONT = '"Arial Black", "Helvetica Neue", Arial, sans-serif'

function text(ctx, s, x, y, size, stretch = 1.25) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, stretch)
  ctx.font = `900 ${size}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(s, 0, 0)
  ctx.restore()
}

function outlinePath(ctx) {
  ctx.beginPath()
  DECK_OUTLINE.forEach(([s, f], i) => (i ? ctx.lineTo(s, -f) : ctx.moveTo(s, -f)))
  ctx.closePath()
}

function drawPaint(ctx) {
  const line = (x0, y0, x1, y1, w, style, dash) => {
    ctx.strokeStyle = style
    ctx.lineWidth = w
    ctx.setLineDash(dash ?? [])
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
    ctx.setLineDash([])
  }

  // ---- the plating underneath ------------------------------------------
  // Expansion joints and lifting plates: faint, but they cross everything.
  for (const f of [-420, -210, 10, 205, 390]) line(-130, -f, 90, -f, 0.3, '#00a')

  // ---- deck edge --------------------------------------------------------
  ctx.save()
  outlinePath(ctx)
  ctx.clip()
  outlinePath(ctx)
  ctx.lineWidth = 5
  ctx.strokeStyle = WHITE
  ctx.stroke()
  outlinePath(ctx)
  ctx.lineWidth = 3.6
  ctx.strokeStyle = '#000'
  ctx.stroke()
  ctx.restore()

  // ---- catapults --------------------------------------------------------
  for (const cat of CATAPULTS) {
    const [f0, s0] = cat.aft
    const [f1, s1] = cat.fwd
    const len = Math.hypot(f1 - f0, s1 - s0)
    ctx.save()
    ctx.translate(s0, -f0)
    ctx.rotate(Math.atan2(s1 - s0, f1 - f0))
    // Cover plates either side of the slot, and the slot.
    line(-2.6, 0, -2.6, -len, 0.22, '#00b')
    line(2.6, 0, 2.6, -len, 0.22, '#00b')
    for (let y = 0; y < len; y += 12) line(-2.6, -y, 2.6, -y, 0.18, '#00b')
    line(0, 4, 0, -len, 0.75, GAP)
    // Wing-tip safety lines.
    if (cat.name < '3') {
      line(-13, 0, -13, -len + 20, 0.6, WHITE, [8, 5])
      line(13, 0, 13, -len + 20, 0.6, WHITE, [8, 5])
    }
    // The launch bar's lead-in, and the jet blast deflector behind it.
    line(0, 30, 0, 4, 0.7, WHITE)
    ctx.strokeStyle = GAP
    ctx.lineWidth = 0.5
    for (const x of [-18, -6, 6]) ctx.strokeRect(x, 36, 12, 14)
    ctx.strokeStyle = cat.name < '3' ? RED : WHITE
    ctx.lineWidth = 0.8
    ctx.setLineDash([3, 3])
    ctx.strokeRect(-19.6, 34.4, 39.2, 17.2)
    ctx.setLineDash([])
    ctx.restore()
  }

  // ---- elevators ----------------------------------------------------------
  // The seam is a real gap you could lose a shoe down.
  for (const e of ELEVATORS) {
    const s = e.side
    const far = s * 130
    ctx.save()
    outlinePath(ctx)
    ctx.clip()
    ctx.strokeStyle = GAP
    ctx.lineWidth = 0.95
    ctx.strokeRect(Math.min(e.inner, far), -e.fwd, Math.abs(far - e.inner), e.fwd - e.aft)
    ctx.strokeStyle = YELLOW
    ctx.lineWidth = 0.7
    ctx.setLineDash([5, 4])
    ctx.strokeRect(Math.min(e.inner + s * 1.6, far), -e.fwd + 1.6, Math.abs(far - e.inner) - 1.6, e.fwd - e.aft - 3.2)
    ctx.setLineDash([])
    ctx.fillStyle = WHITE
    text(ctx, e.name, e.inner + s * 6, -(e.aft + 6), 5, 1.1)
    ctx.restore()
  }
  // Weapons elevators: small hatches with a striped surround.
  for (const [s, f, w, l] of [[24, 60, 9, 16], [36, -44, 9, 16], [-14, 128, 9, 16], [2, 330, 8, 15]]) {
    ctx.strokeStyle = GAP
    ctx.lineWidth = 0.6
    ctx.strokeRect(s - w / 2, -f - l / 2, w, l)
    ctx.strokeStyle = RED
    ctx.lineWidth = 0.6
    ctx.setLineDash([2, 2])
    ctx.strokeRect(s - w / 2 - 1.4, -f - l / 2 - 1.4, w + 2.8, l + 2.8)
    ctx.setLineDash([])
  }
  // Fuelling and hose stations along the edges; parking tees up the street.
  ctx.fillStyle = YELLOW
  for (const [s, f] of [[66, 150], [70, -60], [64, 350], [-108, 200], [-92, -40], [-104, 60], [58, 400]]) {
    ctx.beginPath()
    ctx.moveTo(s, -f - 1.8)
    ctx.lineTo(s + 1.7, -f + 1.4)
    ctx.lineTo(s - 1.7, -f + 1.4)
    ctx.fill()
  }

  // ---- the ship's own centreline, for taxiing up the bow -------------------
  line(3, -230, 3, -478, 0.8, YELLOW, [12, 8])

  // ---- hull number ----------------------------------------------------------
  ctx.fillStyle = WHITE
  text(ctx, '73', 2, -508, 36, 1.35)

  // ---- landing area -----------------------------------------------------------
  onDeck(ctx, () => {
    // Everything an earlier marking left inside the strip is scrubbed first;
    // what the pilot lines up on must be the only thing that says "here".
    // Foul lines, red and white. Nothing may stand inside them.
    for (const s of [-1, 1]) {
      line(s * (LA_HALF + 14), 10, s * (LA_HALF + 14), -LA_LEN, 1.4, WHITE)
      line(s * (LA_HALF + 14), 10, s * (LA_HALF + 14), -LA_LEN, 1.5, RED, [9, 9])
    }
    // Edge stripes, with the ladder that runs up the inside of them.
    for (const s of [-1, 1]) {
      line(s * LA_HALF, 6, s * LA_HALF, -LA_LEN, 1.9, WHITE)
      line(s * (LA_HALF - 5), 6, s * (LA_HALF - 5), -LA_LEN, 0.7, WHITE)
      for (let x = 20; x < LA_LEN; x += 20) line(s * LA_HALF, -x, s * (LA_HALF - 5), -x, 0.9, WHITE)
    }
    // Centreline: long dashes, the thing you actually line up on, between a
    // pair of thin yellow guides.
    for (let x = 10; x < LA_LEN; x += 60) line(0, -x, 0, -(x + 34), 2.2, WHITE)
    for (const s of [-1, 1]) line(s * 2.6, 0, s * 2.7, -LA_LEN, 0.7, YELLOW)

    // The stripe that carries the centreline over the round-down.
    line(0, 14, 0, 0, 3, WHITE)

    CARRIER.WIRES_FT.forEach((wx, i) => {
      // Wear strip under the pendant, and its number outboard to port.
      line(-48, -wx, 48, -wx, 0.5, '#00a')
      ctx.fillStyle = WHITE
      text(ctx, String(i + 1), -47.5, -wx, 7.5, 1.15)
      // Sheave covers.
      ctx.strokeStyle = GAP
      ctx.lineWidth = 0.4
      for (const s of [-1, 1]) ctx.strokeRect(s * 50 - 2.5, -wx - 4, 5, 8)
    })
  })

  // The ramp: square across the stern, because the ship is.
  line(-60, -(-545 + 3), 70, -(-545 + 3), 3.4, WHITE)
}

function drawWear(ctx, k) {
  let seed = 1337
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const gauss = () => rnd() + rnd() + rnd() - 1.5

  // ---- patches of newer and older non-skid -------------------------------
  for (let i = 0; i < 210; i++) {
    const v = Math.round(128 + gauss() * 74)
    ctx.fillStyle = `rgba(0,0,${v},${(0.35 + rnd() * 0.5).toFixed(2)})`
    const s = -130 + rnd() * 215
    const f = -550 + rnd() * 1100
    const w = 6 + rnd() * rnd() * 52
    const l = 8 + rnd() * rnd() * 90
    if (rnd() < 0.45) {
      ctx.save()
      ctx.translate(s, -f)
      ctx.rotate(-CARRIER.ANGLE_DEG * DEG)
      ctx.fillRect(-w / 2, -l / 2, w, l)
      ctx.restore()
    } else ctx.fillRect(s - w / 2, -f - l / 2, w, l)
  }
  // The landing area was last resurfaced as one job, and is worn as one.
  onDeck(ctx, () => {
    ctx.fillStyle = 'rgba(0,0,92,0.45)'
    ctx.fillRect(-LA_HALF - 3, -LA_LEN, LA_HALF * 2 + 6, LA_LEN + 6)
    ctx.fillStyle = 'rgba(0,0,60,0.45)'
    ctx.fillRect(-30, -330, 60, 215)
  })
  // Bare steel: catapult covers and blast deflectors.
  for (const cat of CATAPULTS) {
    const [f0, s0] = cat.aft
    const [f1, s1] = cat.fwd
    ctx.save()
    ctx.translate(s0, -f0)
    ctx.rotate(Math.atan2(s1 - s0, f1 - f0))
    ctx.fillStyle = 'rgba(0,0,205,0.75)'
    ctx.fillRect(-2.6, -Math.hypot(f1 - f0, s1 - s0), 5.2, Math.hypot(f1 - f0, s1 - s0))
    ctx.fillStyle = 'rgba(0,0,225,0.8)'
    ctx.fillRect(-18, 36, 36, 14)
    ctx.restore()
  }

  // ---- what has been left on it --------------------------------------------
  ctx.globalCompositeOperation = 'lighter'
  const stroke = (r, g, a) => (ctx.strokeStyle = `rgba(${r ? 255 : 0},${g ? 255 : 0},0,${a})`)

  // Every trap leaves two black lines and a scratch. They pile up between the
  // two wire and a couple of hundred feet past the four.
  onDeck(ctx, () => {
    ctx.lineCap = 'butt'
    for (let i = 0; i < 900; i++) {
      const c = gauss() * 9
      const start = 150 + rnd() * rnd() * 150 + rnd() * 40
      const len = 30 + rnd() * 210
      const drift = gauss() * 5
      const track = i % 3 === 0 ? 8.2 : 5.6
      stroke(1, 0, (0.035 + rnd() * 0.075).toFixed(3))
      ctx.lineWidth = 0.9 + rnd() * 1.1
      ctx.beginPath()
      for (const s of [-1, 1]) {
        ctx.moveTo(c + s * track, -start)
        ctx.lineTo(c + s * track + drift, -(start + len))
      }
      ctx.stroke()
      if (i % 5 === 0) {
        // Nose gear, and now and then the hook.
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(c, -(start + 20))
        ctx.lineTo(c + drift, -(start + 40 + len))
        ctx.stroke()
      }
    }
    // A general darkening over the touchdown zone.
    const g = ctx.createLinearGradient(0, -110, 0, -640)
    g.addColorStop(0, 'rgba(255,0,0,0)')
    g.addColorStop(0.16, 'rgba(255,0,0,0.034)')
    g.addColorStop(0.42, 'rgba(255,0,0,0.022)')
    g.addColorStop(1, 'rgba(255,0,0,0)')
    ctx.fillStyle = g
    // Built up in overlapping strips so that it has no edge to it.
    for (let w = 5; w < 29; w += 1.5) ctx.fillRect(-w + gauss() * 2, -640 + rnd() * 60, w * 2, 470 + rnd() * 60)
  })

  // Tyres everywhere else: taxi routes up the bow and down the street.
  const routes = [
    [[180, -60], [260, -20], [400, 0], [500, 4]],
    [[190, -70], [150, 10], [40, 26], [-60, 34]],
    [[-80, 30], [20, 40], [150, 40], [300, 34], [430, 20]],
    [[260, -30], [330, -60], [420, -50], [480, -30]],
    [[60, 40], [150, 0], [240, -60], [300, -84]],
  ]
  for (let i = 0; i < 420; i++) {
    const r = routes[i % routes.length]
    const o = gauss() * 15
    const t = 7 + rnd() * 2
    stroke(1, 0, (0.03 + rnd() * 0.05).toFixed(3))
    ctx.lineWidth = 0.8 + rnd() * 0.5
    for (const s of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(r[0][1] + o + s * t, -r[0][0])
      ctx.bezierCurveTo(r[1][1] + o + s * t, -r[1][0], r[2][1] + o + s * t, -r[2][0], r[3][1] + o * 0.6 + s * t, -r[3][0])
      ctx.stroke()
    }
  }

  // ---- scorch behind the blast deflectors -----------------------------------
  for (const cat of CATAPULTS) {
    const [f0, s0] = cat.aft
    const [f1, s1] = cat.fwd
    ctx.save()
    ctx.translate(s0, -f0)
    ctx.rotate(Math.atan2(s1 - s0, f1 - f0))
    for (const x of [-4.5, 4.5]) {
      for (let i = 0; i < 26; i++) {
        const y = 20 + rnd() * 26
        const rr = 5 + rnd() * 12
        const gr = ctx.createRadialGradient(x, y, 0, x, y, rr)
        gr.addColorStop(0, 'rgba(0,255,0,0.10)')
        gr.addColorStop(1, 'rgba(0,255,0,0)')
        ctx.fillStyle = gr
        ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2)
      }
    }
    // Steam and grease along the track.
    for (let i = 0; i < 40; i++) {
      stroke(rnd() < 0.5, 1, 0.05)
      ctx.lineWidth = 2 + rnd() * 7
      const y = -rnd() * 300
      ctx.beginPath()
      ctx.moveTo(gauss() * 2, y)
      ctx.lineTo(gauss() * 2, y - 20 - rnd() * 60)
      ctx.stroke()
    }
    ctx.restore()
  }

  // ---- the foot of the island -------------------------------------------------
  // Where a wall meets a deck there is less sky, and nobody can get a scrubber in.
  for (const [p, s, lo, , a, f] of ISLAND_BLOCKS) {
    if (lo > 0) continue
    for (let w = 1; w < 15; w *= 1.5) {
      ctx.fillStyle = 'rgba(0,255,0,0.11)'
      ctx.fillRect(p - w, -f - w, s - p + 2 * w, f - a + 2 * w)
    }
  }

  // The same under the crane, which never seems to move.
  for (let w = 0; w < 5; w += 1) {
    const { fwd, stbd, halfWidth, tail } = CRASH_CRANE
    ctx.fillStyle = 'rgba(0,255,0,0.17)'
    ctx.fillRect(stbd - halfWidth + 2 - w, -fwd - tail + 2 - w, 2 * (halfWidth - 2 + w), 2 * (tail - 2 + w))
  }

  // ---- spills ----------------------------------------------------------------
  for (let i = 0; i < 620; i++) {
    const s = -122 + rnd() * 198
    const f = -530 + rnd() * 1060
    const rr = 0.6 + rnd() * rnd() * 5
    const wet = rnd() < 0.5
    const gr = ctx.createRadialGradient(s, -f, 0, s, -f, rr)
    const a = 0.1 + rnd() * 0.4
    gr.addColorStop(0, `rgba(${wet ? 200 : 40},255,0,${a.toFixed(2)})`)
    gr.addColorStop(0.55, `rgba(${wet ? 160 : 20},220,0,${(a * 0.7).toFixed(2)})`)
    gr.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gr
    ctx.fillRect(s - rr, -f - rr, rr * 2, rr * 2)
  }
  // Grime streaming aft along the wind from every one of them.
  for (let i = 0; i < 160; i++) {
    const s = -115 + rnd() * 185
    const f = -480 + rnd() * 980
    stroke(0, 1, (0.02 + rnd() * 0.06).toFixed(3))
    ctx.lineWidth = 1 + rnd() * 5
    ctx.beginPath()
    ctx.moveTo(s, -f)
    ctx.lineTo(s + gauss() * 3, -f + 20 + rnd() * 80)
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'source-over'
}

function canvasTexture(canvas, anisotropy) {
  const t = new THREE.CanvasTexture(canvas)
  // Coverage, not colour.
  t.colorSpace = THREE.NoColorSpace
  t.anisotropy = anisotropy
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  return t
}

/**
 * @param {{pxPerFt?: number}} o pixels per foot of the paint canvas. Six gives
 *        6,720 px down the ship; phones take three, and stay under the 4,096
 *        that is all some of them allow.
 */
export function createDeckTextures({ pxPerFt = 6, anisotropy = 16 } = {}) {
  const paint = makeCanvas(pxPerFt, '#000')
  drawPaint(paint.ctx)
  const k = Math.min(2, pxPerFt * 0.5)
  const wear = makeCanvas(k, 'rgb(0,0,128)')
  drawWear(wear.ctx, k)
  return { paint: canvasTexture(paint.canvas, anisotropy), wear: canvasTexture(wear.canvas, 8) }
}

const f1 = (n) => Number(n).toFixed(6)

/** Works in the ship's own metres, so it needs no uv on the mesh. */
export function deckMaterial(textures, deck) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.85 })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tPaint = { value: deck.paint }
    shader.uniforms.tWear = { value: deck.wear }
    shader.uniforms.tGrime = { value: textures.grime }
    shader.uniforms.tNonSkid = { value: textures.nonSkid }
    shader.uniforms.uTexel = { value: new THREE.Vector2(deck.paint.image.width, deck.paint.image.height) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShipP; varying vec3 vAxisX; varying vec3 vAxisZ;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vShipP = position;
        vAxisX = normalMatrix * vec3(1.0, 0.0, 0.0);
        vAxisZ = normalMatrix * vec3(0.0, 0.0, 1.0);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vShipP; varying vec3 vAxisX; varying vec3 vAxisZ;
        uniform sampler2D tPaint, tWear, tGrime, tNonSkid;
        uniform vec2 uTexel;
        vec2 deckTilt; float deckRough; float deckBump;
        ${BUMP_GLSL}
        // One tie-down fitting per cell: a dished cup with a cross bar in it.
        vec2 tieDown(vec2 p, float px) {
          const float PITCH = 1.95;
          vec2 q = (fract(p / PITCH) - 0.5) * PITCH;
          float r = length(q);
          float aa = px * 0.75 + 0.002;
          float cup = 1.0 - smoothstep(0.125 - aa, 0.125 + aa, r);
          float rim = (1.0 - smoothstep(0.0, aa + 0.012, abs(r - 0.135)));
          vec2 d = vec2(abs(q.x + q.y), abs(q.x - q.y)) * 0.7071;
          float bars = (1.0 - smoothstep(0.018 - aa * 0.5, 0.018 + aa, min(d.x, d.y))) * cup;
          float seen = 1.0 / (1.0 + px * px * 60.0);
          return vec2(cup * (1.0 - bars * 0.75), rim) * seen;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        vec2 dp = vShipP.xz;
        vec2 duv = vec2((dp.x - ${f1(DECK_BOUNDS.PORT_FT * FT_TO_M)}) / ${f1(spanS * FT_TO_M)},
                        1.0 - (dp.y - ${f1(-DECK_BOUNDS.BOW_FT * FT_TO_M)}) / ${f1(spanF * FT_TO_M)});
        float px = max(length(dFdx(dp)), length(dFdy(dp)));
        vec3 cover = texture2D(tPaint, duv).rgb;
        // Texels per pixel. Close up this is small and the smeared edge of a
        // magnified texel is squeezed back to one pixel wide.
        vec2 tpp = fwidth(duv * uTexel);
        float soft = clamp(min(tpp.x, tpp.y) * 0.75, 0.16, 0.5);
        cover = clamp((cover - 0.5) / (2.0 * soft) + 0.5, 0.0, 1.0);

        vec3 wear = texture2D(tWear, duv).rgb;
        vec4 n0 = texture2D(tGrime, dp / 61.0);
        vec4 n1 = texture2D(tGrime, dp / 13.7 + 0.41);
        vec4 n2 = texture2D(tGrime, dp / 2.9 + 0.17);
        vec4 grit = texture2D(tNonSkid, dp / 0.62);
        vec4 grit2 = texture2D(tNonSkid, dp.yx / 2.3);

        float mottle = (n0.r - 0.5) * 0.42 + (n1.r - 0.5) * 0.40 + (n2.r - 0.5) * 0.22;
        float age = (wear.b - 0.502) * 1.5;
        vec3 base = vec3(0.088, 0.091, 0.096) * (1.0 + mottle + age);
        // Dry salt and foot traffic lift the tops of the grit.
        base *= 0.82 + 0.36 * grit.b + 0.12 * (grit2.b - 0.5);

        float rubber = clamp(wear.r * (0.75 + 0.6 * n2.r), 0.0, 1.0);
        float burnt = clamp(wear.g * (0.6 + 0.9 * n1.r), 0.0, 1.0);

        // Old paint goes first where the wheels go, and in flakes.
        float flake = n2.r * 0.55 + grit2.b * 0.30 + n1.b * 0.25;
        float kept = 1.0 - smoothstep(0.60, 0.78, flake + rubber * 0.10 + burnt * 0.12) * 0.72;
        float red = min(cover.r, cover.g);
        vec3 ink = vec3(cover.r - red, cover.g - red, red) * kept;
        float painted = clamp(ink.x + ink.y + ink.z, 0.0, 1.0);
        vec3 inkCol = (vec3(0.60, 0.60, 0.575) * ink.x + vec3(0.56, 0.36, 0.035) * ink.y + vec3(0.40, 0.045, 0.03) * ink.z) / max(painted, 1e-3);
        inkCol *= 0.86 + 0.28 * n1.r + 0.10 * (grit.b - 0.5);
        vec3 col = mix(base, inkCol, painted);

        col = mix(col, vec3(0.020, 0.020, 0.021), rubber * (0.80 - 0.42 * painted));
        col = mix(col, vec3(0.030, 0.027, 0.024), burnt * 0.62);

        vec2 tie = tieDown(dp, px);
        col *= 1.0 - tie.x * 0.82;
        col = mix(col, vec3(0.16, 0.155, 0.145), tie.y * 0.35 * (1.0 - rubber));
        col = mix(col, vec3(0.006), cover.b);

        diffuseColor.rgb *= max(col, vec3(0.0));
        deckRough = -painted * 0.18 - rubber * 0.26 - burnt * 0.16 + (n1.r - 0.5) * 0.16;
        float close = 1.0 / (1.0 + px * 40.0);
        deckTilt = ((grit.xy - 0.5) * 1.15 * close + (grit2.xy - 0.5) * 0.35 / (1.0 + px * 8.0)) * (1.0 - rubber * 0.5);
        deckBump = -tie.x * 0.03 - cover.b * 0.02 + n1.a * 0.02;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + deckRough, 0.35, 1.0);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = bumpNormal(normal, -vViewPosition, deckBump);
        normal = normalize(normal + normalize(vAxisX) * deckTilt.x + normalize(vAxisZ) * deckTilt.y);`,
      )
  }
  mat.customProgramCacheKey = () => 'ship-deck'
  return mat
}
