import * as THREE from 'three'

/**
 * A small kit for building machined-looking things and pouring them all into
 * one vertex buffer.
 *
 * A cockpit is several hundred small parts and drawing each one separately is
 * several hundred draw calls. So every part is written straight into a shared
 * buffer, and what would have been its material - tint, roughness, metalness,
 * what the surface is made of, where its edges have worn - travels with its
 * vertices instead.
 */

/** What a surface is made of. The shader has a matching list. */
export const KIND = { PAINT: 0, CRACKLE: 1, PLASTIC: 2, FABRIC: 3, METAL: 4, FACE: 5, LEATHER: 6 }

const V = () => new THREE.Vector3()
const CREASE = Math.cos((38 * Math.PI) / 180)

export class PitGeometry {
  /** @param {(p: number[], n: number[]) => number[]} occlusion bent normal and openness at a point */
  constructor(occlusion, white = [0, 0]) {
    this.occlusion = occlusion
    this.white = white
    this.pos = []
    this.nrm = []
    this.uv = []
    this.col = []
    this.pbr = []
    this.occ = []
    this.anim = []
    this.pivot = []
    this.idx = []
    this.m = new THREE.Matrix4()
    this._stack = []
    this.style = { c: [1, 1, 1], rough: 0.6, metal: 0, kind: 0, wear: 0 }
    this._anim = null
    this._p = V()
    this._n = V()
  }

  /* ---- transforms --------------------------------------------------- */

  /** Run `fn` with everything it builds placed by `matrix`. */
  at(matrix, fn) {
    this._stack.push(this.m)
    this.m = this.m.clone().multiply(matrix)
    fn()
    this.m = this._stack.pop()
    return this
  }

  move(x, y, z, fn) {
    return this.at(new THREE.Matrix4().makeTranslation(x, y, z), fn)
  }

  turn(axis, deg, fn) {
    const a = (deg * Math.PI) / 180
    const m = new THREE.Matrix4()
    if (axis === 'x') m.makeRotationX(a)
    else if (axis === 'y') m.makeRotationY(a)
    else m.makeRotationZ(a)
    return this.at(m, fn)
  }

  with(style, fn) {
    const was = this.style
    this.style = { ...was, ...style }
    fn()
    this.style = was
    return this
  }

  /**
   * Mark everything `fn` builds as moving with a live value.
   * @param {number} type see LIVE in pitMaterial.js
   * @param {number} id  index into the live values
   * @param {number} k   how far one unit of it goes
   * @param {number[]} pivot a point or a direction, in the current frame
   */
  live(type, id, k, pivot, isDir, fn) {
    const p = this._p.set(...pivot)
    if (isDir) p.transformDirection(this.m).multiplyScalar(isDir === true ? 1 : isDir)
    else p.applyMatrix4(this.m)
    this._anim = [type, id, k, p.x, p.y, p.z]
    fn()
    this._anim = null
    return this
  }

  /* ---- vertices ------------------------------------------------------ */

  vert(x, y, z, nx, ny, nz, u, v, wear, extra = 0) {
    const p = this._p.set(x, y, z).applyMatrix4(this.m)
    const n = this._n.set(nx, ny, nz).transformDirection(this.m)
    const s = this.style
    this.pos.push(p.x, p.y, p.z)
    this.nrm.push(n.x, n.y, n.z)
    if (u == null) this.uv.push(this.white[0], this.white[1])
    else this.uv.push(u, v)
    this.col.push(s.c[0], s.c[1], s.c[2])
    this.pbr.push(s.rough, s.metal, s.kind / 8, wear ?? s.wear)
    const o = this.occlusion([p.x, p.y, p.z], [n.x, n.y, n.z])
    this.occ.push(o[0], o[1], o[2], o[3])
    const a = this._anim
    if (a) {
      this.anim.push(a[0], a[1], a[2], extra)
      this.pivot.push(a[3], a[4], a[5])
    } else {
      this.anim.push(0, 0, 0, 0)
      this.pivot.push(0, 0, 0)
    }
    return this.pos.length / 3 - 1
  }

  tri(a, b, c) {
    this.idx.push(a, b, c)
  }

  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d)
  }

  /** A flat convex polygon facing along `out`; points may be in either order. */
  poly(pts, out, wear, uvs) {
    const [a, b, c] = pts
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const flip = nx * out[0] + ny * out[1] + nz * out[2] < 0
    const l = Math.hypot(nx, ny, nz) || 1
    const s = flip ? -1 / l : 1 / l
    nx *= s
    ny *= s
    nz *= s
    const order = flip ? pts.map((_, i) => pts.length - 1 - i) : pts.map((_, i) => i)
    const first = order.map((i) =>
      this.vert(pts[i][0], pts[i][1], pts[i][2], nx, ny, nz, uvs?.[i][0], uvs?.[i][1], wear),
    )
    for (let i = 1; i < first.length - 1; i++) this.tri(first[0], first[i], first[i + 1])
  }

  /* ---- solids --------------------------------------------------------- */

  /** A box with its edges knocked off, which is what makes it look machined. */
  box(w, h, d, bevel = 0.0015) {
    const H = [w / 2, h / 2, d / 2]
    const b = Math.min(bevel, H[0] * 0.6, H[1] * 0.6, H[2] * 0.6)
    const at = (s, axis) => [0, 1, 2].map((i) => s[i] * (i === axis ? H[i] : H[i] - b))
    const S = [-1, 1]
    for (let ax = 0; ax < 3; ax++) {
      const [p, q] = [(ax + 1) % 3, (ax + 2) % 3]
      for (const s of S) {
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => {
          const v = [0, 0, 0]
          v[ax] = s
          v[p] = a
          v[q] = c
          return at(v, ax)
        })
        const out = [0, 0, 0]
        out[ax] = s
        this.poly(ring, out, 0)
      }
      // The four edges that run along this axis.
      for (const a of S)
        for (const c of S) {
          const e = (along, face) => {
            const v = [0, 0, 0]
            v[ax] = along
            v[p] = a
            v[q] = c
            return at(v, face)
          }
          const out = [0, 0, 0]
          out[p] = a
          out[q] = c
          const lo = [e(-1, p), e(1, p), e(1, q), e(-1, q)]
          this.poly(lo, out, 1)
        }
    }
    for (const x of S)
      for (const y of S)
        for (const z of S) this.poly([0, 1, 2].map((ax) => at([x, y, z], ax)), [x, y, z], 1)
  }

  /** A block standing on local z = 0, seen from every side but underneath. */
  slab(w, h, d, bevel = 0.6) {
    const o = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    const i = o.map(([x, y]) => [x - Math.sign(x) * bevel, y - Math.sign(y) * bevel])
    this.poly(i.map(([x, y]) => [x, y, d]), [0, 0, 1], 0)
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4
      const out = [o[k][0] + o[j][0], o[k][1] + o[j][1], 0]
      this.poly([[...o[k], 0], [...o[j], 0], [...o[j], d - bevel], [...o[k], d - bevel]], out, 0)
      this.poly([[...o[k], d - bevel], [...o[j], d - bevel], [...i[j], d], [...i[k], d]], [out[0], out[1], w], 0.8)
    }
  }

  /**
   * Turn a profile about local +Z. `profile` is [radius, height] from the
   * bottom outside to the top centre.
   */
  lathe(profile, seg = 16, wearAt) {
    const N = profile.length
    const seg2 = []
    for (let i = 0; i < N - 1; i++) {
      const dr = profile[i + 1][0] - profile[i][0]
      const dz = profile[i + 1][1] - profile[i][1]
      const l = Math.hypot(dr, dz) || 1
      seg2.push([dz / l, -dr / l])
    }
    const join = (i, k) => {
      // Normal at profile point i as seen from segment k: smoothed across a
      // gentle corner, split at a sharp one.
      const o = k === i ? i - 1 : i
      const n = seg2[k]
      const m = seg2[o]
      if (!m || n[0] * m[0] + n[1] * m[1] < CREASE) return n
      const l = Math.hypot(n[0] + m[0], n[1] + m[1])
      return [(n[0] + m[0]) / l, (n[1] + m[1]) / l]
    }
    for (let k = 0; k < N - 1; k++) {
      const [r0, z0] = profile[k]
      const [r1, z1] = profile[k + 1]
      const n0 = join(k, k)
      const n1 = join(k + 1, k)
      const w = wearAt?.(k) ?? 0
      let pa = -1
      let pb = -1
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * Math.PI * 2
        const c = Math.cos(t)
        const s = Math.sin(t)
        const a = this.vert(c * r0, s * r0, z0, c * n0[0], s * n0[0], n0[1], null, null, w)
        const b = this.vert(c * r1, s * r1, z1, c * n1[0], s * n1[0], n1[1], null, null, w)
        if (j) {
          if (r0 > 1e-6) this.tri(pa, a, b)
          if (r1 > 1e-6) this.tri(pa, b, pb)
        }
        pa = a
        pb = b
      }
    }
  }

  /** A lathe along an arbitrary axis. */
  rod(from, to, r0, r1 = r0, seg = 10, capped = true) {
    const a = V().set(...from)
    const d = V().set(...to).sub(a)
    const l = d.length()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize())
    const m = new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1))
    const p = [[r0, 0], [r1, l]]
    if (capped) {
      p.unshift([0, 0])
      p.push([0, l])
    }
    this.at(m, () => this.lathe(p, seg))
  }

  /** The face of a lathe pointing the wrong way on purpose: the inside of a ring. */
  ring(rOut, rIn, h, lipR = 0.0008, seg = 28) {
    this.lathe(
      [
        [rOut, 0],
        [rOut, h - lipR],
        [rOut - lipR, h],
        [rIn + lipR, h],
        [rIn, h - lipR],
        [rIn - 0.0006, 0.0002],
      ],
      seg,
      (k) => (k === 1 || k === 3 ? 0.8 : 0),
    )
  }

  /**
   * Drag a cross-section along a path.
   * @param {number[][]} path points
   * @param {number[][]} section closed [side, up] outline, counter-clockwise
   *        seen looking back along the path
   */
  sweep(path, section, { up = [0, 1, 0], closed = false, caps = true, scale = null, wear = null, ups = null } = {}) {
    const n = path.length
    const M = section.length
    const P = path.map((p) => V().set(...p))
    const rings = []
    const T = V()
    const S = V()
    const U = V()
    for (let i = 0; i < n; i++) {
      const a = P[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)]
      const b = P[closed ? (i + 1) % n : Math.min(i + 1, n - 1)]
      T.copy(b).sub(a).normalize()
      U.set(...(ups ? ups(i / (n - 1), P[i]) : up))
      S.crossVectors(T, U).normalize()
      U.crossVectors(S, T).normalize()
      rings.push({ p: P[i], s: S.clone(), u: U.clone(), t: T.clone(), k: scale ? scale(i / (n - 1)) : 1 })
    }
    if (closed) rings.push(rings[0])
    const en = section.map((a, i) => {
      const b = section[(i + 1) % M]
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const l = Math.hypot(dx, dy) || 1
      return [dy / l, -dx / l]
    })
    for (let e = 0; e < M; e++) {
      const f = (e + 1) % M
      const soft = (x, y) => {
        if (x[0] * y[0] + x[1] * y[1] < CREASE) return x
        const l = Math.hypot(x[0] + y[0], x[1] + y[1])
        return [(x[0] + y[0]) / l, (x[1] + y[1]) / l]
      }
      const n0 = soft(en[e], en[(e - 1 + M) % M])
      const n1 = soft(en[e], en[f])
      let pa = -1
      let pb = -1
      for (const r of rings) {
        const put = ([x, y], nn) => {
          const kx = x * (r.k[0] ?? r.k)
          const ky = y * (r.k[1] ?? r.k)
          return this.vert(
            r.p.x + r.s.x * kx + r.u.x * ky,
            r.p.y + r.s.y * kx + r.u.y * ky,
            r.p.z + r.s.z * kx + r.u.z * ky,
            r.s.x * nn[0] + r.u.x * nn[1],
            r.s.y * nn[0] + r.u.y * nn[1],
            r.s.z * nn[0] + r.u.z * nn[1],
            null,
            null,
            wear?.(e) ?? 0,
          )
        }
        const a = put(section[e], n0)
        const b = put(section[f], n1)
        if (pa >= 0) this.quad(pa, a, b, pb)
        pa = a
        pb = b
      }
    }
    if (caps && !closed) {
      for (const [r, sg] of [[rings[0], -1], [rings[rings.length - 1], 1]]) {
        const pts = section.map(([x, y]) => {
          const kx = x * (r.k[0] ?? r.k)
          const ky = y * (r.k[1] ?? r.k)
          return [
            r.p.x + r.s.x * kx + r.u.x * ky,
            r.p.y + r.s.y * kx + r.u.y * ky,
            r.p.z + r.s.z * kx + r.u.z * ky,
          ]
        })
        this.poly(pts, [r.t.x * sg, r.t.y * sg, r.t.z * sg], 0)
      }
    }
  }

  /** A skin over a grid of points. `f(u, v)` returns a point, u across, v along. */
  skin(nu, nv, f, { flip = false, wear = null, uvs = null } = {}) {
    const P = []
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(f(i / nu, j / nv))
    const at = (i, j) => P[Math.min(Math.max(j, 0), nv) * (nu + 1) + Math.min(Math.max(i, 0), nu)]
    const id = []
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = at(i - 1, j)
        const b = at(i + 1, j)
        const c = at(i, j - 1)
        const d = at(i, j + 1)
        const ux = b[0] - a[0]
        const uy = b[1] - a[1]
        const uz = b[2] - a[2]
        const vx = d[0] - c[0]
        const vy = d[1] - c[1]
        const vz = d[2] - c[2]
        const s = flip ? -1 : 1
        const nx = (uy * vz - uz * vy) * s
        const ny = (uz * vx - ux * vz) * s
        const nz = (ux * vy - uy * vx) * s
        const p = at(i, j)
        const w = wear?.(i / nu, j / nv) ?? 0
        const t = uvs?.(i / nu, j / nv)
        id.push(this.vert(p[0], p[1], p[2], nx, ny, nz, t?.[0], t?.[1], w))
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = id[j * (nu + 1) + i]
        const b = a + 1
        const d = id[(j + 1) * (nu + 1) + i]
        const c = d + 1
        if (flip) this.quad(a, d, c, b)
        else this.quad(a, b, c, d)
      }
  }

  /**
   * A flat plate standing on local z = 0, with a bevelled edge and its face
   * printed from the atlas. `outline` is any convex loop, counter-clockwise.
   */
  plate(outline, t, bevel, uvOf, rings = [0.4, 0.75]) {
    const c = outline.reduce((s, p) => [s[0] + p[0] / outline.length, s[1] + p[1] / outline.length], [0, 0])
    const n = outline.length
    const inset = outline.map((p) => {
      const l = Math.hypot(p[0] - c[0], p[1] - c[1])
      const k = (l - bevel * 1.2) / l
      return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]
    })
    const put = (x, y) => {
      const uv = uvOf?.(x, y)
      return this.vert(x, y, t, 0, 0, 1, uv?.[0], uv?.[1], 0)
    }
    const mid = put(c[0], c[1])
    let prev = null
    for (const k of [...rings, 1]) {
      const loop = inset.map((p) => put(c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k))
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        if (prev) this.quad(prev[i], loop[i], loop[j], prev[j])
        else this.tri(mid, loop[i], loop[j])
      }
      prev = loop
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const [a, b, p, q] = [inset[i], inset[j], outline[i], outline[j]]
      const o = [(p[0] + q[0]) / 2 - c[0], (p[1] + q[1]) / 2 - c[1]]
      // The edges are painted the same colour as the face they belong to.
      const uvs = uvOf && [a, b, b, a].map((e) => uvOf(e[0], e[1]))
      this.poly([[a[0], a[1], t], [b[0], b[1], t], [q[0], q[1], t - bevel], [p[0], p[1], t - bevel]], [o[0], o[1], 100], 0.8, uvs)
      this.poly([[q[0], q[1], t - bevel], [p[0], p[1], t - bevel], [p[0], p[1], 0], [q[0], q[1], 0]], [o[0], o[1], 0], 0, uvs)
    }
  }

  /** A disc printed from the atlas. */
  disc(r, z, uvOf, seg = 28) {
    const uv0 = uvOf?.(0, 0)
    const m = this.vert(0, 0, z, 0, 0, 1, uv0?.[0], uv0?.[1], 0)
    let p = -1
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2
      const x = Math.cos(t) * r
      const y = Math.sin(t) * r
      const uv = uvOf?.(x, y)
      const a = this.vert(x, y, z, 0, 0, 1, uv?.[0], uv?.[1], 0)
      if (i) this.tri(m, p, a)
      p = a
    }
  }

  /** A flat printed rectangle, `uv` = [u0, v0, u1, v1] with v0 at the bottom. */
  card(x, y, z, w, h, uv, extra = null) {
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) =>
      this.vert(
        x + (a * w) / 2, y + (b * h) / 2, z, 0, 0, 1,
        uv ? (a < 0 ? uv[0] : uv[2]) : null,
        uv ? (b < 0 ? uv[1] : uv[3]) : null,
        0,
        extra ? extra[i] : 0,
      ),
    )
    this.quad(q[0], q[1], q[2], q[3])
  }

  get triangles() {
    return this.idx.length / 3
  }

  build(name) {
    const g = new THREE.BufferGeometry()
    g.name = name
    const f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n)
    g.setAttribute('position', f(this.pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nrm.map((v) => Math.round(v * 127))), 3, true))
    g.setAttribute('uv', f(this.uv, 2))
    g.setAttribute('color', f(this.col, 3))
    g.setAttribute('aPbr', new THREE.BufferAttribute(new Uint8Array(this.pbr.map((v) => Math.round(Math.min(Math.max(v, 0), 1) * 255))), 4, true))
    g.setAttribute('aOcc', new THREE.BufferAttribute(new Int8Array(this.occ.map((v) => Math.round(v * 127))), 4, true))
    if (this.anim.some((v) => v)) {
      g.setAttribute('aAnim', f(this.anim, 4))
      g.setAttribute('aPivot', f(this.pivot, 3))
    }
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1))
    g.computeBoundingSphere()
    return g
  }
}

/** A rounded polygon outline, counter-clockwise, from its corners. */
export function rounded(corners, r, steps = 3) {
  const out = []
  const n = corners.length
  for (let i = 0; i < n; i++) {
    const p = corners[i]
    const a = corners[(i - 1 + n) % n]
    const b = corners[(i + 1) % n]
    const la = Math.hypot(a[0] - p[0], a[1] - p[1])
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1])
    const k = Math.min(r, la / 2, lb / 2)
    const s = [p[0] + ((a[0] - p[0]) / la) * k, p[1] + ((a[1] - p[1]) / la) * k]
    const e = [p[0] + ((b[0] - p[0]) / lb) * k, p[1] + ((b[1] - p[1]) / lb) * k]
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      const u = 1 - t
      out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]])
    }
  }
  return out
}

export const roundRect = (w, h, r, steps = 3, cx = 0, cy = 0) =>
  rounded([[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]], r, steps)

/**
 * How much sky reaches a point inside the pit, and from which way.
 *
 * Rays against the handful of boxes in pitLayout.js. The sky light in a cockpit
 * comes in through the canopy and nowhere else, and it is the falling-off of it
 * into the footwells and under the glareshield - far more than any texture -
 * that says there are walls here.
 */
export function makeOcclusion(boxes, samples = 72) {
  // Flat arrays and reciprocals worked out once: this is asked forty thousand
  // times while the page is loading.
  const N = boxes.length
  const lo = new Float64Array(N * 3)
  const hi = new Float64Array(N * 3)
  boxes.forEach(({ size, pos }, i) => {
    for (let k = 0; k < 3; k++) {
      lo[i * 3 + k] = pos[k] - size[k] / 2
      hi[i * 3 + k] = pos[k] + size[k] / 2
    }
  })
  const D = []
  for (let i = 0; i < samples; i++) {
    const y = 1 - (2 * (i + 0.5)) / samples
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    const d = [Math.cos(a) * r, y, Math.sin(a) * r]
    D.push([...d, 1 / (d[0] || 1e-9), 1 / (d[1] || 1e-9), 1 / (d[2] || 1e-9)])
  }
  const cache = new Map()
  // Whatever stopped the last ray will usually stop the next one.
  let last = 0
  const blocks = (i, ox, oy, oz, d) => {
    const k = i * 3
    const x0 = (lo[k] - ox) * d[3]
    const x1 = (hi[k] - ox) * d[3]
    let near = x0 < x1 ? x0 : x1
    let far = x0 < x1 ? x1 : x0
    const y0 = (lo[k + 1] - oy) * d[4]
    const y1 = (hi[k + 1] - oy) * d[4]
    const yn = y0 < y1 ? y0 : y1
    const yf = y0 < y1 ? y1 : y0
    if (yn > near) near = yn
    if (yf < far) far = yf
    if (near > far) return false
    const z0 = (lo[k + 2] - oz) * d[5]
    const z1 = (hi[k + 2] - oz) * d[5]
    const zn = z0 < z1 ? z0 : z1
    const zf = z0 < z1 ? z1 : z0
    if (zn > near) near = zn
    if (zf < far) far = zf
    // Starting inside a box is not being behind it: the boxes are coarser than
    // the surfaces they stand for.
    return near <= far && near > 0.004
  }
  const hit = (ox, oy, oz, d) => {
    if (blocks(last, ox, oy, oz, d)) return true
    for (let i = 0; i < N; i++)
      if (blocks(i, ox, oy, oz, d)) {
        last = i
        return true
      }
    return false
  }
  return (p, n) => {
    const key =
      ((Math.round(p[0] / 0.022) + 64) * 256 + Math.round((p[1] + 1) / 0.022)) * 512 +
      Math.round((p[2] + 10) / 0.022) +
      (Math.round(n[0] * 2 + 2) * 25 + Math.round(n[1] * 2 + 2) * 5 + Math.round(n[2] * 2 + 2)) * 67108864
    const had = cache.get(key)
    if (had) return had
    const ox = p[0] + n[0] * 0.012
    const oy = p[1] + n[1] * 0.012
    const oz = p[2] + n[2] * 0.012
    let w = 0
    let o = 0
    let bx = 0
    let by = 0
    let bz = 0
    for (const d of D) {
      const c = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
      if (c < 0.04) continue
      w += c
      if (hit(ox, oy, oz, d)) continue
      o += c
      bx += d[0] * c
      by += d[1] * c
      bz += d[2] * c
    }
    const l = Math.hypot(bx, by, bz)
    const res = l > 1e-4 ? [bx / l, by / l, bz / l, o / w] : [0, 1, 0, 0]
    cache.set(key, res)
    return res
  }
}
