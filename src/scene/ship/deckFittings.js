import * as THREE from 'three'

import { CARRIER } from '../../config/constants.js'
import { CRASH_CRANE, CATAPULTS, LSO_PLATFORM, deckEdgeFt, deckToShip } from '../../world/carrierLayout.js'
import { DECK_OUTLINE } from '../../world/deckOutline.js'
import { DECK_SPOTS, clearanceFt } from '../../world/deckSpots.js'
import { BLACK, DECK_DARK, GREY, WHITE } from './carrierHull.js'
import { paint, shade } from './MeshBuilder.js'

/**
 * Everything that stands on the flight deck, and the deck plate itself.
 *
 * The rule for all of it is the one the parked aeroplanes obey: nothing and
 * nobody inside the foul line. `clear()` refuses to place anything that is.
 */

const YELLOW = paint(0xd0a21c, 0.35)
const RUBBER = paint(0x141414, 0)
const STEEL = paint(0x8b8f90, 0.3)

export function clear(fwd, stbd, marginFt = 4) {
  return clearanceFt(fwd, stbd) >= marginFt
}

/** Stand something on the deck that is made of both plate and thin bar. */
function atBoth(b, fine, x, z, yaw, fn) {
  b.at(x, 0, z, yaw, () => fine.at(x, 0, z, yaw, fn))
}

/** The deck plate: flat to the ramp, then over the round-down. */
export function buildDeckPlate(b, steel) {
  const tris = THREE.ShapeUtils.triangulateShape(DECK_OUTLINE.map(([s, f]) => new THREE.Vector2(s, f)), [])
  for (const [i, j, k] of tris) {
    const P = (n) => [DECK_OUTLINE[n][0], 0, -DECK_OUTLINE[n][1]]
    b.face([P(i), P(j), P(k)], [0, -1e5, 0])
  }
  // Round-down. Quarter of an ellipse, so a hook that is a foot low meets a
  // curve and not a corner.
  const [l, r] = [-48, 62]
  const N = 8
  const rows = []
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2)
    rows.push([[l, -5.5 * (1 - Math.cos(a)), 545 + 3.2 * Math.sin(a)], [r, -5.5 * (1 - Math.cos(a)), 545 + 3.2 * Math.sin(a)]])
  }
  b.skin(rows, {})
  steel.block(l, r, -12.5, -5.5, 543.5, 548.2, shade(GREY, 0.8), { top: false })
  for (const s of [l, r]) {
    const pts = rows.map((q) => (s === l ? q[0] : q[1]))
    for (let i = 0; i < N; i++) steel.sheet([s, -5.6, 545], [s, -5.6, 545], pts[i], pts[i + 1], shade(GREY, 0.8))
    steel.sheet([s, -5.6, 543], [s, -5.6, 545], [s, 0, 545], [s, 0, 543], shade(GREY, 0.8))
  }

  // The rim: a waterway bar with the plate edge under it.
  for (let i = 0; i < DECK_OUTLINE.length; i++) {
    const [s0, f0] = DECK_OUTLINE[i]
    const [s1, f1] = DECK_OUTLINE[(i + 1) % DECK_OUTLINE.length]
    if (f0 === -545 && f1 === -545) continue
    steel.face([[s0, -2.8, -f0], [s1, -2.8, -f1], [s1, 0, -f1], [s0, 0, -f0]], [0, 0, 0], shade(GREY, 0.62))
    steel.face([[s0, -2.8, -f0], [s1, -2.8, -f1], [s1 * 0.94, -2.8, -f1], [s0 * 0.94, -2.8, -f0]], [s0, 5, -f0], shade(GREY, 0.3))
  }
}

/** @param {MeshBuilder[]} wires one for each pendant, so that one can be caught */
export function buildFittings(b, fine, wires, lampAt) {
  // ---- arresting gear -------------------------------------------------------
  for (const [n, wx] of CARRIER.WIRES_FT.entries()) {
    const P = (y, z) => {
      const p = deckToShip(wx, y)
      return [p.stbd, z, -p.fwd]
    }
    // Held off the deck on leaf springs, so a hook can get under it: highest
    // over the supports and lying a little lower in between.
    const N = 24
    let prev = P(-49, 0.12)
    for (let i = 1; i <= N; i++) {
      const y = -49 + (98 * i) / N
      const edge = 1 - Math.abs(y / 49) ** 8
      const q = P(y, 0.12 + 0.3 * edge - 0.05 * Math.abs(Math.sin((y / 14) * Math.PI)))
      wires[n].tube(prev, q, 0.13, 0.13, 6, paint(0x6d6a64, 0.1), false)
      prev = q
    }
    for (const y of [-42, -28, -14, 0, 14, 28, 42]) {
      const p = deckToShip(wx, y)
      b.at(p.stbd, 0, -p.fwd, CARRIER.ANGLE_DEG, () => b.box(0, 0.11, 0, 0.35, 0.22, 2.4, STEEL))
    }
    for (const y of [-50, 50]) {
      const p = deckToShip(wx, y)
      b.at(p.stbd, 0, -p.fwd, CARRIER.ANGLE_DEG, () => {
        b.house([[-2, -3.4], [2, -3.4], [2, 3.4], [-2, 3.4]], 0, [[-1, -2.2], [1, -2.2], [1, 2.2], [-1, 2.2]], 0.55, STEEL)
      })
    }
  }

  // ---- catapult shuttles and blast deflectors ----------------------------------
  for (const cat of CATAPULTS) {
    const [f0, s0] = cat.aft
    const [f1, s1] = cat.fwd
    const yaw = (-Math.atan2(s1 - s0, f1 - f0) * 180) / Math.PI
    b.at(s0, 0, -f0, yaw, () => {
      b.house([[-0.7, -3.4], [0.7, -3.4], [0.7, 2], [-0.7, 2]], 0, [[-0.4, -2.6], [0.4, -2.6], [0.4, 1], [-0.4, 1]], 0.8, STEEL)
      if (!cat.jbdUp) return
      for (const x of [-12, 0, 12]) {
        // Hinged along the forward edge, leaning aft, on its own rams.
        const [w, z0, z1, h] = [5.8, 37, 45.5, 11.2]
        b.quad([x + w, 0.1, z0], [x - w, 0.1, z0], [x - w, h, z1], [x + w, h, z1], paint(0x55585a, 0.2))
        b.quad([x - w, 0.1, z0 + 0.6], [x + w, 0.1, z0 + 0.6], [x + w, h, z1 + 0.6], [x - w, h, z1 + 0.6], shade(STEEL, 0.6))
        b.quad([x - w, h, z1 + 0.6], [x + w, h, z1 + 0.6], [x + w, h, z1], [x - w, h, z1], YELLOW)
        for (const s of [-1, 1]) {
          b.face([[x + s * w, 0.1, z0], [x + s * w, h, z1], [x + s * w, h, z1 + 0.6], [x + s * w, 0.1, z0 + 0.6]], [x, 5, z0], STEEL)
          b.tube([x + s * 3.4, 0, z1 + 4], [x + s * 3.4, h * 0.62, z0 + (z1 - z0) * 0.62 + 0.6], 0.4, 0.4, 6, STEEL, false)
        }
        for (let k = 1; k < 5; k++) b.box(x, (h * k) / 5, z0 + ((z1 - z0) * k) / 5 + 0.8, w * 2, 0.35, 0.5, shade(STEEL, 0.5))
      }
    })
  }

  // ---- crash crane, in the junkyard behind the island --------------------------
  atBoth(b, fine, CRASH_CRANE.stbd, -CRASH_CRANE.fwd, CRASH_CRANE.headingDeg, () => crane(b, fine))

  // ---- yellow gear -------------------------------------------------------------
  const gear = [
    [-70, 47, 20, tractor], [-66, 60, 75, tractor], [10, 34, 160, tractor], [178, 50, 100, tractor],
    [150, 60, 10, spotter], [424, -20, 30, tractor], [300, 26, -10, spotter], [338, -62, 215, tractor],
    [60, 71, 92, startCart], [-74, 72, 0, startCart], [190, 71, 95, startCart], [415, 48, 60, startCart], [402, -40, 20, tractor],
    [22, 60, 170, fireTruck], [284, -76, 200, startCart],
  ]
  for (const [f, s, yaw, build] of gear) {
    if (!clear(f, s, 8)) {
      console.warn(`[deck] a tractor at ${f}, ${s} would foul the deck`)
      continue
    }
    if (DECK_SPOTS.some((p) => Math.hypot(p.x - f, p.y - s) < 17)) continue
    b.at(s, 0, -f, yaw, () => build(b))
  }
  // Tow bars, chocks and tie-down chains lying where they were dropped.
  for (const p of DECK_SPOTS) {
    atBoth(b, fine, p.y, -p.x, -p.headingDeg, () => {
      for (const s of [-8.2, 8.2]) for (const z of [-1.6, 1.6]) b.box(s, 0.35, 3 + z, 1.6, 0.6, 0.5, YELLOW)
      for (const [x, z] of [[-14, -8], [14, -8], [-13, 14], [13, 14], [-3, -26], [3, -26]]) {
        fine.bar([x * 0.55, 3.6, z * 0.55 + 1], [x, 0.05, z], 0.05, shade(STEEL, 0.6))
      }
    })
  }

  // ---- drop light bar on the stern -----------------------------------------------
  // The lights themselves are placed from the deck frame in CarrierModel; this
  // is the mast they are screwed to.
  const d = deckToShip(-4, 0)
  b.block(d.stbd - 0.7, d.stbd + 0.7, -43.5, -4.5, -d.fwd - 0.95, -d.fwd - 0.25, shade(GREY, 0.7))
  for (const u of [-14, -30, -42]) b.tube([d.stbd, u, -d.fwd - 0.8], [d.stbd, u, 536], 0.35, 0.35, 6, shade(GREY, 0.7), false)

  // Bomb farm between the island and the edge, and fire bottles down the street.
  for (let k = 0; k < 6; k++) {
    const f = -98 - k * 0.01 + 12 + k * 3.4
    if (!clear(f, 74, 6)) continue
    b.box(74, 1.3, -f, 9, 0.5, 2.4, YELLOW)
    for (const s of [-3, 0, 3]) b.tube([71 + s + 3, 2.3, -f], [71 + s + 3, 2.3, -f - 0.01], 0.6, 0.6, 6, GREY)
  }
}

function wheel(b, x, y, z, r, w) {
  b.tube([x - w / 2, y, z], [x + w / 2, y, z], r, r, 10, RUBBER)
}

function tractor(b) {
  // Low, flat and heavy: it has to fit under a wing.
  b.house([[-3.1, -5.6], [3.1, -5.6], [3.1, 5.6], [-3.1, 5.6]], 0.9, [[-3, -5.4], [3, -5.4], [3, 5.4], [-3, 5.4]], 3, YELLOW)
  b.block(-3, 3, 3, 3.9, -5.4, -0.6, YELLOW)
  b.block(-2.9, 2.9, 3, 3.6, 3.4, 5.4, YELLOW)
  b.box(-1, 3.5, 1.6, 1.8, 1, 1.8, BLACK)
  b.box(-1, 4.6, 2.6, 1.8, 1.6, 0.4, BLACK)
  b.bar([-1, 3.4, -0.5], [-1, 4.7, 0.4], 0.12, BLACK)
  for (const x of [-2.9, 2.9]) for (const z of [-3.6, 3.6]) wheel(b, x, 1.2, z, 1.2, 0.9)
}

function spotter(b) {
  // The little three-wheeled dolly that picks an aeroplane up by its nose leg.
  b.house([[-3.4, -3], [3.4, -3], [3.4, 4], [-3.4, 4]], 0.7, [[-3.2, -1.6], [3.2, -1.6], [3.2, 3.8], [-3.2, 3.8]], 2.8, YELLOW)
  for (const s of [-1, 1]) b.tube([s * 1.4, 0.9, -3], [s * 1.4, 0.9, -8.5], 0.4, 0.3, 6, YELLOW)
  b.box(1.6, 3.4, 2, 1.8, 1.4, 1.8, BLACK)
  for (const x of [-3.2, 3.2]) wheel(b, x, 1.2, 0, 1.2, 0.9)
}

function startCart(b) {
  b.block(-2.4, 2.4, 1, 4.4, -3.6, 3.6, YELLOW)
  b.box(0, 4.6, 0, 3, 0.5, 4, BLACK)
  b.box(2.42, 2.8, 0, 0.1, 2, 4, BLACK)
  for (const x of [-2, 2]) for (const z of [-2.6, 2.6]) wheel(b, x, 0.9, z, 0.9, 0.6)
}

function fireTruck(b) {
  b.house([[-3, -7.5], [3, -7.5], [3, 7.5], [-3, 7.5]], 1.2, [[-2.9, -7], [2.9, -7], [2.9, 7.5], [-2.9, 7.5]], 4.4, YELLOW)
  b.block(-2.6, 2.6, 4.4, 6.4, 1, 7, paint(0x9b1f18, 0.2))
  b.box(-1.2, 5, -2, 2, 2.4, 2.4, BLACK)
  b.tube([0, 6.6, -1], [0, 7, -5], 0.3, 0.25, 6, STEEL)
  for (const x of [-2.8, 2.8]) for (const z of [-5, 5]) wheel(b, x, 1.4, z, 1.4, 1)
}

function crane(b, fine) {
  // The crash crane. Eleven feet of tyre, a house, and a boom folded forward.
  b.house([[-5, -13], [5, -13], [5, 13], [-5, 13]], 3, [[-5, -13], [5, -13], [5, 13], [-5, 13]], 6.4, YELLOW)
  for (const x of [-5.4, 5.4]) for (const z of [-9, -2, 6, 11]) wheel(b, x, 2.7, z, 2.7, 1.8)
  b.house([[-4.4, 1], [4.4, 1], [4.4, 11], [-4.4, 11]], 6.4, [[-4.4, 2], [4.4, 2], [4.4, 11], [-4.4, 11]], 13, YELLOW)
  b.box(-2.4, 10.6, 1.3, 3.6, 3.4, 0.5, BLACK)
  b.box(4.45, 10.4, 4, 0.2, 3, 4, BLACK)
  b.box(-4.45, 10.4, 4, 0.2, 3, 4, BLACK)
  // Boom.
  const P = (t) => [0, 12 + 9 * t, 5 - 34 * t]
  for (const [x, y] of [[-1.5, -1.3], [1.5, -1.3], [-1.5, 1.3], [1.5, 1.3]]) {
    b.tube([x, P(0)[1] + y, P(0)[2]], [x * 0.5, P(1)[1] + y * 0.5, P(1)[2]], 0.32, 0.28, 5, YELLOW, false)
  }
  for (let k = 0; k < 9; k++) {
    const a = P(k / 9)
    const c = P((k + 1) / 9)
    const w = 1.5 * (1 - (0.5 * k) / 9)
    for (const s of [-1, 1]) {
      fine.bar([s * w, a[1] - w, a[2]], [s * w, c[1] + w, c[2]], 0.13, YELLOW)
      fine.bar([-s * w, a[1] + s * w, a[2]], [s * w, c[1] + s * w, c[2]], 0.13, YELLOW)
    }
  }
  const tip = P(1)
  b.box(0, tip[1], tip[2], 2, 2, 2, YELLOW)
  fine.bar([0, tip[1], tip[2] - 0.6], [0, 8.5, tip[2] - 0.6], 0.09, BLACK)
  b.box(0, 7.6, tip[2] - 0.6, 1.4, 1.8, 1, BLACK)
  for (const s of [-1, 1]) fine.bar([s * 2, 17, 8], [s * 0.7, tip[1] + 1, tip[2]], 0.09, BLACK)
  b.tube([-2, 13, 9], [-2, 17.2, 8], 0.35, 0.35, 5, YELLOW, false)
  b.tube([2, 13, 9], [2, 17.2, 8], 0.35, 0.35, 5, YELLOW, false)
}

/* ------------------------------------------------------------------ *
 *  Deck crew                                                          *
 * ------------------------------------------------------------------ */

const JERSEY = {
  yellow: paint(0xe3b010, 0),
  green: paint(0x1f7a3a, 0),
  brown: paint(0x6b4526, 0),
  purple: paint(0x5b2f8a, 0),
  blue: paint(0x1d4fa3, 0),
  red: paint(0xb5201c, 0),
  white: paint(0xdedfdb, 0),
}
const TROUSERS = paint(0x1e2833, 0)
const SKIN = paint(0x9a6b4c, 0)
const BOOT = paint(0x120f0d, 0)

/** One sailor, six feet tall, facing -Z. `arms`: 0 hanging, 1 on hips, 2 signalling, 3 one up. */
function sailor(b, jersey, arms = 0, crouch = 0) {
  const h = -crouch * 1.4
  for (const s of [-1, 1]) {
    const foot = [s * 0.42, 0.25, s * 0.18]
    const knee = [s * 0.42, 1.7 + h * 0.4, s * 0.1 - crouch * 0.9]
    const hip = [s * 0.32, 3.1 + h, 0]
    b.tube(foot, knee, 0.27, 0.3, 5, TROUSERS, false)
    b.tube(knee, hip, 0.3, 0.38, 5, TROUSERS, false)
    b.box(foot[0], 0.17, foot[2] - 0.2, 0.42, 0.34, 0.95, BOOT)
  }
  // Float coat over jersey: thick through the chest.
  b.house([[-0.62, -0.42], [0.62, -0.42], [0.62, 0.42], [-0.62, 0.42]], 2.95 + h, [[-0.78, -0.44], [0.78, -0.44], [0.78, 0.44], [-0.78, 0.44]], 4.9 + h, jersey)
  const sh = 4.7 + h
  const hands = {
    0: [[-1.05, 2.9 + h, -0.1], [1.05, 2.9 + h, -0.1]],
    1: [[-0.75, 3.2 + h, -0.45], [0.75, 3.2 + h, -0.45]],
    2: [[-1.9, 6.4 + h, -0.4], [1.9, 6.4 + h, -0.4]],
    3: [[-1.05, 2.9 + h, -0.1], [1.4, 6.8 + h, -0.5]],
  }[arms]
  for (const [i, s] of [-1, 1].entries()) {
    const S = [s * 0.85, sh, 0]
    const H = hands[i]
    const E = [(S[0] + H[0]) / 2 + s * 0.35, (S[1] + H[1]) / 2 - 0.1, (S[2] + H[2]) / 2 + 0.15]
    b.tube(S, E, 0.24, 0.2, 5, jersey, false)
    b.tube(E, H, 0.2, 0.15, 5, jersey, false)
    b.box(H[0], H[1], H[2], 0.26, 0.3, 0.26, SKIN)
  }
  b.box(0, 5.25 + h, -0.06, 0.55, 0.6, 0.6, SKIN)
  // Cranial helmet, same colour as the shirt, with the goggles pushed on.
  b.ball([0, 5.6 + h, 0.02], 0.47, 8, jersey)
  b.box(0, 5.5 + h, -0.42, 0.62, 0.2, 0.16, BLACK)
}

/** [fwd, stbd, facing (deg, positive to starboard of the bow), shirt, pose, crouch] */
function crewList() {
  const list = []
  // The LSO team, at the forward end of the platform where they do not stand
  // in the LSO camera's way: it looks aft.
  const e = deckEdgeFt(LSO_PLATFORM.fwd - 8, -1)
  list.push([-360, e - 5, 176, 'white', 1, 0, LSO_PLATFORM.up], [-363, e - 9.5, 170, 'white', 3, 0, LSO_PLATFORM.up], [-368, e - 2.6, 185, 'white', 0, 0, LSO_PLATFORM.up], [-358.5, e - 2, 150, 'green', 0, 0, LSO_PLATFORM.up])
  // Hook runners and gear crew along the starboard foul line.
  for (const [x, y, c, a, k] of [[232, 62, 'green', 0, 1], [246, 63.5, 'green', 1, 0], [300, 63, 'yellow', 3, 0], [306, 66, 'white', 0, 0], [388, 62, 'yellow', 0, 0], [420, 64, 'green', 0, 1], [470, 66, 'red', 1, 0], [474, 68.5, 'red', 0, 0], [560, 72, 'yellow', 2, 0]]) {
    const p = deckToShip(x, y)
    list.push([p.fwd, p.stbd, -95, c, a, k, 0])
  }
  // A plane captain and a mate or two at each parked jet.
  DECK_SPOTS.forEach((p, i) => {
    const h = (p.headingDeg * Math.PI) / 180
    const put = (ahead, right, turn, c, a, k = 0) =>
      list.push([p.x + Math.cos(h) * ahead - Math.sin(h) * right, p.y + Math.sin(h) * ahead + Math.cos(h) * right, p.headingDeg + turn, c, a, k, 0])
    put(36, 3, 180, 'brown', i % 3 === 0 ? 2 : 1)
    if (i % 2) put(-6, 13, 200, 'green', 0, 1)
    if (i % 3 === 1) put(4, -15, 40, 'purple', 0)
    if (i % 3 === 2) put(-20, -9, 10, 'red', 0, 1)
    if (i % 2 === 0) put(17, -12, 120, 'blue', 0)
  })
  // The street, the junkyard, and people walking between them.
  for (const [f, s, d, c, a] of [
    [-60, 44, 200, 'yellow', 3], [-64, 49, 30, 'blue', 0], [-72, 54, 100, 'blue', 0], [-82, 49, 260, 'white', 1], [-226, 55, 180, 'red', 1], [-240, 55, 250, 'red', 0],
    [28, 42, 270, 'yellow', 1], [34, 46, 90, 'blue', 0], [70, 30, 300, 'purple', 0], [74, 33, 120, 'purple', 1], [150, 45, 10, 'red', 0], [153, 41, 190, 'red', 0],
    [172, 57, 280, 'blue', 0], [196, 22, 0, 'yellow', 2], [262, 8, 185, 'green', 0], [266, 12, 20, 'green', 1], [330, 20, 350, 'yellow', 0], [410, -10, 40, 'blue', 0], [412, -14, 60, 'blue', 0],
    [290, -60, 100, 'yellow', 3], [345, -58, 250, 'white', 0], [500, 26, 200, 'brown', 0], [220, -116, 60, 'blue', 0], [226, -113, 200, 'purple', 0],
  ]) list.push([f, s, d, c, a, 0, 0])
  return list
}

export function buildCrew(b) {
  let n = 0
  for (const [f, s, d, c, a, k, up] of crewList()) {
    // The platform is outboard of the deck edge; everybody else has to be clear.
    if (up === 0 && !clear(f, s, 3)) continue
    const e = deckEdgeFt(f, Math.sign(s) || 1)
    if (up === 0 && Math.abs(s) > Math.abs(e) - 1.5) continue
    b.at(s, up, -f, -d, () => sailor(b, JERSEY[c], a, k), 0.98 + ((n * 37) % 7) * 0.012)
    n++
  }
  return n
}
