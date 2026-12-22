import * as THREE from 'three'

import { CARRIER } from '../config/constants.js'
import { strokeText } from '../hud/strokeFont.js'
import { clamp, deltaDeg, wrapDeg360 } from '../util/units.js'

/**
 * The two television tubes: the Vertical Display Indicator and the Horizontal
 * Situation Display under it.
 *
 * These are the only textures in the pit that change, so they take turns: one
 * is redrawn each tick, which at twenty ticks a second is ten pictures a second
 * each and one small upload at a time.
 */

const GLOW = '#8dffb0'

class Tube {
  constructor(size, w, h) {
    this.W = w
    this.H = h
    this.canvas = document.createElement('canvas')
    this.canvas.width = size
    this.canvas.height = Math.round((size * h) / w)
    this.g = this.canvas.getContext('2d')
    this.k = size / w
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 4
    this.material = new THREE.MeshStandardMaterial({
      color: 0x020302,
      roughness: 0.14,
      metalness: 0,
      emissive: 0xffffff,
      emissiveMap: this.texture,
      emissiveIntensity: 0.95,
      envMapIntensity: 0.18,
    })
    this.material.fog = false
  }

  begin() {
    const g = this.g
    g.setTransform(this.k, 0, 0, this.k, (this.W * this.k) / 2, (this.H * this.k) / 2)
    g.globalAlpha = 1
    g.textBaseline = 'middle'
    g.textAlign = 'center'
    g.lineCap = 'round'
    return g
  }

  /** Lettering drawn the way the tube draws everything: `mm` tall, y down. */
  text(s, x, y, mm, { color = GLOW, align = 0, weight = 0.13, turn = 0 } = {}) {
    const g = this.g
    const c = Math.cos(turn)
    const q = Math.sin(turn)
    g.strokeStyle = color
    g.lineWidth = Math.max(mm * weight, 1.15 / this.k)
    g.beginPath()
    strokeText(s, 0, 0, mm, (a, b, start) => {
      const px = x + a * c + b * q
      const py = y + a * q - b * c
      if (start) g.moveTo(px, py)
      else g.lineTo(px, py)
    }, align)
    g.stroke()
  }

  /** The faint raster and the bulge of the glass, over whatever was drawn. */
  tube() {
    const g = this.g
    const { W, H } = this
    g.fillStyle = 'rgba(0,0,0,0.16)'
    for (let y = -H / 2; y < H / 2; y += 1.4) g.fillRect(-W / 2, y, W, 0.55)
    const q = g.createRadialGradient(0, 0, H * 0.3, 0, 0, W * 0.78)
    q.addColorStop(0, 'rgba(0,0,0,0)')
    q.addColorStop(1, 'rgba(0,0,0,0.75)')
    g.fillStyle = q
    g.fillRect(-W / 2, -H / 2, W, H)
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
    this.material.dispose()
  }
}

/** Millimetres of screen per degree of pitch, on a tube 142 mm tall. */
const PITCH_MM = 2.1

/**
 * The Vertical Display Indicator, landing format, no needles.
 *
 * A television picture of the world with the symbols laid over it: a lit sky, a
 * dark ground, a black band where they meet, and marks on the ground that run
 * away to the horizon so that it reads as a floor. The figure on a pitch line is
 * TENS of degrees, with its sign. No speed, no altitude and no angle of attack:
 * those are on the dials either side of it.
 */
export class Vdi extends Tube {
  constructor(size, w, h) {
    super(size, w, h)
    this.draw({})
  }

  /** @param {{pitchDeg, rollDeg, headingDeg, gearDown, ranM}} s */
  draw(s) {
    const g = this.begin()
    const { W, H } = this
    const mm = (H / 142) * PITCH_MM
    const pitch = clamp(s.pitchDeg ?? 0, -89, 89)
    const roll = ((s.rollDeg ?? 0) * Math.PI) / 180
    const hdg = wrapDeg360(s.headingDeg ?? 0)
    const line = (w, color, ...xy) => {
      g.strokeStyle = color
      g.lineWidth = w
      g.beginPath()
      for (let i = 0; i < xy.length; i += 4) {
        g.moveTo(xy[i], xy[i + 1])
        g.lineTo(xy[i + 2], xy[i + 3])
      }
      g.stroke()
    }

    // ---- the picture: it turns and slides, the symbols do not ----------------
    g.save()
    g.rotate(-roll)
    const y0 = pitch * mm
    const R = 420
    const sky = g.createLinearGradient(0, y0 - 100, 0, y0)
    sky.addColorStop(0, '#1d7038')
    sky.addColorStop(1, '#2c9a50')
    g.fillStyle = sky
    g.fillRect(-R, -R, 2 * R, R + y0)
    g.fillStyle = '#16241b'
    g.fillRect(-R, y0, 2 * R, R)

    // The ground: a fan of dark dashes with its point on the horizon, and dark
    // patches sliding under you as fast as you are covering the sea.
    g.save()
    g.beginPath()
    g.rect(-R, y0, 2 * R, R)
    g.clip()
    g.strokeStyle = '#030605'
    g.lineWidth = 1.9
    g.beginPath()
    for (const t of [-76, -61, -45, -30, -15, 0, 15, 30, 45, 61, 76]) {
      const a = (t * Math.PI) / 180
      for (const [r0, r1] of [[14, 22], [40, 53], [82, 104]]) {
        g.moveTo(Math.sin(a) * r0, y0 + Math.cos(a) * r0)
        g.lineTo(Math.sin(a) * r1, y0 + Math.cos(a) * r1)
      }
    }
    g.stroke()
    g.fillStyle = '#060b08'
    const run = ((s.ranM ?? 0) / 900) % 1
    for (let i = 0; i < 4; i++)
      for (const [across, off] of [[-46, 0], [46, 0.13], [-15, 0.5], [18, 0.62]]) {
        // Depth from far to near; a flat floor crowds up toward the horizon.
        const d = 4 - ((i + off + run) % 4)
        const near = 26 / (d + 0.25)
        const far = 26 / (d + 0.55)
        const w0 = near * 0.24
        const w1 = far * 0.24
        const x0 = (across * near) / 26
        const x1 = (across * far) / 26
        g.beginPath()
        g.moveTo(x0 - w0, y0 + near)
        g.lineTo(x0 + w0, y0 + near)
        g.lineTo(x1 + w1, y0 + far)
        g.lineTo(x1 - w1, y0 + far)
        g.fill()
      }
    g.restore()
    g.fillStyle = '#020403'
    g.fillRect(-R, y0 - 0.2, 2 * R, 2.8)

    // Pitch lines: every ten degrees, with the fives between them in landing.
    // Below the horizon they are three dashes, and none come up behind the
    // heading scale.
    const step = s.gearDown ? 5 : 10
    for (let d = -90; d <= 90; d += step) {
      const y = y0 - d * mm
      if (!d || Math.abs(y) > H * 0.62 || Math.cos(roll) * y < -H / 2 + 28) continue
      const five = d % 10 !== 0
      const labelled = !five && d % 30 === 0
      if (labelled) {
        // A figure in the gap, so these stand wide.
        line(1.15, GLOW, -49, y, -15.5, y, 15.5, y, 49, y)
        this.text(`${d > 0 ? '+' : '-'}${Math.abs(d) / 10}`, 0, y, 9.6, { weight: 0.11 })
      } else {
        const w = five ? 8 : 16.7
        if (d < 0) line(1.15, GLOW, -w, y, -w * 0.42, y, -w * 0.28, y, w * 0.28, y, w * 0.42, y, w, y)
        else line(five ? 0.85 : 1.15, GLOW, -w, y, w, y)
      }
    }
    g.restore()

    // ---- magnetic heading, along the top ---------------------------------------
    const top = -H / 2 + 8
    const perDeg = 1.38
    g.save()
    g.beginPath()
    g.rect(-W * 0.36, -H / 2, W * 0.72, 26)
    g.clip()
    for (let k = -8; k <= 8; k++) {
      const tick = Math.round(hdg / 5) * 5 + k * 5
      const x = (tick - hdg) * perDeg
      if (Math.abs(x) > 50) continue
      const ten = tick % 10 === 0
      line(1.25, GLOW, x, top, x, top + (ten ? 7 : 3.6))
      if (ten) this.text(String(wrapDeg360(tick) / 10), x, top + 13.2, 5.8, { weight: 0.15 })
    }
    g.restore()
    // The index: a triangle on its point, with the tick behind it.
    g.strokeStyle = GLOW
    g.lineWidth = 1.2
    g.beginPath()
    g.moveTo(-3.6, top - 0.6)
    g.lineTo(3.6, top - 0.6)
    g.lineTo(0, top + 5.2)
    g.closePath()
    g.stroke()

    // ---- the aeroplane, and the level marks at the edges of the tube -----------
    const e = W / 2
    line(2.2, '#a5ffc4', -30, 0, -12, 0, -12, 0, -12, 4.2, 30, 0, 12, 0, 12, 0, 12, 4.2)
    line(1.9, '#a5ffc4', -e, 0, -e + 19, 0, e - 19, 0, e, 0)
    g.fillStyle = '#a5ffc4'
    g.beginPath()
    g.arc(0, 0, 1.7, 0, Math.PI * 2)
    g.fill()
    this.tube()
  }
}

/**
 * The Horizontal Situation Display, NAV with TACAN steering.
 *
 * A compass card that turns under a fixed index, the course set into it as a
 * line in two halves, and between the halves the bar that slides to where the
 * course really lies. The station is the diamond on the card, its tail the other
 * one. Range top left, course top right.
 */
export class Hsd extends Tube {
  constructor(size, w, h) {
    super(size, w, h)
    this.draw({})
  }

  /** @param {{headingDeg, bearingToShipDeg, rangeNm, courseDeg}} s */
  draw(s) {
    const g = this.begin()
    const { W, H } = this
    const hdg = wrapDeg360(s.headingDeg ?? 0)
    const D = Math.PI / 180
    const R = 52
    const cy = 3
    g.fillStyle = '#020403'
    g.fillRect(-W / 2, -H / 2, W, H)
    g.strokeStyle = GLOW
    const stroke = (w, fn) => {
      g.strokeStyle = GLOW
      g.lineWidth = w
      g.beginPath()
      fn()
      g.stroke()
    }

    g.save()
    g.translate(0, cy)
    // The card: a stroke every five degrees right through the band, except where
    // there is a figure, which sits in the middle of a broken one.
    g.save()
    g.rotate(-hdg * D)
    stroke(0.85, () => {
      for (let d = 0; d < 360; d += 5) {
        const sn = Math.sin(d * D)
        const cs = -Math.cos(d * D)
        const put = (r0, r1) => {
          g.moveTo(sn * r0, cs * r0)
          g.lineTo(sn * r1, cs * r1)
        }
        if (d % 30) put(R - 6.8, R)
        else {
          put(R - 6.8, R - 5.7)
          put(R - 1.1, R)
        }
      }
    })
    for (let d = 0; d < 360; d += 30) {
      const t = d * D
      this.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10), Math.sin(t) * (R - 3.4), -Math.cos(t) * (R - 3.4), 4.6, { turn: t, weight: 0.16 })
    }

    // The course: the ship's final bearing, straight up the angled deck.
    const crsDeg = s.courseDeg ?? CARRIER.BASE_COURSE_DEG - CARRIER.ANGLE_DEG
    const seen = Number.isFinite(s.bearingToShipDeg)
    const off = seen ? deltaDeg(s.bearingToShipDeg, crsDeg) : 0
    const from = Math.abs(off) > 90
    g.save()
    g.rotate(crsDeg * D)
    stroke(0.95, () => {
      g.moveTo(0, -(R - 7.4))
      g.lineTo(0, -23)
      g.moveTo(0, 23)
      g.lineTo(0, R - 7.4)
      g.moveTo(-1.8, -(R - 11.4))
      g.lineTo(0, -(R - 7.4))
      g.lineTo(1.8, -(R - 11.4))
      // Two marks a side, three degrees off course to each.
      for (const x of [-26.4, -13.2, 13.2, 26.4]) {
        g.moveTo(x - 2, 0)
        g.lineTo(x + 2, 0)
        g.moveTo(x, -5.2)
        g.lineTo(x, -1.6)
        g.moveTo(x, 1.6)
        g.lineTo(x, 5.2)
      }
    })
    // The bar goes to where the course is from you, and its arrow points toward
    // the station: with the course going to it, against it once you are past.
    if (seen) {
      const past = from ? deltaDeg(180, off) : off
      const dx = clamp(from ? -past : past, -6, 6) * 4.4
      const up = from ? 1 : -1
      stroke(1.35, () => {
        g.moveTo(dx, -20)
        g.lineTo(dx, 20)
        g.moveTo(dx - 2.6, up * 14.6)
        g.lineTo(dx, up * 20)
        g.lineTo(dx + 2.6, up * 14.6)
      })
    }
    g.restore()

    // The station, and its tail.
    if (seen) {
      g.save()
      g.rotate(s.bearingToShipDeg * D)
      stroke(1.05, () => {
        for (const k of [-1, 1]) {
          const y = k * (R - 3.4)
          g.moveTo(0, y - 5.2)
          g.lineTo(5.2, y)
          g.lineTo(0, y + 5.2)
          g.lineTo(-5.2, y)
          g.closePath()
          g.moveTo(0, y + k * 5.2)
          g.lineTo(0, y + k * (k < 0 ? 9.4 : 7.6))
        }
      })
      g.restore()
    }
    g.restore()

    // Fixed: the heading index over the card and your own aeroplane.
    stroke(1, () => {
      g.moveTo(-3.6, -R - 6.4)
      g.lineTo(0, -R - 0.6)
      g.lineTo(3.6, -R - 6.4)
      g.moveTo(0, -7)
      g.lineTo(0, 7)
      g.moveTo(-6, -1)
      g.lineTo(6, -1)
      g.moveTo(-1.4, 6.6)
      g.lineTo(1.4, 6.6)
    })
    g.restore()

    const L = -W / 2 + 14
    const Rr = W / 2 - 14
    const y = -H / 2 + 13
    this.text('RNG', L, y, 3.9, { align: -1, weight: 0.16 })
    this.text(seen && Number.isFinite(s.rangeNm) ? s.rangeNm.toFixed(1) : '.', L, y + 5.6, 3.9, { align: -1, weight: 0.16 })
    this.text('CRS', Rr, y, 3.9, { align: 1, weight: 0.16 })
    this.text(String(Math.round(wrapDeg360(crsDeg)) % 360).padStart(3, '0'), Rr, y + 5.6, 3.9, { align: 1, weight: 0.16 })
    // The navigation mode: inertial, and nothing wrong with it.
    this.text('IN', 0, H / 2 - 9, 3.9, { weight: 0.16 })
    this.tube()
  }
}
