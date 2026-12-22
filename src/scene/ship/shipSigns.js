import * as THREE from 'three'

/**
 * Everything that is lettering: hull numbers, the name on the stern, draft
 * marks, the warnings stencilled on the island. One small sheet, one draw call.
 */

const W = 1024
const H = 512

/** Where each piece of lettering is on the sheet, in pixels: x, y, w, h. */
const CELLS = {
  73: [0, 0, 300, 220],
  name: [0, 232, 640, 56],
  port: [0, 292, 420, 40],
  draft: [960, 0, 56, 500],
  warn: [0, 344, 640, 44],
  e: [310, 0, 100, 110],
  ddg: [420, 0, 270, 110],
  cg: [420, 116, 270, 110],
  safety: [0, 396, 500, 40],
  ribbon: [700, 0, 200, 70],
}

function sheet() {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const put = (cell, str, px, { fill = '#e9eae6', edge = '#15181a', shadow = 0, weight = 900, font = '"Arial Black", Arial, sans-serif', fit = 0.96 } = {}) => {
    const [x, y, w, h] = CELLS[cell]
    g.font = `${weight} ${px}px ${font}`
    const k = Math.min(1, (w * fit) / g.measureText(str).width)
    g.save()
    g.translate(x + w / 2, y + h / 2)
    g.scale(k, 1)
    if (shadow) {
      g.fillStyle = edge
      g.fillText(str, shadow, shadow)
      g.fillText(str, shadow * 0.5, shadow * 0.5)
    }
    g.fillStyle = fill
    g.fillText(str, 0, 0)
    g.restore()
  }
  put('73', '73', 220, { shadow: 9 })
  put('name', 'GEORGE WASHINGTON', 48, { weight: 700, font: 'Arial, sans-serif' })
  put('port', 'NORFOLK, VIRGINIA', 30, { weight: 700, font: 'Arial, sans-serif' })
  put('warn', 'BEWARE OF JET BLAST, PROPELLERS AND ROTORS', 34, { fill: '#e8b51d' })
  put('safety', 'NO SMOKING  -  KEEP CLEAR', 28, { fill: '#c22d22' })
  put('e', 'E', 104, { shadow: 4 })
  put('ddg', '81', 108, { shadow: 5 })
  put('cg', '61', 108, { shadow: 5 })
  // Draft marks: a foot-high numeral every two feet, both bows and the stern.
  const [x, y, w, h] = CELLS.draft
  g.font = '700 26px Arial, sans-serif'
  g.fillStyle = '#e9eae6'
  for (let i = 0; i < 12; i++) g.fillText(String(56 - i * 2), x + w / 2, y + ((i + 0.5) * h) / 12)
  // Campaign ribbons on the bridge wing.
  const [rx, ry, rw, rh] = CELLS.ribbon
  const cols = ['#7a1d1d', '#1d3f7a', '#d0b23a', '#2c6b3f', '#c8c8c4', '#5c3a7a']
  for (let r = 0; r < 3; r++)
    for (let k = 0; k < 3; k++) {
      const X = rx + (k * rw) / 3
      const Y = ry + (r * rh) / 3
      g.fillStyle = cols[(r * 3 + k) % 6]
      g.fillRect(X + 1, Y + 1, rw / 3 - 2, rh / 3 - 2)
      g.fillStyle = cols[(r * 3 + k + 2) % 6]
      g.fillRect(X + rw / 9, Y + 1, rw / 9, rh / 3 - 2)
    }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function signMaterial() {
  return new THREE.MeshStandardMaterial({
    map: sheet(),
    transparent: true,
    roughness: 0.75,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    depthWrite: false,
  })
}

/** Lay one sign on four corners: bottom left, bottom right, top right, top left. */
export function sign(b, name, a, c, d, e) {
  const [x, y, w, h] = CELLS[name]
  b.quad(a, c, d, e, [1, 1, 1, 0], [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H])
}

/** Diamond mesh for the safety nets. */
export function netMaterial() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.strokeStyle = '#fff'
  g.lineWidth = 5
  for (const k of [-64, 0, 64]) {
    g.beginPath()
    g.moveTo(k, 0)
    g.lineTo(k + 64, 64)
    g.moveTo(k + 64, 0)
    g.lineTo(k, 64)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(5, 4)
  t.anisotropy = 4
  return new THREE.MeshStandardMaterial({
    color: 0x3b3f41, alphaMap: t, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false,
  })
}
