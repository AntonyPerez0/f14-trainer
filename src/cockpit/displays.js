import * as THREE from 'three'

import { AIRCRAFT, CARRIER } from '../config/constants.js'
import { clamp, deltaDeg, wrapDeg360 } from '../util/units.js'
import { FONT } from './PanelAtlas.js'

/**
 * The two television tubes: the Vertical Display Indicator and the Horizontal
 * Situation Display under it.
 *
 * These are the only textures in the pit that change, so they take turns: one
 * is redrawn each tick, which at twenty ticks a second is ten pictures a second
 * each and one small upload at a time.
 */

const GLOW = '#8dffb0'
const FAINT = 'rgba(110,235,150,0.45)'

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

  text(s, x, y, mm, color = GLOW, align = 'center') {
    const g = this.g
    g.font = `600 ${mm * 1.4}px ${FONT}`
    g.textAlign = align
    g.fillStyle = color
    g.fillText(s, x, y)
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

/** Millimetres of screen per degree of pitch. */
const PITCH_MM = 1.9

export class Vdi extends Tube {
  constructor(size, w, h) {
    super(size, w, h)
    this.draw({})
  }

  /** @param {{pitchDeg, rollDeg, headingDeg, aoaUnits, gearDown, glideErr, lineupErr}} s */
  draw(s) {
    const g = this.begin()
    const { W, H } = this
    const pitch = clamp(s.pitchDeg ?? 0, -80, 80)
    const roll = ((s.rollDeg ?? 0) * Math.PI) / 180
    const hdg = wrapDeg360(s.headingDeg ?? 0)

    g.save()
    g.rotate(-roll)
    g.translate(0, pitch * PITCH_MM)
    // Sky, and a ground that is darker the further down you look.
    const R = 420
    const sky = g.createLinearGradient(0, -110, 0, 0)
    sky.addColorStop(0, '#0d2f1a')
    sky.addColorStop(1, '#2f7a48')
    g.fillStyle = sky
    g.fillRect(-R, -R, 2 * R, R)
    const land = g.createLinearGradient(0, 0, 0, 100)
    land.addColorStop(0, '#0e2a18')
    land.addColorStop(1, '#04100a')
    g.fillStyle = land
    g.fillRect(-R, 0, 2 * R, R)
    // Ground texture: lines running to the horizon, sliding with the heading.
    g.strokeStyle = 'rgba(80,190,115,0.34)'
    g.lineWidth = 0.7
    g.beginPath()
    const off = ((hdg % 10) / 10) * 17
    for (let i = -11; i <= 11; i++) {
      const x = i * 17 - off
      g.moveTo(x * 0.55, 0)
      g.lineTo(x * 3.6, 130)
    }
    for (const y of [3, 8, 17, 32, 56, 92]) {
      g.moveTo(-R, y)
      g.lineTo(R, y)
    }
    g.stroke()
    g.strokeStyle = GLOW
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(-R, 0)
    g.lineTo(R, 0)
    g.stroke()
    // Pitch lines.
    g.lineWidth = 0.9
    for (let d = -60; d <= 60; d += 10) {
      if (!d) continue
      const y = -d * PITCH_MM
      g.setLineDash(d < 0 ? [3, 2.4] : [])
      g.beginPath()
      g.moveTo(-24, y)
      g.lineTo(-9, y)
      g.moveTo(9, y)
      g.lineTo(24, y)
      g.stroke()
      this.text(String(Math.abs(d)), -29, y, 3.6)
      this.text(String(Math.abs(d)), 29, y, 3.6)
    }
    g.setLineDash([])
    g.restore()

    // Heading scale along the top.
    g.fillStyle = 'rgba(2,12,6,0.72)'
    g.fillRect(-W / 2, -H / 2, W, 17)
    g.strokeStyle = GLOW
    g.lineWidth = 0.8
    g.beginPath()
    for (let d = -30; d <= 30; d += 5) {
      const tick = Math.round((hdg + d) / 5) * 5
      const x = (tick - hdg) * 2.3
      if (Math.abs(x) > 62) continue
      g.moveTo(x, -H / 2 + 17)
      g.lineTo(x, -H / 2 + (tick % 10 ? 14.4 : 12.4))
      if (tick % 10 === 0) this.text(String(wrapDeg360(tick) / 10).padStart(2, '0'), x, -H / 2 + 8.4, 4.4)
    }
    g.stroke()
    g.fillStyle = GLOW
    g.beginPath()
    g.moveTo(0, -H / 2 + 17.5)
    g.lineTo(-2.6, -H / 2 + 22)
    g.lineTo(2.6, -H / 2 + 22)
    g.fill()

    // Bank scale at the bottom.
    g.strokeStyle = FAINT
    g.lineWidth = 0.8
    g.beginPath()
    for (const a of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) {
      const t = (a * Math.PI) / 180
      const r1 = a % 30 ? 61 : 58
      g.moveTo(Math.sin(t) * 63.5, Math.cos(t) * 63.5)
      g.lineTo(Math.sin(t) * r1, Math.cos(t) * r1)
    }
    g.stroke()
    g.save()
    g.rotate(-roll)
    g.fillStyle = GLOW
    g.beginPath()
    g.moveTo(0, 57)
    g.lineTo(-2.6, 52)
    g.lineTo(2.6, 52)
    g.fill()
    g.restore()

    // The aeroplane, which does not move.
    g.strokeStyle = '#e4ffec'
    g.lineWidth = 1.7
    g.beginPath()
    g.moveTo(-19, 0)
    g.lineTo(-7, 0)
    g.lineTo(-3.5, 4)
    g.lineTo(0, 0)
    g.lineTo(3.5, 4)
    g.lineTo(7, 0)
    g.lineTo(19, 0)
    g.stroke()

    if (s.gearDown) {
      // Landing mode: the AoA worm down the left side, on speed in the middle.
      const err = clamp((s.aoaUnits ?? 15) - AIRCRAFT.ONSPEED_AOA_UNITS, -4, 4)
      g.strokeStyle = GLOW
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(-62, -28)
      g.lineTo(-62, 28)
      for (const y of [-28, -14, 0, 14, 28]) {
        g.moveTo(-64.5, y)
        g.lineTo(-59.5, y)
      }
      g.stroke()
      g.fillStyle = '#e4ffec'
      g.beginPath()
      const y = err * 7
      g.moveTo(-59, y)
      g.lineTo(-54.5, y - 2.6)
      g.lineTo(-54.5, y + 2.6)
      g.fill()
      this.text('S', -62, 33, 3.4, FAINT)
      this.text('F', -62, -33, 3.4, FAINT)
      // Glideslope and centreline, when there is a ship ahead to give them.
      if (Number.isFinite(s.glideErr)) {
        const gy = clamp(s.glideErr / 1.4, -1, 1) * 30
        const lx = clamp(-s.lineupErr / 4, -1, 1) * 30
        g.strokeStyle = '#d6ffe2'
        g.lineWidth = 1.1
        g.beginPath()
        g.moveTo(-26, gy)
        g.lineTo(26, gy)
        g.moveTo(lx, -26)
        g.lineTo(lx, 26)
        g.stroke()
        this.text('ACL', 57, 47, 3.8)
      }
      this.text('LDG', 57, 41, 3.8)
    }
    this.tube()
  }
}

export class Hsd extends Tube {
  constructor(size, w, h) {
    super(size, w, h)
    this.draw({})
  }

  /** @param {{headingDeg, bearingToShipDeg, rangeNm, courseDeg, groundspeedKts}} s */
  draw(s) {
    const g = this.begin()
    const { W, H } = this
    const hdg = wrapDeg360(s.headingDeg ?? 0)
    const R = 50
    g.fillStyle = '#04110a'
    g.fillRect(-W / 2, -H / 2, W, H)

    g.save()
    g.translate(0, 4)
    g.save()
    g.rotate((-hdg * Math.PI) / 180)
    g.strokeStyle = GLOW
    g.lineWidth = 0.9
    g.beginPath()
    for (let d = 0; d < 360; d += 5) {
      const t = (d * Math.PI) / 180
      const r0 = d % 10 ? R - 3 : R - 5.5
      g.moveTo(Math.sin(t) * r0, -Math.cos(t) * r0)
      g.lineTo(Math.sin(t) * R, -Math.cos(t) * R)
    }
    g.stroke()
    for (let d = 0; d < 360; d += 30) {
      const t = (d * Math.PI) / 180
      g.save()
      g.translate(Math.sin(t) * (R - 11), -Math.cos(t) * (R - 11))
      g.rotate(t)
      this.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10), 0, 0, 5)
      g.restore()
    }
    // Course line: the final bearing, straight up the angled deck.
    const crs = ((s.courseDeg ?? CARRIER.BASE_COURSE_DEG - CARRIER.ANGLE_DEG) * Math.PI) / 180
    g.save()
    g.rotate(crs)
    g.strokeStyle = '#d6ffe2'
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(0, -(R - 17))
    g.lineTo(0, -17)
    g.moveTo(0, 17)
    g.lineTo(0, R - 17)
    // The deviation bar moves off the course line by the bearing error.
    const dev = Number.isFinite(s.bearingToShipDeg) ? clamp(deltaDeg(s.bearingToShipDeg, (crs * 180) / Math.PI), -10, 10) : 0
    const back = Math.abs(deltaDeg(s.bearingToShipDeg ?? 0, (crs * 180) / Math.PI)) > 90
    const dx = back ? 0 : dev * 1.7
    g.moveTo(dx, -14.5)
    g.lineTo(dx, 14.5)
    g.stroke()
    g.fillStyle = '#d6ffe2'
    g.beginPath()
    g.moveTo(0, -(R - 14))
    g.lineTo(-3, -(R - 20))
    g.lineTo(3, -(R - 20))
    g.fill()
    for (const x of [-17, -8.5, 8.5, 17]) {
      g.beginPath()
      g.arc(x, 0, 0.9, 0, Math.PI * 2)
      g.fill()
    }
    g.restore()
    // The ship.
    if (Number.isFinite(s.bearingToShipDeg)) {
      g.rotate((s.bearingToShipDeg * Math.PI) / 180)
      g.fillStyle = GLOW
      g.strokeStyle = GLOW
      g.lineWidth = 1.2
      g.beginPath()
      g.moveTo(0, -(R + 6.5))
      g.lineTo(-3.4, -(R + 0.8))
      g.lineTo(3.4, -(R + 0.8))
      g.closePath()
      g.fill()
      g.beginPath()
      g.moveTo(0, R + 1)
      g.lineTo(0, R + 6)
      g.stroke()
    }
    g.restore()
    // Own aeroplane.
    g.strokeStyle = '#e4ffec'
    g.lineWidth = 1.4
    g.beginPath()
    g.moveTo(0, -5)
    g.lineTo(0, 5.5)
    g.moveTo(-6, 1)
    g.lineTo(6, 1)
    g.moveTo(-2.6, 5)
    g.lineTo(2.6, 5)
    g.stroke()
    g.restore()

    this.text(String(Math.round(hdg) % 360).padStart(3, '0'), 0, -H / 2 + 7, 6)
    const L = -W / 2 + 6
    const Rr = W / 2 - 6
    this.text('TACAN', L, -H / 2 + 7, 3.8, FAINT, 'left')
    this.text(Number.isFinite(s.rangeNm) ? s.rangeNm.toFixed(1) : '--.-', L, -H / 2 + 14, 5.6, GLOW, 'left')
    this.text('CRS', Rr, -H / 2 + 7, 3.8, FAINT, 'right')
    this.text(String(Math.round(wrapDeg360(s.courseDeg ?? 231)) % 360).padStart(3, '0'), Rr, -H / 2 + 14, 5.6, GLOW, 'right')
    this.text('GS', L, H / 2 - 13, 3.8, FAINT, 'left')
    this.text(String(Math.round(s.groundspeedKts ?? 0)), L, H / 2 - 6.4, 5.6, GLOW, 'left')
    this.text('NAV', Rr, H / 2 - 6.4, 5, FAINT, 'right')
    this.tube()
  }
}
