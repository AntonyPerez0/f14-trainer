import { paint, shade } from './MeshBuilder.js'

/**
 * About 180 triangles of parked F-14, nose along -Z, wheels at y = 0. Stands in
 * for the real one beyond a couple of miles, and throws its shadow close up.
 */
export function buildFarJet(b, col = paint(0x8d9294, 0.1), top = paint(0x74797c, 0.1), slim = 1) {
  const k = 3.2808
  const S = (pts) => pts.map(([x, y, z]) => [x * k * slim, y * k, z * k])
  const both = (pts, c) => {
    const a = S(pts)
    const m = a.map(([x, y, z]) => [-x, y, z])
    b.sheet(a[0], a[1], a[2], a[3] ?? a[2], c)
    b.sheet(m[0], m[1], m[2], m[3] ?? m[2], c)
  }
  const spine = [[0.05, 1.9, -9.4], [0.5, 2.5, -7.6], [0.62, 3.3, -5.6], [0.6, 3.15, -3.4], [0.7, 2.9, 1], [0.6, 2.6, 6]]
  for (let i = 0; i < spine.length - 1; i++) {
    const [w0, h0, z0] = spine[i]
    const [w1, h1, z1] = spine[i + 1]
    both([[0, h0, z0], [0, h1, z1], [w1, h1 - 0.7, z1], [w0, h0 - 0.45, z0]], top)
    both([[w0, h0 - 0.45, z0], [w1, h1 - 0.7, z1], [w1 * 0.7, 1.55, z1], [w0 * 0.7, 1.5, z0]], col)
  }
  // Glove and engine boxes, wings, tails.
  both([[0.6, 2.35, -3.6], [2.6, 2.3, -0.6], [2.6, 2.3, 5.6], [0, 2.45, 5.6]], top)
  both([[0.6, 2.3, -3.4], [2.3, 2.25, -2.2], [2.3, 1.15, -1.8], [1, 1.15, -1.8]], col)
  both([[2.3, 2.25, -2.2], [2.3, 2.2, 8.4], [2.2, 1.2, 8.4], [2.3, 1.15, -1.8]], col)
  both([[0.9, 1.15, -1.8], [2.3, 1.15, -1.8], [2.2, 1.2, 8.4], [0.9, 1.2, 8.4]], shade(col, 0.6))
  both([[2.4, 2.3, -0.8], [9.6, 2.15, 1.6], [9.6, 2.1, 2.7], [2.6, 2.25, 2.6]], top)
  both([[2.3, 2, 5.6], [5, 1.85, 8.2], [5, 1.85, 9.3], [2.3, 2, 8.4]], top)
  both([[1.5, 2.3, 4.4], [1.7, 4.9, 7.6], [1.7, 4.9, 8.7], [1.5, 2.2, 7.9]], col)
  for (const x of [-2.5, 2.5]) b.box(x * k * slim, 0.75 * k, 1.2 * k, 0.9, 1.5 * k, 1.8, shade(col, 0.6))
  b.box(0, 0.75 * k, -5 * k, 0.7, 1.5 * k, 1.2, shade(col, 0.6))
}
