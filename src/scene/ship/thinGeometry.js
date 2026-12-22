import * as THREE from 'three'

/**
 * A cheaper copy of a mesh, by welding everything that falls in the same small
 * cell and throwing away the triangles that collapse.
 *
 * Crude as simplifiers go, and quite good enough for an aeroplane parked a
 * hundred metres away: with cells of a hand's width nothing moves by more than
 * half a hand. Vertices only merge with others facing roughly the same way and
 * at roughly the same place in the texture, so panel lines stay on the panels
 * and thin sheets do not turn inside out.
 */
export function thinGeometry(geometry, cell, uvSteps = 14) {
  const pos = geometry.attributes.position
  const nor = geometry.attributes.normal
  const uv = geometry.attributes.uv
  const index = geometry.index
  const keyOf = new Map()
  const remap = new Uint32Array(pos.count)
  const keep = []
  for (let i = 0; i < pos.count; i++) {
    const x = Math.round(pos.getX(i) / cell)
    const y = Math.round(pos.getY(i) / cell)
    const z = Math.round(pos.getZ(i) / cell)
    const n = nor ? (Math.round(nor.getX(i)) + 1) * 9 + (Math.round(nor.getY(i)) + 1) * 3 + Math.round(nor.getZ(i)) + 1 : 0
    const t = uv ? Math.round(uv.getX(i) * uvSteps) * 64 + Math.round(uv.getY(i) * uvSteps) : 0
    const key = `${x},${y},${z},${n},${t}`
    let j = keyOf.get(key)
    if (j === undefined) {
      j = keep.length
      keyOf.set(key, j)
      keep.push(i)
    }
    remap[i] = j
  }

  const out = new THREE.BufferGeometry()
  for (const [name, a] of Object.entries(geometry.attributes)) {
    const size = a.itemSize
    const data = new a.array.constructor(keep.length * size)
    const read = [a.getX, a.getY, a.getZ, a.getW]
    const b = new THREE.BufferAttribute(data, size, a.normalized)
    const write = [b.setX, b.setY, b.setZ, b.setW]
    for (let j = 0; j < keep.length; j++) for (let c = 0; c < size; c++) write[c].call(b, j, read[c].call(a, keep[j]))
    out.setAttribute(name, b)
  }
  const count = index ? index.count : pos.count
  const tris = []
  for (let i = 0; i < count; i += 3) {
    const a = remap[index ? index.getX(i) : i]
    const b = remap[index ? index.getX(i + 1) : i + 1]
    const c = remap[index ? index.getX(i + 2) : i + 2]
    if (a !== b && b !== c && a !== c) tris.push(a, b, c)
  }
  out.setIndex(tris)
  out.computeBoundingSphere()
  out.computeBoundingBox()
  return out
}
