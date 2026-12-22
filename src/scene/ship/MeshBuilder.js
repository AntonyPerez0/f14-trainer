import * as THREE from 'three'

import { FT_TO_M } from '../../util/units.js'

/**
 * Welds a ship together out of plates.
 *
 * A warship is ten thousand small things painted the same grey. Made as
 * separate meshes that is ten thousand draw calls; made here it is one vertex
 * buffer per finish, however many railings go into it.
 *
 * Everything is authored in FEET, in the ship's local axes — +X starboard,
 * +Y up, +Z AFT — and converted to metres once, at the end. The fourth colour
 * channel is not opacity: it is how badly this surface weathers, and the paint
 * shader in shipMaterials.js reads it.
 */

const _c = new THREE.Color()

/** '#rrggbb' or 0xrrggbb, plus weathering, as the linear numbers a vertex wants. */
export function paint(hex, wear = 0.35, gain = 1) {
  _c.set(hex)
  return [_c.r * gain, _c.g * gain, _c.b * gain, wear]
}

/** The same paint, darker: what a surface looks like where the sky cannot see it. */
export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k, c[3]]

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export class MeshBuilder {
  constructor() {
    this.pos = []
    this.nor = []
    this.col = []
    this.uv = null
    this.color = [0.2, 0.2, 0.2, 0.3]
    this._stack = []
    this._m = null
  }

  get triangles() {
    return this.pos.length / 9
  }

  /** Build something in its own axes, then stand it somewhere on the ship. */
  at(x, y, z, yawDeg, fn, scale = 1) {
    const prev = this._m
    const a = (yawDeg * Math.PI) / 180
    const c = Math.cos(a) * scale
    const s = Math.sin(a) * scale
    const m = { c, s, k: scale, x, y, z }
    if (prev) {
      const o = this._xf(prev, [x, y, z])
      const c2 = prev.c * c - prev.s * s
      const s2 = prev.s * c + prev.c * s
      this._m = { c: c2, s: s2, k: prev.k * scale, x: o[0], y: o[1], z: o[2] }
    } else this._m = m
    fn(this)
    this._m = prev
    return this
  }

  _xf(m, p) {
    return [m.x + p[0] * m.c + p[2] * m.s, m.y + p[1] * m.k, m.z - p[0] * m.s + p[2] * m.c]
  }

  _v(p, n, c) {
    const m = this._m
    if (m) {
      p = this._xf(m, p)
      const k = 1 / m.k
      n = [(n[0] * m.c + n[2] * m.s) * k, n[1], (-n[0] * m.s + n[2] * m.c) * k]
    }
    this.pos.push(p[0], p[1], p[2])
    this.nor.push(n[0], n[1], n[2])
    this.col.push(c[0], c[1], c[2], c[3])
  }

  tri(a, b, c, col = this.color, na, nb, nc) {
    const n = na ? null : unit(cross(sub(b, a), sub(c, a)))
    this._v(a, na ?? n, col)
    this._v(b, nb ?? n, col)
    this._v(c, nc ?? n, col)
    return this
  }

  /** Corners anticlockwise as seen from outside. */
  quad(a, b, c, d, col = this.color, uv = null) {
    const n = unit(cross(sub(c, a), sub(d, b)))
    for (const p of [a, b, c, a, c, d]) this._v(p, n, col)
    if (uv) {
      this.uv ??= []
      const [u0, v0, u1, v1] = uv
      this.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1)
    }
    return this
  }

  /** A plate with its own paint at every corner. For rooms that carry their lighting in the paint. */
  shaded(pts, cols) {
    const n = unit(cross(sub(pts[2], pts[0]), sub(pts[3], pts[1])))
    for (const i of [0, 1, 2, 0, 2, 3]) this._v(pts[i], n, cols[i])
    return this
  }

  /** The same plate seen from both sides. */
  sheet(a, b, c, d, col = this.color) {
    return this.quad(a, b, c, d, col).quad(d, c, b, a, col)
  }

  /** A quad that is turned to face away from `from`, whichever way it was wound. */
  face(pts, from, col = this.color) {
    const n = pts.length === 3 ? cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])) : cross(sub(pts[2], pts[0]), sub(pts[3], pts[1]))
    const out = sub(pts[0], from)
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0
    const p = flip ? [...pts].reverse() : pts
    if (p.length === 3) return this.tri(p[0], p[1], p[2], col)
    return this.quad(p[0], p[1], p[2], p[3], col)
  }

  /** Axis-aligned block from two corners. `top`/`bottom` take their own paint, or false for none. */
  block(x0, x1, y0, y1, z0, z1, col = this.color, { top = col, bottom = shade(col, 0.45) } = {}) {
    if (x0 > x1) [x0, x1] = [x1, x0]
    if (z0 > z1) [z0, z1] = [z1, z0]
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col)
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col)
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col)
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col)
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top)
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], bottom)
    return this
  }

  /** Block given by its centre. */
  box(cx, cy, cz, w, h, l, col = this.color, opts) {
    return this.block(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2, cz - l / 2, cz + l / 2, col, opts)
  }

  /**
   * A deckhouse: one plan outline at the bottom, another (same number of
   * corners) at the top. Outlines are [x, z] and may be wound either way.
   */
  house(plan0, y0, plan1, y1, col = this.color, { top = col, bottom = shade(col, 0.45) } = {}) {
    let area = 0
    for (let i = 0; i < plan0.length; i++) {
      const [ax, az] = plan0[i]
      const [bx, bz] = plan0[(i + 1) % plan0.length]
      area += ax * bz - bx * az
    }
    // Clockwise from above in x-z is anticlockwise in the usual sense, because +Z points at the viewer.
    const a = area < 0 ? plan0 : [...plan0].reverse()
    const b = area < 0 ? plan1 : [...plan1].reverse()
    const n = a.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      this.quad([a[i][0], y0, a[i][1]], [a[j][0], y0, a[j][1]], [b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]], col)
    }
    const fan = (p, y, up, c) => {
      const tris = THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), [])
      for (const [i, j, k] of tris) {
        const A = [p[i][0], y, p[i][1]]
        const B = [p[j][0], y, p[j][1]]
        const C = [p[k][0], y, p[k][1]]
        const ny = cross(sub(B, A), sub(C, A))[1]
        if (ny > 0 === up) this.tri(A, B, C, c)
        else this.tri(A, C, B, c)
      }
    }
    if (top) fan(b, y1, true, top)
    if (bottom) fan(a, y0, false, bottom)
    return this
  }

  /** Round bar, cone or can between two points. */
  tube(p0, p1, r0, r1 = r0, seg = 8, col = this.color, caps = true) {
    const d = unit(sub(p1, p0))
    const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u = unit(cross(ref, d))
    const v = cross(d, u)
    const ring = []
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      ring.push([u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s])
    }
    const on = (p, n, r) => [p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r]
    for (let i = 0; i < seg; i++) {
      const n0 = ring[i]
      const n1 = ring[i + 1]
      const a = on(p0, n0, r0)
      const b = on(p0, n1, r0)
      const c = on(p1, n1, r1)
      const e = on(p1, n0, r1)
      this.tri(a, b, c, col, n0, n1, n1)
      if (r1 > 0) this.tri(a, c, e, col, n0, n1, n0)
      if (caps) {
        if (r1 > 0.02) this.tri(p1, e, c, col)
        if (r0 > 0.02) this.tri(p0, b, a, col)
      }
    }
    return this
  }

  /** A thin bar. Three sides is all anything this size is ever seen to have. */
  bar(p0, p1, r = 0.09, col = this.color) {
    return this.tube(p0, p1, r, r, 3, col, false)
  }

  ball(c, r, seg = 10, col = this.color, squash = 1) {
    const rows = Math.max(4, seg >> 1)
    const at = (i, j) => {
      const th = (i / rows) * Math.PI
      const ph = (j / seg) * Math.PI * 2
      return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]
    }
    const P = (n) => [c[0] + n[0] * r, c[1] + n[1] * r * squash, c[2] + n[2] * r]
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < seg; j++) {
        const a = at(i, j)
        const b = at(i, j + 1)
        const d = at(i + 1, j)
        const e = at(i + 1, j + 1)
        if (i > 0) this.tri(P(a), P(b), P(d), col, a, b, d)
        if (i < rows - 1) this.tri(P(b), P(e), P(d), col, b, e, d)
      }
    return this
  }

  /** Guard rail along a line of points: posts, and `bars` courses of wire. */
  rail(points, { h = 3.4, bars = 3, gap = 5, r = 0.07, col = this.color } = {}) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]
      const b = points[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      const n = Math.max(1, Math.round(len / gap))
      for (let k = 0; k <= n; k++) {
        if (k === n && i < points.length - 2) continue
        const t = k / n
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
        this.bar(p, [p[0], p[1] + h, p[2]], r * 1.2, col)
      }
      for (let k = 1; k <= bars; k++) {
        const y = (h * k) / bars
        this.bar([a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]], r, col)
      }
    }
    return this
  }

  /** Vertical ladder. */
  ladder(x, y0, y1, z, nx, nz, col = this.color) {
    const w = 0.75
    const tx = -nz * w
    const tz = nx * w
    const ox = x + nx * 0.5
    const oz = z + nz * 0.5
    this.bar([ox + tx, y0, oz + tz], [ox + tx, y1, oz + tz], 0.08, col)
    this.bar([ox - tx, y0, oz - tz], [ox - tx, y1, oz - tz], 0.08, col)
    for (let y = y0 + 1; y < y1; y += 1.4) this.bar([ox + tx, y, oz + tz], [ox - tx, y, oz - tz], 0.05, col)
    return this
  }

  /** Four-legged braced mast. */
  lattice(cx, cz, y0, y1, w0, w1, bays, r = 0.3, col = this.color) {
    const corner = (k, t) => {
      const w = w0 + (w1 - w0) * t
      const sx = k === 0 || k === 3 ? -1 : 1
      const sz = k < 2 ? -1 : 1
      return [cx + sx * w, y0 + (y1 - y0) * t, cz + sz * w]
    }
    for (let k = 0; k < 4; k++) this.tube(corner(k, 0), corner(k, 1), r, r * 0.8, 5, col, false)
    for (let b = 0; b < bays; b++) {
      const t0 = b / bays
      const t1 = (b + 1) / bays
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4
        this.bar(corner(k, t0), corner(j, t1), r * 0.5, col)
        this.bar(corner(j, t0), corner(k, t1), r * 0.5, col)
        this.bar(corner(k, t1), corner(j, t1), r * 0.55, col)
      }
    }
    return this
  }

  /**
   * Skin over a grid of points, rows[i][j]. Smooth along i; smooth across j too
   * except at the rows in `crease`, which stay a knuckle in the plating.
   */
  skin(rows, { flip = false, skip = null, col = null, crease = [] } = {}) {
    const ni = rows.length - 1
    const nj = rows[0].length - 1
    const fn = []
    for (let i = 0; i < ni; i++) {
      fn.push([])
      for (let j = 0; j < nj; j++) {
        const n = cross(sub(rows[i + 1][j + 1], rows[i][j]), sub(rows[i][j + 1], rows[i + 1][j]))
        const u = unit(n)
        fn[i].push(flip ? [-u[0], -u[1], -u[2]] : u)
      }
    }
    const sharp = new Set(crease)
    const vn = (i, j, j0) => {
      const s = [0, 0, 0]
      for (let a = i - 1; a <= i; a++) {
        if (a < 0 || a >= ni) continue
        for (let b = j - 1; b <= j; b++) {
          if (b < 0 || b >= nj) continue
          if (b !== j0 && sharp.has(j)) continue
          s[0] += fn[a][b][0]
          s[1] += fn[a][b][1]
          s[2] += fn[a][b][2]
        }
      }
      return unit(s)
    }
    for (let i = 0; i < ni; i++)
      for (let j = 0; j < nj; j++) {
        if (skip?.(i, j)) continue
        const c = col ? col(i, j) : this.color
        const p = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]]
        const n = [vn(i, j, j), vn(i + 1, j, j), vn(i + 1, j + 1, j), vn(i, j + 1, j)]
        const o = flip ? [0, 3, 2, 1] : [0, 1, 2, 3]
        // Winding follows the diagonal cross product used for the normal above.
        this.tri(p[o[0]], p[o[1]], p[o[2]], c, n[o[0]], n[o[1]], n[o[2]])
        this.tri(p[o[0]], p[o[2]], p[o[3]], c, n[o[0]], n[o[2]], n[o[3]])
      }
    return this
  }

  /** One buffer, in metres. */
  geometry() {
    const g = new THREE.BufferGeometry()
    const p = new Float32Array(this.pos.length)
    for (let i = 0; i < p.length; i++) p[i] = this.pos[i] * FT_TO_M
    const n = new Int8Array(this.nor.length)
    for (let i = 0; i < n.length; i++) n[i] = Math.round(Math.max(-1, Math.min(1, this.nor[i])) * 127)
    // Sixteen bits, because linear grey this dark has only a few eight-bit steps in it.
    const c = new Uint16Array(this.col.length)
    for (let i = 0; i < c.length; i++) c[i] = Math.round(Math.max(0, Math.min(1, this.col[i])) * 65535)
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true))
    g.setAttribute('color', new THREE.BufferAttribute(c, 4, true))
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2))
    g.computeBoundingSphere()
    this.pos = this.nor = this.col = this.uv = null
    return g
  }

  mesh(material, name) {
    const m = new THREE.Mesh(this.geometry(), material)
    m.name = name
    return m
  }
}
