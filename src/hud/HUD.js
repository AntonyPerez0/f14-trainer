import * as THREE from 'three'

import { aoaLamps } from '../cockpit/indexer.js'
import { radarAltFt } from '../cockpit/instruments.js'
import { openingPoints } from '../cockpit/pitLayout.js'
import { coamingRim } from '../cockpit/shell.js'
import { AIRCRAFT, CARRIER, PATTERN } from '../config/constants.js'
import { DEG, clamp, pad, wrapDeg360 } from '../util/units.js'
import {
  HUD_DEPRESSION_DEG, HUD_FIELD_DEG, LDG, PITCH_LINES, bracketY, fitting, headingBand, headingMarks, outside, pxPerDeg,
  raltY, vsiY,
} from './combiner.js'
import { strokeText, strokeWidth } from './strokeFont.js'

/**
 * Head-up display, drawn on a 2D canvas over the WebGL view.
 *
 * Canvas rather than WebGL because HUD symbology is thin bright strokes, which
 * is precisely what a 2D context is good at and what a 3D renderer has to fight
 * for. What needs 3D is where the glass is and where the velocity vector goes,
 * and those are directions put through the same camera as the world.
 *
 * In the cockpit this is the F-14B's own display in LDG, which is the button a
 * Tomcat pilot presses at marshal and leaves in until he is on deck: see
 * combiner.js for the format, and for what is not in it. It is trimmed by the
 * projector's field, by the frame of the windscreen it is thrown on, and by the
 * coaming you look over to see it.
 *
 * What else is in here is the trainer's and not the aeroplane's. Outside the
 * cockpit there is no windscreen, so the numbers are laid across the picture as
 * the data overlay they then are, with the indexer beside them. And the ball is
 * repeated at the edge of the screen, labelled as what it is.
 */

const GREEN = '#3dff9a'
const AMBER = '#ffb02e'
const RED = '#ff4d4d'
const DIM = 'rgba(61,255,154,0.72)'
/** The HUD's own light, and the edge that keeps it readable on a white cloud. */
const BEAM = '#7dffb0'
const EDGE = 'rgba(0,26,14,0.55)'

export class HUD {
  constructor(container) {
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'hud'
    container.appendChild(this.canvas)
    this.ctx = this.canvas.getContext('2d')

    this.dpr = Math.min(window.devicePixelRatio, 2)
    this.enabled = true

    this._v = new THREE.Vector3()
    this._p = new THREE.Vector3()

    this._onResize = () => this.resize()
    window.addEventListener('resize', this._onResize)
    this.resize()
  }

  resize() {
    const w = this.canvas.parentElement.clientWidth || window.innerWidth
    const h = this.canvas.parentElement.clientHeight || window.innerHeight
    this.canvas.width = Math.floor(w * this.dpr)
    this.canvas.height = Math.floor(h * this.dpr)
    this.w = w
    this.h = h
  }

  /**
   * Project a world-space direction from the camera onto the screen.
   * @returns {{x:number,y:number,visible:boolean}}
   */
  _projectDir(camera, dir) {
    this._p.copy(camera.position).addScaledVector(dir, 4000)
    this._v.copy(this._p).project(camera)
    return {
      x: (this._v.x * 0.5 + 0.5) * this.w,
      y: (-this._v.y * 0.5 + 0.5) * this.h,
      visible: this._v.z < 1,
    }
  }

  /**
   * @param {object} ctx
   * @param {import('../rails/RailsFlight.js').RailState} ctx.state
   * @param {THREE.Camera} ctx.camera
   * @param {boolean} ctx.cockpit
   * @param {boolean} [ctx.tower]
   * @param {object|null} ctx.approach
   */
  draw(ctx) {
    const g = this.ctx
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, this.w, this.h)
    if (!this.enabled) return

    const { state, camera, cockpit, tower, approach } = ctx
    // Too small a window for the desktop arrangement. The same two numbers as
    // the stylesheet's small-screen query.
    this._compact = this.w <= 900 || this.h <= 560

    // Vector3.project() reads camera.matrixWorldInverse, which is normally
    // only refreshed inside WebGLRenderer.render(). In the cockpit view the
    // camera's transform is assigned directly rather than through lookAt(), so
    // without this the pitch ladder and the flight path marker are drawn from
    // the PREVIOUS frame's attitude — a degree of lag in a hard break, and
    // complete nonsense on the first frame.
    camera.updateMatrixWorld()
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert()

    g.lineCap = 'butt'
    g.lineJoin = 'miter'
    g.font = '600 13px ui-monospace, monospace'
    g.textBaseline = 'middle'

    if (cockpit) {
      this._windscreen(g, camera, state)
    } else {
      // Not on a small screen, where THE JET already gives the numbers and the
      // boxes landed underneath it.
      if (!this._compact) {
        this._tapes(g, state, {
          cx: this.w / 2, cy: this.h / 2, w: this.w, h: this.h, offset: this._tapeOffset(), speedX: this._speedX(), tower,
        })
      }
    }

    // What is NOT drawn here any more is anything a DOM panel already says. The
    // pattern cue was a third copy of the current step, painted across the phase
    // strip, and the engineering readouts were a second copy of THE JET, painted
    // underneath the key list and the model credit. What survives is what only
    // this canvas has: the HUD, the AoA indexer and the ball.
    if (state.gearNorm > 0.5) {
      // Not in the cockpit, which has the real unit on its windscreen frame.
      if (!state.weightOnWheels && !cockpit) this._indexer(g, state)
      if (approach) this._approachBlock(g, approach)
    }
  }

  /* ------------------------------------------------------------------ */

  /** Where a direction fixed in the aeroplane is on screen, degrees right and up. */
  _projectBody(camera, state, azDeg, elDeg) {
    const a = azDeg * DEG
    const e = elDeg * DEG
    const d = (this._d ??= new THREE.Vector3())
    d.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).applyQuaternion(state.quaternion)
    return this._projectDir(camera, d)
  }

  /**
   * The symbology, on the flat pane of the windscreen.
   *
   * Everything is worked out in degrees from the aircraft symbol and put on
   * screen through the two directions a degree right and a degree up of it, so
   * it turns with your head, grows with the zoom and leaves the view with the
   * windscreen when you look over your shoulder.
   */
  _windscreen(g, camera, state) {
    if (!state.quaternion || !state.position) return
    const o = this._projectBody(camera, state, 0, -HUD_DEPRESSION_DEG)
    if (!o.visible) return
    // Past here the whole field is off the edge of the picture, and a little
    // further round the arithmetic below starts drawing it on the side windows.
    const off = Math.acos(clamp(this._d.dot(camera.getWorldDirection(this._f ??= new THREE.Vector3())), -1, 1))
    const corner = Math.atan(Math.tan((camera.fov * DEG) / 2) * Math.hypot(1, this.w / this.h))
    if (off > corner + (HUD_FIELD_DEG / 2 + 1) * DEG) return
    const r = this._projectBody(camera, state, 1, -HUD_DEPRESSION_DEG)
    const t = this._projectBody(camera, state, 0, 1 - HUD_DEPRESSION_DEG)
    const [rx, ry, tx, ty] = [r.x - o.x, r.y - o.y, t.x - o.x, t.y - o.y]
    const reach = Math.hypot(rx, ry) * HUD_FIELD_DEG * 0.7
    if (o.x < -reach || o.x > this.w + reach || o.y < -reach || o.y > this.h + reach) return
    const at = (x, y) => [o.x + x * rx + y * tx, o.y + x * ry + y * ty]

    g.save()
    // The projector's field first, then the hole in the frame, then whatever
    // of that is behind the coaming. None of them is drawn: what they are is
    // where the symbols stop.
    g.beginPath()
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2
      g.lineTo(...at((Math.cos(a) * HUD_FIELD_DEG) / 2, (Math.sin(a) * HUD_FIELD_DEG) / 2))
    }
    g.clip()
    this._clipToOpening(g, camera, state)
    this._clipToCoaming(g, camera, state)

    const ppd = pxPerDeg(camera.fov, this.h)
    const fit = fitting(ppd)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    this._landing(at, camera, state, { ...fit, ppd })
    this._strike(g, fit.linePx)
    g.restore()
  }

  /** Trim to the rounded opening, wherever the real piece of metal is. */
  _clipToOpening(g, camera, state) {
    this._rim ??= openingPoints(40)
    const p = (this._q ??= new THREE.Vector3())
    g.beginPath()
    for (const q of this._rim) {
      p.set(...q).applyQuaternion(state.quaternion).add(state.position).applyMatrix4(camera.matrixWorldInverse)
      // Looking so far round that some of it is behind you: the field alone
      // will do, because there is a canopy bow in the way by then.
      if (p.z > -0.05) return
      p.applyMatrix4(camera.projectionMatrix)
      g.lineTo((p.x * 0.5 + 0.5) * this.w, (-p.y * 0.5 + 0.5) * this.h)
    }
    g.clip()
  }

  /**
   * Trim to what the pilot can see over the glareshield.
   *
   * The pane goes on down behind it, so with the seat run to the bottom the
   * velocity vector used to be drawn across the switches of the weapons panel.
   * Measured from where the eye is this frame, because the seat moves and so
   * does a head.
   */
  _clipToCoaming(g, camera, state) {
    const p = (this._q ??= new THREE.Vector3())
    const back = (this._back ??= new THREE.Quaternion()).copy(state.quaternion).invert()
    p.copy(camera.position).sub(state.position).applyQuaternion(back)
    // Only when it has moved, and then by more than anybody could see.
    const was = (this._rimEye ??= new THREE.Vector3(1e9, 0, 0))
    if (was.distanceToSquared(p) > 1e-8) {
      was.copy(p)
      this._coaming = coamingRim(p)
    }
    const rim = this._coaming
    const path = []
    const add = (u, v) => {
      p.set(u, v, -1).applyQuaternion(state.quaternion).transformDirection(camera.matrixWorldInverse)
      if (p.z > -0.05) return false
      p.applyMatrix4(camera.projectionMatrix)
      path.push([(p.x * 0.5 + 0.5) * this.w, (-p.y * 0.5 + 0.5) * this.h])
      return true
    }
    // Along the top of it, and back round well above the pane.
    for (const [u, v] of rim) if (!add(u, v)) return
    if (!add(rim[rim.length - 1][0], 0.55) || !add(rim[0][0], 0.55)) return
    g.beginPath()
    for (const q of path) g.lineTo(...q)
    g.clip()
  }

  /**
   * The landing format, as strokes and dots in screen pixels.
   *
   * The scales, the figures and the aircraft symbol are fixed on the glass. The
   * pitch lines move past the symbol a degree for a degree and turn about it.
   * The velocity vector is laid on the world.
   */
  _landing(at, camera, state, { spread, digitPx, smallPx, headingY, headingEvery, ppd }) {
    const lines = (this._lines = [])
    const dots = (this._dots = [])
    const line = (...xy) => {
      const pts = []
      for (let i = 0; i < xy.length; i += 2) pts.push(...at(xy[i], xy[i + 1]))
      lines.push(pts)
    }
    const K = spread
    const fixed = (...xy) => line(...xy.map((v) => v * K))
    const dot = (x, y) => dots.push(at(x * K, y * K))
    // Text by height in pixels, about a point already in degrees.
    const text = (s, x, y, px, align = 0, turn = 0) => {
      const c = Math.cos(turn)
      const q = Math.sin(turn)
      const h = px / ppd
      let pts = null
      strokeText(s, 0, 0, h, (a, b, start) => {
        if (start) lines.push((pts = []))
        pts.push(...at(x + a * c - b * q, y + a * q + b * c))
      }, align)
    }

    // ---- magnetic heading --------------------------------------------------
    const H = LDG.heading
    for (const m of headingMarks(state.headingDeg, headingEvery)) {
      if (m.deg % 10) dot(m.x, H.y)
      else fixed(m.x, H.y - 0.2, m.x, H.y + 0.2)
      if (m.label) text(m.label, m.x * K, headingY, digitPx)
    }
    fixed(-0.27, H.caretY - 0.5, 0, H.caretY, 0.27, H.caretY - 0.5)

    // ---- vertical speed, thousands of feet a minute -------------------------
    const V = LDG.vsi
    for (let i = 0; i < V.dots; i++) dot(V.x, vsiY((i - (V.dots - 1) / 2) * V.stepFpm))
    for (const k of [1, 0, -1]) text(k > 0 ? '+1' : String(k), (V.labelX + 0.35) * K, vsiY(k * 1000) * K, digitPx, 1)
    const vy = vsiY(state.vsFpm ?? 0)
    fixed(V.x + 0.85, vy + 0.27, V.x + 0.35, vy, V.x + 0.85, vy - 0.27)

    // ---- radar altitude, thousands of feet ----------------------------------
    const A = LDG.ralt
    for (let i = 0; i < A.dots; i++) dot(A.x, raltY(i * A.stepFt))
    text('1', (A.labelX - 0.3) * K, raltY(1000) * K, digitPx, -1)
    text('0', (A.labelX - 0.3) * K, raltY(0) * K, digitPx, -1)
    const ay = raltY(radarAltFt(state))
    fixed(A.x - 0.85, ay + 0.27, A.x - 0.35, ay, A.x - 0.85, ay - 0.27)
    // Where the two carets are. A figure on the end of a pitch line that lands on
    // one reads as another digit, +10 as +107, so that figure is left out: the
    // same number is still there on the other end of the line.
    const digit = LDG.small
    const carets = [[V.x + 0.35, vy], [A.x - 0.85, ay]].map(([x, y]) => [
      x * K - digit, (y - 0.4) * K, (x + 0.5) * K + digit, (y + 0.4) * K,
    ])

    // ---- the aeroplane -------------------------------------------------------
    const S = LDG.symbol
    for (const s of [-1, 1]) line(s * S.outer, 0, s * S.inner, 0, s * S.inner, -S.leg)
    dots.push(at(0, 0))

    // ---- pitch lines ---------------------------------------------------------
    // Bank to the right and the world leans to the left.
    const roll = (state.rollDeg ?? 0) * DEG
    const c = Math.cos(roll)
    const q = Math.sin(roll)
    const turned = (x, y) => [x * c - y * q, x * q + y * c]
    const L = LDG.line
    const [band, caret] = headingBand({ spread, digitPx, smallPx, headingY }, ppd)
    for (const p of PITCH_LINES) {
      const y = p - (state.pitchDeg ?? 0)
      if (Math.abs(y) > HUD_FIELD_DEG / 2) continue
      for (const s of [-1, 1]) {
        // Below the horizon each side is three dashes.
        const span = L.outer - L.inner
        const parts = p < 0 ? [[0, 0.22], [0.39, 0.61], [0.78, 1]] : [[0, 1]]
        const tip = turned(s * L.outer, y)
        for (const [a, b] of parts) {
          const from = turned(s * (L.inner + a * span), y)
          const to = turned(s * (L.inner + b * span), y)
          const part = (f, t, k) => [f[0] + (t[0] - f[0]) * k, f[1] + (t[1] - f[1]) * k]
          for (const [j, k] of outside(from, to, band)) {
            const [f, t] = [part(from, to, j), part(from, to, k)]
            for (const [m, n] of outside(f, t, caret)) line(...part(f, t, m), ...part(f, t, n))
          }
        }
        if (!p) continue
        // Its figures, under the end of it. They go when the end does, or a
        // number would be left hanging under nothing.
        const label = p > 0 ? `+${p}` : String(p)
        const tall = smallPx / ppd
        const [tx, ty] = turned(s * L.outer, y - 0.18 - tall / 2)
        const hw = (strokeWidth(label) * tall) / 2
        const ex = Math.abs(c) * hw + (Math.abs(q) * tall) / 2
        const ey = Math.abs(q) * hw + (Math.abs(c) * tall) / 2
        const within = (box, x0, y0, x, y1) => x + x0 > box[0] && x - x0 < box[2] && y1 + y0 > box[1] && y1 - y0 < box[3]
        if (within(band, 0, 0, ...tip)) continue
        if (![band, ...carets].some((box) => within(box, ex, ey, tx, ty))) text(label, tx, ty, smallPx, 0, roll)
      }
    }

    // ---- angle of attack: only with the wheels down ---------------------------
    if (state.gearNorm > 0.98) {
      const E = LDG.bracket
      const y = bracketY(state.aoaUnits, AIRCRAFT.ONSPEED_AOA_UNITS)
      line(E.x + E.arm, y + E.half, E.x, y + E.half, E.x, y - E.half, E.x + E.arm, y - E.half)
      line(E.x, y, E.x + E.arm * 0.8, y)
    }

    // ---- where you are going --------------------------------------------------
    if (state.velocity.length() < 4) return
    const w = this._projectDir(camera, (this._vel ??= new THREE.Vector3()).copy(state.velocity).normalize())
    if (!w.visible) return
    const M = LDG.vector
    const [ax, ay0] = at(0, 0)
    const put = (...xy) => {
      const pts = []
      for (let i = 0; i < xy.length; i += 2) {
        const [x, y] = at(xy[i], xy[i + 1])
        pts.push(w.x + x - ax, w.y + y - ay0)
      }
      lines.push(pts)
    }
    const ring = []
    for (let i = 0; i <= 16; i++) ring.push(Math.cos((i / 8) * Math.PI) * M.r, Math.sin((i / 8) * Math.PI) * M.r)
    put(...ring)
    put(-M.wing, 0, -M.r, 0)
    put(M.r, 0, M.wing, 0)
    put(0, M.r, 0, M.tail)
  }

  /** Everything in one pass of the beam, over one pass of its dark edge. */
  _strike(g, width) {
    const run = (style, w) => {
      g.strokeStyle = style
      g.lineWidth = w
      g.beginPath()
      for (const p of this._lines) {
        g.moveTo(p[0], p[1])
        for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1])
      }
      g.stroke()
      g.lineWidth = w + width * 0.7
      g.beginPath()
      for (const [x, y] of this._dots) {
        g.moveTo(x, y)
        g.lineTo(x + 0.01, y)
      }
      g.stroke()
    }
    run(EDGE, width + 2.2)
    run(BEAM, width)
  }

  /**
   * Airspeed, altitude and heading, laid out inside a box.
   *
   * The data overlay of the outside views, and nothing to do with the
   * aeroplane's own HUD, which has neither airspeed nor altitude on it.
   */
  _tapes(g, state, box) {
    const { cx, cy, w, h } = box
    const offset = box.offset ?? w * 0.28
    const tapeH = Math.min(h * 0.46, 340)
    const scale = clamp(h / 380, 0.8, 1)
    const px = (n) => `600 ${(n * scale).toFixed(1)}px ui-monospace, monospace`
    g.font = px(13)

    // ---- airspeed, left --------------------------------------------------
    this._tape(g, {
      x: box.speedX ?? cx - offset,
      y: cy,
      h: tapeH,
      value: state.kcas,
      step: 10,
      majorStep: 50,
      perUnit: tapeH / 160,
      align: 'right',
      label: 'KIAS',
      scale,
    })

    // ---- altitude, right -------------------------------------------------
    this._tape(g, {
      x: cx + offset,
      y: cy,
      h: tapeH,
      value: state.altFt,
      step: 100,
      majorStep: 500,
      // Eight hundred feet either side is more than a CASE 1 pattern needs.
      perUnit: tapeH / 1600,
      align: 'left',
      label: 'FT MSL',
      scale,
    })

    // ---- heading, top ----------------------------------------------------
    const hdg = wrapDeg360(state.headingDeg)
    // Eighteen degrees either side, so that the labels have room.
    const spanDeg = 18
    const tapeW = w * 0.52
    const pxPerDeg = tapeW / (spanDeg * 2)
    const topY = this._headingY(cy - h * 0.4, 22 * scale)
    // The tower camera holds the aeroplane high in the picture, and far off it is
    // no bigger than a tick. Under the card the tape would lie right across it.
    if (box.tower && this._cardFoot) return

    g.save()
    g.beginPath()
    g.rect(cx - tapeW / 2, topY - 22 * scale, tapeW, 34 * scale)
    g.clip()
    g.strokeStyle = DIM
    g.fillStyle = GREEN
    g.textAlign = 'center'
    for (let d = -spanDeg; d <= spanDeg; d += 5) {
      const tick = Math.round((hdg + d) / 5) * 5
      const x = cx + (tick - hdg) * pxPerDeg
      const major = tick % 10 === 0
      g.lineWidth = major ? 1.6 : 1
      g.beginPath()
      g.moveTo(x, topY - 6 * scale)
      g.lineTo(x, topY + (major ? 6 : 2) * scale)
      g.stroke()
      // Not one that the end of the tape would cut in half: 30 is not 3.
      if (major && Math.abs(x - cx) < tapeW / 2 - 12 * scale) g.fillText(pad(wrapDeg360(tick) / 10, 2), x, topY - 15 * scale)
    }
    g.restore()

    g.strokeStyle = GREEN
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(cx, topY + 12 * scale)
    g.lineTo(cx - 6 * scale, topY + 21 * scale)
    g.lineTo(cx + 6 * scale, topY + 21 * scale)
    g.closePath()
    g.stroke()
    g.fillStyle = GREEN
    g.textAlign = 'center'
    g.fillText(pad(hdg, 3), cx, topY + 34 * scale)
    g.font = '600 13px ui-monospace, monospace'
  }

  _tape(g, o) {
    const { x, y, h, value, step, majorStep, perUnit, align, label } = o
    const half = h / 2
    const k = o.scale ?? 1
    const s = (n) => n * k

    g.save()
    g.beginPath()
    g.rect(align === 'right' ? x - s(74) : x - s(6), y - half, s(80), h)
    g.clip()

    g.strokeStyle = DIM
    g.fillStyle = GREEN
    g.textAlign = align
    const first = Math.floor((value - half / perUnit) / step) * step
    const last = Math.ceil((value + half / perUnit) / step) * step
    for (let v = first; v <= last; v += step) {
      const ty = y + (value - v) * perUnit
      const major = Math.abs(v % majorStep) < 1e-6
      g.lineWidth = major ? 1.8 : 1
      const len = s(major ? 14 : 7)
      g.beginPath()
      if (align === 'right') {
        g.moveTo(x, ty)
        g.lineTo(x - len, ty)
      } else {
        g.moveTo(x, ty)
        g.lineTo(x + len, ty)
      }
      g.stroke()
      // The readout window blanks the scale behind it, the way a real tape
      // does. Without this the value box lands on top of a tick label.
      const behindBox = Math.abs(ty - y) < s(16)
      // And a label whose centre is outside the window is not drawn at all,
      // rather than drawn and sliced in half by the clip. A tape ending in a
      // severed numeral reads as a rendering fault, not as a scale running off
      // the end of its window.
      const outsideWindow = Math.abs(ty - y) > half - s(7)
      if (major && !behindBox && !outsideWindow) {
        g.fillText(String(Math.round(v)), align === 'right' ? x - s(20) : x + s(20), ty)
      }
    }
    g.restore()

    // Current value box.
    g.strokeStyle = GREEN
    g.fillStyle = 'rgba(4,10,12,0.88)'
    g.lineWidth = 1.6
    const bw = s(52)
    const bx = align === 'right' ? x - bw - s(2) : x + s(2)
    g.beginPath()
    g.rect(bx, y - s(13), bw, s(26))
    g.fill()
    g.stroke()
    g.fillStyle = GREEN
    g.textAlign = 'center'
    g.font = `700 ${s(14).toFixed(1)}px ui-monospace, monospace`
    g.fillText(String(Math.round(value)), bx + bw / 2, y)
    if (label) {
      g.font = `600 ${s(11).toFixed(1)}px ui-monospace, monospace`
      g.fillStyle = DIM
      g.fillText(label, bx + bw / 2, y - half - s(14))
    }
    g.font = `600 ${s(13).toFixed(1)}px ui-monospace, monospace`
  }

  /** How far out the external tapes go: clear of the panels either side. */
  _tapeOffset() {
    return Math.min(this.w * 0.28, this.w / 2 - (this.w < 1200 ? 250 : 340))
  }

  /** The airspeed tape, moved in if the checklist reaches that far. */
  _speedX() {
    return Math.max(this.w / 2 - this._tapeOffset(), panelEdges().list + 62)
  }

  /**
   * How far down the heading tape goes: near the top of the picture, or under
   * the instruction card where that is at the top too, which it is wherever
   * there are buttons on the screen.
   *
   * The card is taller for some steps than for others. Once the tape has made
   * way for the tallest it stays there, because a scale that hops about while
   * you are reading it is worse than one that is a little low.
   */
  _headingY(y, above) {
    const card = panelEdges().card
    if (this._cardFor !== this.w * 10000 + this.h || !card) {
      this._cardFor = this.w * 10000 + this.h
      this._cardFoot = 0
    }
    if (card < this.h / 2) this._cardFoot = Math.max(this._cardFoot, card)
    return this._cardFoot ? Math.max(y, this._cardFoot + 8 + above) : y
  }

  /**
   * The three angle-of-attack lamps, for the views from outside.
   *
   * On an F-14 the indexer is a separate unit on the left leg of the windscreen
   * frame, in the corner of your eye while you look past it at the ball. The
   * cockpit has that one; this copy keeps the same thresholds.
   */
  _indexer(g, state) {
    // Outboard of the airspeed tape. On a small screen there is no tape to sit
    // beside, so it goes by the ball.
    const x = this._compact ? panelEdges().left + 132 : this._speedX() + 34
    const y = this._compact ? this.h - 160 : this.h / 2
    const lamps = aoaLamps(state.aoaUnits)

    // Each chevron points the way the nose has to go. Slow is the top lamp,
    // pointing down; fast is the bottom one, pointing up.
    g.lineWidth = 2.4
    g.strokeStyle = lamps.slow ? '#22ff55' : 'rgba(34,255,85,0.15)'
    g.beginPath()
    g.moveTo(x - 9, y - 30)
    g.lineTo(x, y - 20)
    g.lineTo(x + 9, y - 30)
    g.stroke()

    g.strokeStyle = lamps.on ? AMBER : 'rgba(255,176,46,0.15)'
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.stroke()

    g.strokeStyle = lamps.fast ? RED : 'rgba(255,59,48,0.15)'
    g.beginPath()
    g.moveTo(x - 9, y + 30)
    g.lineTo(x, y + 20)
    g.lineTo(x + 9, y + 30)
    g.stroke()
  }

  /**
   * Ball repeater, lineup scale and closure. Not a real F-14 instrument — a
   * training aid, and labelled as one, because reading the actual lens at the
   * resolution of a browser window is genuinely harder than it is from a
   * cockpit.
   */
  _approachBlock(g, a) {
    if (a.rangeToRampFt > 6000 || a.rangeToRampFt < -60) return
    // Only from inside the lens's own cone. Range alone lit this up abeam the
    // ship at the start of the turn, reading 864 FT TO RAMP a mile off to one
    // side with a hundred degrees still to go.
    if (Math.abs(a.lineupDeg) > 25) return

    const w = this._compact ? 108 : 130
    const h = this._compact ? 124 : 150
    // Under THE JET, or bottom left on a small screen, where the strip takes
    // the whole right-hand edge. Placed off the panels themselves, so it cannot
    // end up behind one again when somebody adds a row.
    const edge = panelEdges()
    const x = this._compact ? edge.left : this.w - w - (this.w - edge.right)
    const y = this._compact ? this.h - h - 98 : Math.max(this.h / 2 - h / 2, edge.below + 12)

    g.save()
    // Look round at the ship and the windscreen slides in under here. The box is
    // the trainer's and lies on top of the picture, so the symbols stop at it.
    const hook = a.rangeToRampFt > 0 && a.rangeToRampFt < 900
    g.clearRect(x, y, w, h + (hook ? 24 : 0))
    g.fillStyle = 'rgba(4,10,12,0.55)'
    g.strokeStyle = 'rgba(61,255,154,0.35)'
    g.lineWidth = 1
    g.beginPath()
    g.rect(x, y, w, h)
    g.fill()
    g.stroke()

    const cx = x + w / 2
    const cy = y + 62

    // Datum lights.
    g.strokeStyle = GREEN
    g.lineWidth = 3
    g.beginPath()
    g.moveTo(cx - 44, cy)
    g.lineTo(cx - 16, cy)
    g.moveTo(cx + 16, cy)
    g.lineTo(cx + 44, cy)
    g.stroke()

    // The ball.
    const ballY = cy - clamp(a.ballNorm, -1.2, 1.2) * 44
    const pegged = Math.abs(a.ballNorm) > 0.95
    g.fillStyle = pegged && (performance.now() % 500 < 250) ? 'rgba(255,176,46,0.25)' : AMBER
    g.beginPath()
    g.arc(cx, ballY, 8, 0, Math.PI * 2)
    g.fill()

    // Lineup scale.
    const ly = y + h - 46
    g.strokeStyle = 'rgba(61,255,154,0.5)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(cx - 48, ly)
    g.lineTo(cx + 48, ly)
    g.moveTo(cx, ly - 6)
    g.lineTo(cx, ly + 6)
    g.stroke()

    const lineupPx = clamp(a.lineupFt * 2.6, -48, 48)
    g.fillStyle = Math.abs(a.lineupFt) < 8 ? GREEN : Math.abs(a.lineupFt) < 20 ? AMBER : RED
    g.beginPath()
    g.moveTo(cx + lineupPx, ly - 9)
    g.lineTo(cx + lineupPx - 5, ly - 17)
    g.lineTo(cx + lineupPx + 5, ly - 17)
    g.closePath()
    g.fill()

    // Numbers.
    g.font = '600 10px ui-monospace, monospace'
    g.textAlign = 'center'
    g.fillStyle = DIM
    // Off to the side: a ball at the top of the lens comes up past here, and that
    // is the one you want to be looking at and not through a word.
    g.textAlign = 'left'
    g.fillText('BALL', x + 7, y + 12)
    g.textAlign = 'center'
    g.fillText(
      `${a.rangeToRampFt > 0 ? Math.round(a.rangeToRampFt) : 0} FT TO RAMP`,
      cx,
      y + h - 22,
    )
    g.fillStyle = Math.abs(a.lineupFt) < 8 ? GREEN : AMBER
    g.fillText(
      `LU ${a.lineupFt >= 0 ? 'R' : 'L'}${Math.abs(a.lineupFt).toFixed(0)}`,
      cx,
      y + h - 9,
    )
    g.restore()

    // Hook-to-ramp clearance in the last few hundred feet: the number that
    // decides between a 3 wire and a ramp strike.
    if (hook) {
      const clearance = a.deck.z - AIRCRAFT.HOOK_TO_EYE_FT
      g.textAlign = 'center'
      g.font = '700 13px ui-monospace, monospace'
      g.fillStyle = clearance < 12 ? RED : clearance < 20 ? AMBER : GREEN
      g.fillText(`HOOK ${Math.round(clearance)} FT`, x + w / 2, y + h + 14)
    }
    g.font = '600 13px ui-monospace, monospace'
  }

  dispose() {
    window.removeEventListener('resize', this._onResize)
    this.canvas.remove()
  }
}

/**
 * Where the DOM panels leave off, in CSS pixels. Measured at most twice a
 * second, because asking a browser for a rectangle every frame is not free.
 */
let edges = null
let edgesAt = -Infinity
function panelEdges() {
  const now = performance.now()
  // The panels are laid out differently in the cockpit, so going in or out of it
  // makes the last measurement wrong at once and not in half a second.
  const inside = !!document.body?.classList?.contains('cockpit')
  if (edges && edges.inside === inside && now - edgesAt < 500) return edges
  edgesAt = now
  const strip = document.getElementById('strip')?.getBoundingClientRect()
  const list = document.getElementById('checklist')?.getBoundingClientRect()
  const card = document.getElementById('now')?.getBoundingClientRect()
  edges = {
    inside,
    left: list?.width ? list.left : edges?.left ?? 14,
    right: strip?.width ? strip.right : edges?.right ?? window.innerWidth - 12,
    below: strip?.width ? strip.bottom : edges?.below ?? 0,
    // Nothing remembered for these two: when they are put away, what made room
    // for them goes back where it was.
    list: list?.width ? list.right : 0,
    // In the cockpit the card is down the side, with nothing to make way for it.
    card: card?.width && !inside ? card.bottom : 0,
  }
  return edges
}

/** Re-exported so callers do not have to import constants just to tune the HUD. */
export const HUD_CONSTANTS = { GREEN, AMBER, RED, PATTERN, CARRIER }
