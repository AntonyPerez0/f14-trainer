import * as THREE from 'three'

import { KIND } from './PitGeometry.js'
import { Panel, S } from './Panel.js'
import { DIM, INK } from './PanelAtlas.js'
import { ID } from './instruments.js'
import { LIVE } from './pitMaterial.js'

/**
 * The two side consoles, and what is bolted round them.
 *
 * Each console is two columns of black boxes held in light grey rails by
 * quarter-turn fasteners, the way avionics boxes are: every box is five and
 * three quarter inches wide and as deep as it needs to be, so a panel here is
 * drawn at its real width of 146 and the whole column is scaled to the console
 * the tub leaves room for. Widen COLUMN and everything on it widens with it.
 *
 * The order, front to back, is the aeroplane's.
 *
 *              left                                  right
 *   outboard         inboard              inboard            outboard
 *   inlets/throttle  throttle quadrant    spoiler override   liquid oxygen
 *   asym limiter     .                    caution-advisory   compass
 *   AFCS             UHF                  .                  ARA-63
 *   ICS              TACAN                master gen         master light
 *   volume           vent airflow         air condition      master test
 *   g-valve          oxygen               ext environment    HUD camera
 *                                         hyd transfer pump  video recorder
 *                                                            canopy defog
 *
 * Lettering is half as big again as life where a CASE I student has to read it.
 * A real pilot leans over; a screen cannot.
 */

const AMBER = '#d9971f'
const GREEN = '#2fbf62'
const HAZARD = '#c39a2c'
const BOX = '#141617'

/** Bare structure between the boxes. */
const DECK = { c: [0.21, 0.225, 0.238], rough: 0.62, metal: 0, kind: KIND.PAINT }
/** Switch caps, and the throttles: plastic that was white in 1988. */
const IVORY = { c: [0.56, 0.55, 0.49], rough: 0.46, metal: 0, kind: KIND.PLASTIC }
const GRIP = { c: [0.27, 0.28, 0.275], rough: 0.5, metal: 0, kind: KIND.PLASTIC }
const COVER = { c: [0.27, 0.028, 0.022], rough: 0.5, metal: 0, kind: KIND.PAINT }
const CANVAS = { c: [0.17, 0.165, 0.125], rough: 0.94, metal: 0, kind: KIND.FABRIC }

const RAD = Math.PI / 180

/* ------------------------------------------------------------------ *
 *  Where it all goes                                                   *
 * ------------------------------------------------------------------ */

/** Console datum: centre line, height, front edge and outward tilt. */
export const SIDE = { x: 0.387, y: 0.612, zFwd: -7.422, zAft: -6.372, rollDeg: 5 }
/** Width a 146 mm box gets, metres. The tub's consoles are two of these wide. */
const COLUMN = 0.1045
const K = COLUMN / 146
/** How far the boxes stand on their rails, metres. */
const RAIL = 0.0022

/** A console's own frame, metres: x right, y forward from its front edge, z up. */
function consoleMatrix(s) {
  const m = new THREE.Matrix4().makeRotationZ(s * SIDE.rollDeg * RAD)
  m.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  m.setPosition(s * SIDE.x, SIDE.y, SIDE.zFwd)
  return m
}

/** Hangs boxes in a column one behind the next. `side` is -1 for the outboard one on the left. */
class Column {
  constructor(kit, s, lane) {
    this.kit = kit
    this.s = s
    this.x = (lane * COLUMN) / 2
    this.y = 0
  }

  gap(h) {
    this.y -= h
    return this
  }

  /** @param {number} h depth fore and aft, on the scale where the box is 146 wide */
  box(h, fill, o = {}) {
    const P = new Box(this.kit, h, o)
    fill(P, h / 2)
    const at = new THREE.Matrix4().makeTranslation(this.x, (this.y - h / 2) * K, RAIL)
    P.finish(consoleMatrix(this.s).multiply(at).multiply(new THREE.Matrix4().makeScale(K * 1000, K * 1000, K * 1000)))
    this.y -= h
    return P
  }
}

/* ------------------------------------------------------------------ *
 *  The hardware that is only found down here                           *
 * ------------------------------------------------------------------ */

class Box extends Panel {
  constructor(kit, h, o = {}) {
    const w = o.w ?? 146
    const cx = o.cx ?? 0
    super(kit, {
      corners: [[cx - w / 2 + 0.7, -h / 2 + 0.8], [cx + w / 2 - 0.7, -h / 2 + 0.8], [cx + w / 2 - 0.7, h / 2 - 0.8], [cx - w / 2 + 0.7, h / 2 - 0.8]],
      r: 2, t: 5, base: BOX, density: K * 1000 * (o.density ?? 0.95), screws: false, age: 0.45, ...o,
    })
    if (o.dzus !== false) {
      const n = h > 150 ? 3 : 2
      for (const s of [-1, 1])
        for (let i = 0; i < n; i++) this.dzus(cx + s * (w / 2 - 7), (h / 2 - 11) * (1 - (2 * i) / (n - 1)))
    }
  }

  /** The quarter-turn fastener that holds a box in its rails. */
  dzus(x, y) {
    const a = (x * 53 + y * 29) % 180
    return this.art((p) => p.shade(x, y, 8, 0.6)).make((B) =>
      B.move(x, y, 0, () => {
        B.with(S.darkMetal, () => B.lathe([[4.6, 0], [4.3, 1.3], [0, 1.6]], 7))
        B.turn('z', a, () => B.with({ ...S.rubber, wear: 0 }, () => B.card(0, 0, 1.65, 7.4, 1)))
      }),
    )
  }

  /** A small panel screw: printed, because there are sixty of them. */
  fix(...at) {
    return this.art((p) => {
      for (const [x, y] of at) {
        const t = ((x * 37 + y * 91) % 180) * RAD
        p.shade(x, y, 5.4, 0.6)
        p.circle(x, y, 3, '#5d6264')
        p.circle(x + 0.3, y - 0.3, 2.5, '#3c4042')
        p.line(x - Math.cos(t) * 2.5, y - Math.sin(t) * 2.5, x + Math.cos(t) * 2.5, y + Math.sin(t) * 2.5, '#0c0d0d', 0.9)
      }
    })
  }

  /** A run of labels: [text, x, y, size, align]. */
  words(rows, mm = 5) {
    return this.art((p) => {
      for (const [t, x, y, m, al] of rows) p.text(t, x, y, m ?? mm, INK, al ?? 'center', 700)
    })
  }

  /**
   * A toggle with a plastic cap. `pos` is -1, 0 or 1, aft to forward.
   * cap 'bat' is round, 'tab' is the square one, 'bare' is plain metal.
   */
  sw(x, y, pos = 0, o = {}) {
    const k = o.k ?? 1
    const lever = (G) => {
      const cap = o.cap ?? 'bat'
      if (cap === 'tab') {
        G.with(IVORY, () => {
          G.lathe([[1.9, 1], [1.9, 11]], 5)
          G.move(0, 0, 10, () => G.slab(8, 8, 8, 0.9))
        })
      } else if (cap === 'bare') {
        G.with(S.chrome, () => G.lathe([[1.3, 1], [2, 11], [2.3, 14], [0, 16]], 6))
      } else {
        G.with(IVORY, () => G.lathe([[2.3, 1], [2.6, 8], [3.7, 11], [4.1, 18], [3.2, 20.4], [0, 21]], 7))
      }
    }
    this.art((p) => {
      p.shade(x, y, 12 * k, 0.7)
      p.circle(x, y, 7 * k, '#060606')
    })
    return this.make((B, L) => {
      B.move(x, y, 0, () => {
        B.with(S.darkMetal, () => B.lathe([[6 * k, 0], [6 * k, 1.8 * k], [3.4 * k, 1.8 * k]], 8))
        if (!o.live)
          B.turn(o.across ? 'y' : 'x', (o.across ? 1 : -1) * pos * 17, () => B.at(new THREE.Matrix4().makeScale(k, k, k), () => lever(B)))
      })
      if (o.live) L.live(LIVE.TILT, o.live, -0.3, [x, y, 1.5], false, () => L.move(x, y, 0, () => lever(L)))
    })
  }

  /** The red cover over a switch nobody should touch: hinged aft, notched for a finger. */
  cover(x, y, h = 34) {
    this.art((p) => {
      p.shade(x, y, 24, 0.75, 0.75, 1.05)
      p.rect(x, y, 19, h + 7, '#070707', 2)
    })
    return this.make((B) =>
      B.with(COVER, () =>
        B.move(x, y - h / 2, 0, () => {
          B.turn('x', 3, () => {
            B.move(0, (h - 6) / 2, 0, () => B.slab(14.5, h - 6, 13, 1.4))
            for (const s of [-1, 1]) B.move(s * 5.6, h - 4, 0, () => B.slab(3.3, 7, 12, 0.8))
          })
          B.with(S.darkMetal, () => B.rod([-9, 0.5, 4], [9, 0.5, 4], 1.7, 1.7, 6))
        }),
      ),
    )
  }

  /** The other kind, open down the middle so that the switch shows through. */
  frameGuard(x, y, pos) {
    this.sw(x, y + 3, pos)
    this.art((p) => p.rect(x, y, 22, 44, '#070707', 2))
    return this.make((B) =>
      B.with(COVER, () =>
        B.move(x, y, 0, () => {
          for (const s of [-1, 1]) B.move(s * 8, 0, 0, () => B.slab(4, 40, 9, 0.8))
          for (const s of [-1, 1]) B.move(0, s * 17.5 - 1, 0.1, () => B.slab(17, 6, 9, 0.8))
        }),
      ),
    )
  }

  /** The end of a numbered wheel in a slot; `value` is what is under the pointer. */
  thumb(x, y, value, o = {}) {
    const w = o.w ?? 46
    const h = 13
    this.art((p) => {
      p.shade(x, y, w * 0.7, 0.6, 1, 0.5)
      p.rect(x, y, w + 4, h + 4, '#040404', 1)
      p.path([[x - 2.6, y + h / 2 + 7.4], [x + 2.6, y + h / 2 + 7.4], [x, y + h / 2 + 3]], INK)
    })
    return this.make((B) => {
      const rim = this.kit.A.piece(w, h, (p) => {
        p.fill('#0c0d0d')
        for (let i = -2; i <= 2; i++) {
          const cx = i * (w / 5)
          p.rect(cx, 0, w / 5 - 1.8, h, '#b9bdb9')
          const v = value == null ? null : value + i
          if (v != null && v >= 0 && v <= 14) p.text(v, cx, 0, 6.4, '#17191a', 'center', 700)
        }
      }, this.o.density)
      const [u0, v0, u1, v1] = rim.rect
      // Lies down like the edge of a wheel: highest under the pointer.
      B.with(S.print, () =>
        B.move(x, y, 0, () =>
          B.skin(6, 1, (u, v) => {
            const a = (u - 0.5) * 2 * 0.72
            return [(Math.sin(a) / Math.sin(0.72)) * (w / 2), (v - 0.5) * h, 0.4 + ((Math.cos(a) - Math.cos(0.72)) / (1 - Math.cos(0.72))) * 6]
          }, { uvs: (u, v) => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v] }),
        ),
      )
      B.with(S.rubber, () => {
        for (const s of [-1, 1]) B.move(x, y + s * (h / 2 + 0.6), 0, () => B.slab(w * 0.94, 1.1, 3.4, 0.3))
      })
    })
  }

  /** A selector with a bar across it to turn it by. `at` is clockwise from twelve. */
  rotary(x, y, r, at, o = {}) {
    const st = o.style ?? S.knob
    const h = o.h ?? r * 0.95
    this.art((p) => p.shade(x, y, r * 1.6, 0.7))
    return this.make((B) =>
      B.move(x, y, 0, () => {
        B.with(st, () => B.lathe([[r, 0], [r, h * 0.28], [r * 0.8, h * 0.36], [r * 0.74, h * 0.6], [0, h * 0.62]], 12, (k) => (k === 1 ? 0.6 : 0)))
        B.turn('z', -at, () => {
          B.with(st, () => B.move(0, r * 0.08, h * 0.4, () => B.slab(r * 0.52, r * 1.8, h * 0.85, 1)))
          B.with(S.needle, () => B.card(0, r * 0.55, h * 1.25 + 0.12, 1.3, r * 0.75))
        })
      }),
    )
  }

  /** A round knob you roll between finger and thumb. */
  pot(x, y, r, at, o = {}) {
    const h = o.h ?? r * 1.3
    this.art((p) => p.shade(x, y, r * 1.7, 0.65))
    return this.make((B) =>
      B.move(x, y, 0, () => {
        B.with(o.style ?? S.knob, () => B.lathe([[r, 0], [r * 0.93, h * 0.85], [r * 0.8, h], [0, h]], 10, (k) => (k === 1 ? 0.6 : 0)))
        if (o.top) B.with(o.top, () => B.disc(r * 0.72, h + 0.1, null, 10))
        B.turn('z', -at, () => B.with(o.top ? S.rubber : S.needle, () => B.card(0, r * 0.42, h + 0.25, 1.2, r * 0.72)))
      }),
    )
  }

  /** A plain press-button in a collar. */
  press(x, y, r = 5, style = S.darkMetal) {
    return this.art((p) => {
      p.shade(x, y, r * 2, 0.7)
      p.circle(x, y, r * 1.45, '#050505')
    }).make((B) =>
      B.move(x, y, 0, () => {
        B.with(S.darkMetal, () => B.lathe([[r * 1.35, 0], [r * 1.35, 1.6], [r, 1.6]], 9))
        B.with(style, () => B.lathe([[r * 0.86, 0], [r * 0.86, 3.4], [0, 4]], 9))
      }),
    )
  }

  /** A block with a waist, pushed one way or the other: rudder trim. */
  waist(x, y, w, h) {
    this.art((p) => p.shade(x, y, w, 0.7))
    return this.make((B) =>
      B.with(IVORY, () => {
        for (const s of [-1, 1])
          B.move(x + (s * w) / 4, y, 0, () => B.turn('y', -s * 13, () => B.slab(w / 2, h, 10, 0.9)))
        B.with(S.rubber, () => {
          B.move(x, y, 9.4, () => B.card(0, 0, 0, 0.9, h * 0.8))
          for (const s of [-1, 1]) B.move(x + s * w * 0.24, y, 10.7, () => B.turn('y', -s * 13, () => B.poly([[-s * 3, -2.2, 0.05], [-s * 3, 2.2, 0.05], [s * 3.4, 0, 0.05]], [0, 0, 1])))
        })
      }),
    )
  }

  /**
   * A block of legends that light, `w` by `h` about (x, y): each cell is
   * [x, y, w, h, words, ink, lamp]. The dark ones and the lit ones are the same
   * piece of print, so that when it is out a lamp cannot be told from its
   * neighbours.
   */
  legends(x, y, w, h, mm, cells, gain = 22) {
    const sheet = this.kit.A.piece(w, h, (p) => {
      p.fill('#050606')
      for (const [cx, cy, cw, ch, t, ink] of cells) {
        const off = `#${new THREE.Color(ink).multiplyScalar(0.11).getHexString()}`
        // One line whatever it says, so the long ones are set narrow.
        const cap = t.length > 9 ? mm * 0.88 : mm
        const squeeze = Math.min(0.86, (cw - 2.6) / (t.length * cap * 0.84 || 1))
        p.rect(cx, cy, cw, ch, '#060707', 0.6)
        p.frame(cx, cy, cw, ch, '#1f2223', 0.5, 0.6)
        p.text(t, cx, cy, cap, off, 'center', 700, squeeze)
      }
    }, this.o.density, x, y)
    return this.make((B, L) => {
      B.with(S.print, () => B.card(x, y, 0.3, w, h, sheet.rect))
      for (const [cx, cy, cw, ch, , , lamp] of cells) {
        if (!lamp) continue
        // Inside the frame, or the frame lights up as well.
        const [a, b] = [cw - 2.4, ch - 2.4]
        const rect = [...sheet.uv(cx - a / 2, cy - b / 2), ...sheet.uv(cx + a / 2, cy + b / 2)]
        L.live(LIVE.LAMP, lamp, gain, [0, 0, 0], false, () => L.with(S.print, () => L.card(cx, cy, 0.55, a, b, rect)))
      }
    })
  }

  /** Something that is simply on. */
  glow(x, y, w, h, art, gain = 9) {
    return this.make((_B, L) => {
      const cap = this.kit.A.piece(w, h, art, this.o.density)
      L.live(LIVE.LAMP, ID.L_SCREEN, gain, [0, 0, 0], false, () => L.with(S.face, () => L.card(x, y, 0.5, w, h, cap.rect)))
    })
  }
}

/** Letters one under another, the way a narrow strip has to be labelled. */
const down = (s) => s.split('').join('\n')

/** Black-and-something bars along a line. */
function bars(p, x0, y0, x1, y1, w, color) {
  const l = Math.hypot(x1 - x0, y1 - y0)
  const [tx, ty] = [(x1 - x0) / l, (y1 - y0) / l]
  const [nx, ny] = [-ty * w * 0.5, tx * w * 0.5]
  const n = Math.round(l / (w * 1.9))
  const step = l / n
  for (let i = 0; i < n; i++) {
    const a = i * step
    const b = a + step * 0.62
    const q = (t, s) => [x0 + tx * (t + s * w * 0.28) + nx * s, y0 + ty * (t + s * w * 0.28) + ny * s]
    p.path([q(a, -1), q(b, -1), q(b, 1), q(a, 1)], color)
  }
}

/* ------------------------------------------------------------------ *
 *  Left                                                                *
 * ------------------------------------------------------------------ */

/** Depth of the inlet and throttle panel. The mode switch is placed off it. */
const INLET = 286

export function buildLeftConsole(kit) {
  deck(kit, -1)

  const out = new Column(kit, -1, -1)
  out.box(INLET, inletPanel)
  out.box(60, asymPanel)
  out.box(126, afcsPanel)
  out.box(64, icsPanel)
  out.box(60, volumePanel)
  const boot = out.y

  buildQuadrant(kit)

  const inn = new Column(kit, -1, 1)
  inn.gap(QUADRANT.len / K)
  inn.box(140, uhfPanel, { dzus: true })
  inn.box(88, tacanPanel)
  inn.box(56, ventPanel)
  inn.box(74, oxygenPanel, { w: 70, cx: 38, dzus: false })

  gValve(kit, boot)
  designator(kit)
  handPump(kit.B)
}

function inletPanel(P) {
  // The throttle switches sit as far aft as the order allows: with power on for
  // the approach, that is what brings them out from behind the grips.
  P.fix([56, 122], [-60, 64], [56, 64], [-60, -58], [56, -128])
  P.words([
    ['INLET RAMPS', -6, 129, 8],
    ['L', -34, 116], ['R', 22, 116],
    ['STOW', -6, 109, 5.6], ['AUTO', -6, 93, 5.6],
    ['ENG CRANK', -14, 68, 6], ['L', -34, 53, 6], ['R', 6, 53, 6],
    ['THROTTLE', -33, 15, 11],
    ['MODE', -35, 0, 9], ['TEMP', 32, 0, 7],
    ['AUTO', -22, -14, 8.6, 'left'], ['BOOST', -22, -28, 8.6, 'left'], ['MAN', -22, -42, 8.6, 'left'],
    ['HOT', 40, -16, 5.4, 'left'], ['NORM', 40, -28, 5.4, 'left'], ['COLD', 40, -40, 5.4, 'left'],
    ['BACK UP\nIGNITION', -34, -79, 5.8], ['ON', -22, -96, 5.8, 'left'], ['OFF', -22, -111, 5.8, 'left'],
    ['RUDDER TRIM', 32, -78, 6.2], ['L', 6, -100, 7], ['R', 58, -100, 7],
  ])
  P.art((p) => {
    const rail = (a, b, y) => p.path([[a, y - 4], [a + 5, y], [b - 5, y], [b, y - 4]], INK, 0.8)
    rail(-60, 32, 80)
    rail(-60, 56, 32)
    p.rect(-35, -28, 18, 38, '#050505', 1.5)
    p.frame(-35, -28, 18, 38, '#33383a', 0.7, 1.5)
    // Not a switch to brush with a sleeve, so it is fenced on three sides.
    bars(p, -61, -72, -61, -127, 5.5, '#c9ccc6')
    bars(p, -58, -127, -6, -127, 5.5, '#c9ccc6')
    bars(p, -4, -124, -4, -72, 5.5, '#c9ccc6')
  })
  P.sw(-34, 99, -1)
  P.sw(22, 99, -1)
  P.sw(-14, 53, 0, { across: true, k: 0.9 })
  P.sw(30, -28, 0, { cap: 'tab' })
  P.sw(-38, -104, -1)
  P.waist(32, -100, 30, 22)
}

function asymPanel(P) {
  P.cover(-50, 0, 34)
  P.words([
    ['ASYM\nLIMITER', -20, 16, 5.6], ['OFF', -28, 0, 5, 'left'], ['ON', -28, -14, 5, 'left'],
    ['ENG MODE SELECT', 30, 20, 5.8], ['L ENG', 16, 10, 4.8], ['R ENG', 46, 10, 4.8],
    ['SEC', 24, 1, 4.6, 'left'], ['PRI', 24, -11, 4.6, 'left'], ['SEC', 54, 1, 4.6, 'left'], ['PRI', 54, -11, 4.6, 'left'],
  ])
  P.art((p) => p.line(-1, 23, -1, -23, INK, 0.8))
  P.sw(15, -6, -1, { k: 0.85 })
  P.sw(45, -6, -1, { k: 0.85 })
}

function afcsPanel(P) {
  P.fix([-46, 52], [56, 50], [0, -54])
  P.words([
    ['AFCS', 6, 54, 8], ['STAB AUG', 0, 41, 9.5],
    ['PITCH', -44, 28, 8], ['ROLL', 0, 28, 8], ['YAW', 44, 28, 8],
    ['ON', -22, 18, 6.4], ['ON', 22, 18, 6.4], ['OFF', -22, 1, 6.4], ['OFF', 22, 1, 6.4],
    ['AUTOPILOT', 0, -14, 6.6],
    ['VEC/PCD', -44, -24, 4.8], ['OFF', -36, -35, 4.8, 'left'], ['ACL', -36, -46, 4.8, 'left'],
    ['ALT', -2, -24, 4.8, 'left'], ['OFF', -2, -35, 4.8, 'left'],
    ['HDG', 28, -24, 4.8, 'left'], ['OFF', 28, -35, 4.8, 'left'], ['GT', 28, -46, 4.8, 'left'],
    ['ENGAGE', 54, -23, 4.6], ['OFF', 54, -51, 4.6],
  ])
  P.art((p) => {
    for (const s of [-1, 1]) {
      p.line(s * 30, 41, s * 58, 41, INK, 0.7)
      p.line(s * 27, -14, s * 58, -14, INK, 0.7)
    }
  })
  for (const x of [-44, 0, 44]) P.sw(x, 9, 1, { live: ID.SW_SAS })
  P.sw(-46, -37, 0, { cap: 'tab', k: 0.9 })
  P.sw(-11, -37, 0, { cap: 'tab', k: 0.9 })
  P.sw(19, -37, 0, { cap: 'tab', k: 0.9 })
  P.sw(54, -37, -1, { k: 0.9 })
}

function icsPanel(P) {
  P.fix([-18, 24], [-16, -24], [36, -24])
  P.words([
    ['VOL', -38, 21, 5.4], ['B/U', -8, 23, 5], ['NORM', 11, 26, 5], ['EMER', 30, 23, 5],
    ['RADIO\nOVERRIDE', 50, 22, 4], ['HOT MIC', 40, -1, 4, 'right'], ['COLD MIC', 50, -23, 4.4], ['I\nC\nS', 65.5, 0, 4],
  ])
  P.art((p) => {
    p.arc(-40, 0, 17, -80, -30, INK, 0.8)
    for (const a of [-32, 0, 32]) p.ticks(11, 0, 14.5, 18, [a], (v) => v, INK, 0.9)
  })
  P.pot(-40, -3, 13, -60, { h: 9 })
  P.rotary(11, 0, 13, 0)
  P.sw(50, -2, -1, { k: 0.85, cap: 'bat' })
}

function volumePanel(P) {
  P.words([
    ['VOLUME', -14, 23, 6], ['ALR-67', -44, 14, 4.8], ['SW', -12, 14, 4.8], ['V/UHF 2', 20, 14, 4.8], ['TACAN\nCMD', 51, 18, 4.8],
  ])
  P.art((p) => {
    for (const x of [-44, -12, 20]) {
      p.arc(x, -7, 13.5, -48, 40, INK, 0.7)
      p.path([[x + 12.6, -0.6], [x + 6.6, 3.6], [x + 9.8, 6.6]], INK)
    }
    p.line(37, 24, 37, -24, INK, 0.8)
    // Which of the two of them has the TACAN.
    p.rect(51, -7, 20, 24, '#050505', 1)
    p.frame(51, -7, 20, 24, '#3a3f41', 0.9, 1)
  })
  for (const [x, a] of [[-44, 10], [-12, 0], [20, 25]]) P.pot(x, -7, 9.5, a, { top: S.metal })
  P.legends(51, -7, 18, 22, 5, [[51, -1.7, 17, 10, 'PLT', GREEN, ID.L_SCREEN], [51, -12.3, 17, 10, 'NFO', GREEN, 0]])
}

function uhfPanel(P) {
  P.fix([-54, 58], [60, 47], [-54, -18], [60, -18])
  P.words([
    [down('UHF'), -65, 2, 6], ['VOL', -48, 34, 5], ['SQL', -30, 57, 5], ['OFF', -30, 36, 4.6],
    ['READ', 58, 56, 4.4, 'right'], ['BRT', 55, 32, 4.6], ['TEST', 60, 12, 4.2],
    ['TONE', -20, 1, 5], ['LOAD', 34, 1, 5], ['CHAN SEL', 8, -9, 5],
    ['GUARD', -24, -20, 4.6, 'left'], ['MANUAL', -24, -28.5, 4.6, 'left'], ['PRESET', -24, -37, 4.6, 'left'],
    ['ADF', 38, -18, 4.6, 'right'], ['BOTH', 38, -26, 4.6, 'right'], ['MAIN', 38, -34, 4.6, 'right'], ['OFF', 41, -42, 4.6, 'right'],
  ])
  P.art((p) => {
    // The four switches under the window, each with a line to its own figures.
    for (const [a, b] of [[-32, -4], [-11, 5], [11, 15], [33, 27]]) p.path([[a + Math.sign(b - a) * 5, 21], [b, 32], [b - 4, 32], [b + 4, 32]], INK, 0.7)
    // Twenty preset channels, pencilled in or not.
    p.rect(0, -59, 116, 17, '#b9bfba', 1)
    for (let c = 0; c < 4; c++) {
      const x = -56 + c * 28.5
      for (let r = 0; r < 5; r++) {
        const y = -52.4 - r * 3.3
        p.text(String(c * 5 + r + 1).padStart(2, '0'), x + 3, y, 1.8, '#23282a')
        p.line(x, y - 1.65, x + 28, y - 1.65, '#6f7672', 0.25)
      }
      p.line(x + 6, -50.7, x + 6, -67.3, '#6f7672', 0.3)
    }
  })
  // The window: red figures behind a hood that stands off the panel.
  P.make((B) =>
    B.move(6, 47, 0, () =>
      B.with(S.black, () => {
        B.move(0, 9.5, 0, () => B.slab(66, 7, 8, 1))
        B.move(0, -9.5, 0, () => B.slab(66, 4, 8, 1))
        for (const s of [-1, 1]) B.move(s * 31, 0, 0, () => B.slab(4, 16, 8, 1))
      }),
    ),
  )
  P.glow(6, 47, 58, 15, (p) => {
    p.fill('#150405')
    p.text('264.000', 0, 0, 9, '#7d1c16', 'center', 700, 1)
  }, 11)
  P.pot(-48, 21, 7.5, -30, { top: S.metal })
  P.sw(-30, 46, 1, { cap: 'bare', k: 0.8 })
  P.press(60, 47, 3)
  P.pot(58, 22, 5, 20, { top: S.metal })
  for (const x of [-32, -11, 11, 33]) P.sw(x, 18, 0, { cap: 'bare', k: 0.7 })
  P.press(-20, -8, 3.2)
  P.press(34, -8, 3.2)
  P.rotary(-41, -28, 14, 90, { style: S.darkMetal })
  P.pot(8, -28, 11, 0, { top: S.metal, h: 11 })
  P.rotary(54, -31, 11, -62, { style: S.darkMetal })
}

function tacanPanel(P) {
  P.words([
    [down('TACAN'), -64, 0, 5.4], ['STATUS', -28, 37, 4.6], ['GO', -36, 20, 4], ['NO-GO', -20, 20, 4], ['CHAN', -28, 14, 4],
    ['BIT', 2, 37, 4.6], ['MODE', 23, 38, 4.4], ['INVERSE', 23, 31.5, 4], ['NORMAL', 23, 6, 4], ['Y', 23, -7, 4.6], ['X', 23, -34, 4.6],
    ['VOL', 55, 38, 4.4], ['OFF', 35, -16, 4], ['REC', 38, -5, 4], ['T/R', 50, 1.5, 4], ['A/A', 61.5, -5, 4], ['BCN', 65, -16, 3.8],
  ])
  P.art((p) => {
    // A cast plate under the channel selector, waisted like a violin.
    p.path([[-52, 9], [-46, 14], [-36, 10], [-20, 10], [-10, 14], [-4, 9], [-2, -6], [-2, -22], [-4, -38], [-10, -42], [-46, -42], [-52, -38], [-54, -22], [-54, -6]], '#25282a')
    for (const [a, b] of [[-48, 9], [-8, 9], [-48, -37], [-8, -37]]) p.circle(a, b, 2.4, '#6a6f70')
    p.rect(-28, 0, 9, 20, '#030303', 0.6)
    ;['0', '7', '3'].forEach((d, i) => p.text(d, -28, 6.2 - i * 6.2, 5, INK, 'center', 700))
    for (const x of [-36, -20]) p.circle(x, 28, 4.6, '#050505')
    p.circle(-36, 28, 3, '#14301c')
    p.circle(-20, 28, 3, '#3c1512')
    p.arc(55, 23, 11, -75, 0, INK, 0.7)
    for (const a of [-80, -42, 0, 42, 80]) p.ticks(50, -24, 14.5, 17.5, [a], (v) => v, INK, 0.8)
  })
  P.press(2, 25, 6.5)
  P.rotary(-28, -21, 11, 40, { h: 9 })
  P.sw(23, 19, -1, { cap: 'bare', k: 0.8 })
  P.sw(23, -20, -1, { cap: 'bare', k: 0.8 })
  P.pot(55, 22, 7.5, -30)
  P.rotary(50, -24, 13, 0)
}

function ventPanel(P) {
  P.fix([-40, 15], [58, 22])
  P.words([['VENT AIRFLOW', 14, 21, 6], ['HIGH', -23, 10, 4.6], ['LOW', 50, 10, 4.6]])
  P.thumb(14, -8, null, { w: 50 })
}

function oxygenPanel(P) {
  P.fix([10, -28])
  P.words([['OXYGEN', 40, 22, 6.4], ['ON', 54, 2, 5.4, 'left'], ['OFF', 54, -12, 5.4, 'left']])
  P.make((B) =>
    B.move(36, -5, 0, () => {
      B.with(S.darkMetal, () => B.lathe([[8, 0], [8, 2.4], [4, 2.4]], 10))
      // A knurled barrel you have to pull before it will turn off.
      B.turn('x', -17, () => {
        B.with(S.metal, () => B.lathe([[3, 1], [3, 9], [5.4, 9], [5.4, 24], [4.6, 25], [0, 25]], 9))
      })
    }),
  )
}

/** The g-suit's anti-g valve: a button on a black box, poking out of a canvas boot. */
function gValve({ B, A }, y) {
  const m = consoleMatrix(-1)
  const sheet = A.piece(46, 14, (p) => {
    p.fill('#75715d')
    p.text('G VALVE', 0, 0, 7, '#c9ccc6', 'center', 700)
  }, K * 950)
  const w = COLUMN - 0.006
  const l = 0.104
  B.at(m, () =>
    B.move(-COLUMN / 2, y * K - l / 2 - 0.002, 0, () => {
      B.with(CANVAS, () =>
        B.skin(9, 10, (u, v) => {
          const [a, b] = [u * 2 - 1, v * 2 - 1]
          const e = (1 - Math.abs(a) ** 6) * (1 - Math.abs(b) ** 6)
          const fold = Math.sin(a * 5 + b * 3.1) * 0.0022 + Math.sin(b * 7.3 - a * 2) * 0.0018
          return [(a * w) / 2, (b * l) / 2, e * (0.0165 + fold)]
        }),
      )
      B.move(-0.006, 0.014, 0.012, () => {
        B.with(S.black, () => B.slab(0.036, 0.034, 0.018, 0.0015))
        B.move(0.003, 0.001, 0.018, () => B.with(S.knob, () => B.lathe([[0.0115, 0], [0.0115, 0.0024], [0.0088, 0.003], [0.0088, 0.008], [0.0078, 0.009], [0, 0.0092]], 14)))
      })
      B.with(S.print, () => B.move(-0.002, -0.026, 0.0196, () => B.card(0, 0, 0, 0.032, 0.0098, sheet.rect)))
    }),
  )
}

/**
 * Target designate: up and down for the high and low search volumes, pushed
 * forward to say "that one". On the side wall, where the left hand finds it
 * without letting go of much.
 */
function designator({ B }) {
  B.move(-0.462, 0.722, -7.382, () => {
    B.with(CANVAS, () => B.skin(6, 8, (u, v) => {
      const [a, b] = [u * 2 - 1, v * 2 - 1]
      const e = (1 - Math.abs(a) ** 6) * (1 - Math.abs(b) ** 6)
      return [-0.014 + e * (0.044 + Math.sin(a * 4 + b * 3) * 0.002), a * 0.047, -b * 0.054]
    }, { flip: true }))
    B.move(0.027, 0.004, 0.004, () =>
      B.turn('y', 90, () => {
        B.with(S.black, () => B.lathe([[0.0125, 0], [0.0125, 0.003], [0.009, 0.003]], 10))
        B.with(IVORY, () => {
          for (const s of [-1, 1]) B.move(0, s * 0.0046, 0.002, () => B.turn('x', s * 14, () => B.slab(0.016, 0.0095, 0.011, 0.001)))
        })
      }),
    )
  })
}

/** By the left knee, for when both pumps are out and the brakes are not. */
function handPump(B) {
  B.with(S.darkMetal, () => {
    B.move(-0.273, 0.505, -7.4, () => B.box(0.016, 0.05, 0.05, 0.003))
    B.rod([-0.272, 0.505, -7.4], [-0.256, 0.505, -7.4], 0.009, 0.009, 9)
    B.rod([-0.261, 0.505, -7.4], [-0.261, 0.548, -7.235], 0.0055, 0.0055, 7)
  })
  B.with(S.rubber, () => B.rod([-0.261, 0.546, -7.242], [-0.261, 0.568, -7.158], 0.0095, 0.0105, 9))
}

/* ------------------------------------------------------------------ *
 *  The throttle quadrant                                               *
 * ------------------------------------------------------------------ */

/**
 * A black dome with three slots in it, turned about an axle inside the console.
 * Everything that runs in it - two throttles, the flap lever, the emergency
 * sweep handle - swings about that same axle, so its marks are angles, forward
 * of upright. Metres and degrees.
 */
export const QUADRANT = {
  len: 0.176,
  /** Radius of the dome, and how far its axle is under the plates. */
  r: 0.18,
  axle: 0.1525,
  /** Where each thing runs, across the quadrant from its middle. */
  lane: { flap: -0.0405, left: -0.0165, right: 0.0095, sweep: 0.0385 },
  off: -22.5, idle: -17, mil: 3, max: 20.5,
  flapUp: 16, flapDown: 2,
  sweepFwd: 20, sweepAft: -17,
}
const AXLE = [COLUMN / 2, -QUADRANT.len / 2, -QUADRANT.axle]

/** A place on the quadrant's axle, aircraft frame. */
export function onAxle(x) {
  return new THREE.Vector3(AXLE[0] + x, AXLE[1], AXLE[2]).applyMatrix4(consoleMatrix(-1))
}

/** Swing a lever to so many degrees forward of upright. */
export function swing(lever, deg) {
  lever.rotation.set(-deg * RAD, 0, -SIDE.rollDeg * RAD, 'ZXY')
}

function buildQuadrant({ B, A }) {
  const Q = QUADRANT
  const R = Q.r * 1000
  const W = COLUMN * 1000 - 1
  const half = Math.asin((Q.len / 2 - 0.004) / Q.r) / RAD
  const arc = 2 * half * RAD * R
  const L = Object.fromEntries(Object.entries(Q.lane).map(([k, v]) => [k, v * 1000]))
  const at = (deg) => deg * RAD * R
  const face = A.piece(W, arc, (p) => {
    p.fill('#121314')
    p.age(W, arc, 0.4)
    const slot = (x, a, b, w) => {
      p.shade(x, (at(a) + at(b)) / 2, 14, 0.6, 1, (at(b) - at(a)) / 26)
      p.rect(x, (at(a) + at(b)) / 2, w, at(b) - at(a), '#020202', 2)
      p.frame(x, (at(a) + at(b)) / 2, w + 1, at(b) - at(a) + 1, '#2b2e30', 0.5, 2.4)
    }
    // The flap lever's own slot, and the way round into the emergency ones.
    slot(L.flap, -20, 24, 6)
    slot(L.left, -26, 24, 7)
    slot(L.right, -26, 24, 7)
    slot(L.sweep, -25, 24, 9)
    const say = (s, x, deg, mm) => p.text(down(s), x, at(deg), mm, INK, 'center', 700, 1)
    const mark = (x, deg, w = 5) => p.line(x - w, at(deg), x + w, at(deg), INK, 0.6)
    const fx = (L.flap + L.left) / 2
    say('EMER', fx, 25.2, 1.9)
    p.text('UP', fx, at(20.4), 2.4, INK, 'center', 700)
    p.text('UP', fx, at(Q.flapUp + 1.7), 3.8, INK, 'center', 700)
    mark(fx, Q.flapUp)
    say('FLAP', fx, 9, 4)
    p.text('DN', fx, at(Q.flapDown + 1.7), 3.8, INK, 'center', 700)
    mark(fx, Q.flapDown)
    say('EMER', fx, -6, 2.6)
    p.text('DN', fx, at(-12), 2.6, INK, 'center', 700)
    for (const x of [(L.left + L.right) / 2, L.right + 11.5]) {
      say('MAX', x, Q.max - 1, 4)
      mark(x, Q.max - 5.4, 3)
      say('MIL', x, Q.mil, 4)
      mark(x, Q.mil - 4.4, 3)
      say('IDLE', x, Q.idle + 4.6, 3.6)
      mark(x, Q.idle, 3)
      p.text('OFF', x, at(Q.off), 3.4, INK, 'center', 700)
    }
  }, 0.95)
  const [u0, v0, u1, v1] = face.rect
  const place = consoleMatrix(-1).multiply(new THREE.Matrix4().makeTranslation(...AXLE))
  // x across, angle forward of upright, radius
  const P = (x, deg, r) => [x, Math.sin(deg * RAD) * r, Math.cos(deg * RAD) * r]
  B.at(place, () => {
    B.with(S.white, () =>
      B.skin(1, 14, (u, v) => P((u - 0.5) * W * 0.001, (v * 2 - 1) * half, Q.r), { uvs: (u, v) => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v] }),
    )
    B.with(S.black, () => {
      for (const s of [-1, 1])
        for (let i = 0; i < 14; i++) {
          const [a, b] = [(i / 7 - 1) * half, ((i + 1) / 7 - 1) * half]
          const x = s * W * 0.0005
          const foot = Q.axle - 0.002
          B.poly([[x, P(0, a, Q.r)[1], foot], [x, P(0, b, Q.r)[1], foot], P(x, b, Q.r), P(x, a, Q.r)], [s, 0, 0])
        }
    })
    // Friction for the throttles, low down on the outboard side.
    B.with(S.darkMetal, () => {
      B.rod([-0.0505, -0.02, 0.168], [-0.058, -0.02, 0.168], 0.0055, 0.0055, 8)
      B.rod([-0.0565, -0.02, 0.168], [-0.0565, -0.05, 0.172], 0.0026, 0.0026, 6)
    })
    B.with(S.knob, () => B.rod([-0.0565, -0.046, 0.1715], [-0.0565, -0.056, 0.1728], 0.0042, 0.0042, 8))
    sweepGuard(B, A, P)
  })
}

/** The clear cover over the emergency sweep handle: its frame, and the scale along it. */
function sweepGuard(B, A, P) {
  const Q = QUADRANT
  const x = Q.lane.sweep
  const r = Q.r + 0.021
  const span = 25
  const deg = (d) => Q.sweepFwd + ((d - 20) / 48) * (Q.sweepAft - Q.sweepFwd)
  const len = 2 * span * RAD * r * 1000
  const strip = A.piece(8, len, (p) => {
    p.fill('#66727c')
    p.age(8, len, 0.4)
    const mark = (d, s = d) => {
      const y = deg(d) * RAD * r * 1000
      p.text(s, 0, y, 3.4, '#0e1011', 'center', 700)
    }
    mark(20)
    mark(55)
    mark(68)
    p.text(down('WING SWEEP'), 0, (deg(38) * RAD) * r * 1000, 3, '#0e1011', 'center', 700, 1)
  }, 0.95)
  const [u0, v0, u1, v1] = strip.rect
  B.with(S.print, () => {
    B.skin(1, 10, (u, v) => P(x - 0.0145 + u * 0.008, (v * 2 - 1) * span, r), { uvs: (u, v) => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v] })
  })
  const bar = (a, w, top, low) => {
    const path = Array.from({ length: 9 }, (_, i) => P(a, (i / 4 - 1) * span, top))
    B.sweep(path, [[-w, -low], [w, -low], [w, 0], [-w, 0]], { ups: (_t, p) => [0, p.y, p.z], caps: false })
  }
  B.with({ ...S.greyLight, c: [0.12, 0.15, 0.18] }, () => {
    bar(x - 0.0105, 0.004, r - 0.0004, 0.0026)
    bar(x + 0.0105, 0.0018, r - 0.0004, 0.0026)
    for (const s of [-1, 1]) {
      const [, a, b] = P(0, s * (span - 1), r)
      B.move(x - 0.001, a, b - 0.012, () => B.box(0.026, 0.005, 0.026, 0.001))
    }
  })
}

/** Outline of a grip seen from the pilot's side: tall, leaning forward, heavier at the heel. */
const GRIP_SECTION = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const up = Math.sign(s) * Math.abs(s) ** 0.85 * 0.029
  return [Math.sign(c) * Math.abs(c) ** 0.85 * (0.0165 - 0.09 * up) - up * 0.42, up]
})

/** Where the middle of a grip is, from the axle: up, and aft of its own arm. */
const HAND = { y: 0.237, z: 0.007 }

/**
 * One throttle about the quadrant's axle: `s` is -1 for the left engine. Two
 * castings side by side that the hand lies across, both reaching outboard from
 * arms that come up out of their slots.
 */
export function buildThrottle(G, s, A) {
  const [x0, x1] = s > 0 ? [-0.029, 0.013] : [-0.047, -0.004]
  const mid = HAND.y
  // The left arm has to duck under the right grip to reach its own.
  const arm = s > 0
    ? [[0, 0.158, 0], [0, 0.19, 0.001], [0.007, 0.213, 0.004], [0.008, 0.232, HAND.z]]
    : [[0, 0.158, 0], [0, 0.184, 0.001], [-0.009, 0.195, 0.003], [-0.0125, 0.218, HAND.z]]
  G.with(S.metal, () => G.sweep(arm, [[-0.0058, -0.0026], [0.0058, -0.0026], [0.0058, 0.0026], [-0.0058, 0.0026]], { up: [1, 0, 0], wear: () => 0.3 }))
  const path = [x0, x0 + 0.003, x0 + 0.009, (x0 + x1) / 2, x1 - 0.002, x1].map((x) => [x, mid, HAND.z])
  const scale = [0.72, 0.93, 1, 1.02, 1.0, 0.95]
  G.with(GRIP, () => G.sweep(path, GRIP_SECTION, { up: [0, 1, 0], scale: (t) => scale[Math.round(t * 5)], wear: () => 0 }))
  // Under the fingertips, on the forward side: PLM on the right, CAGE/SEAM on the left.
  G.with(S.rubber, () => {
    const x = s > 0 ? -0.004 : -0.02
    G.rod([x, mid - 0.004, HAND.z - 0.016], [x, mid - 0.006, HAND.z - 0.0245], 0.0062, 0.0055, 9)
  })
  if (s < 0) {
    // Exterior lights master, on the end by the little finger.
    G.with(S.darkMetal, () => G.rod([x0 + 0.001, mid + 0.014, HAND.z - 0.006], [x0 - 0.004, mid + 0.014, HAND.z - 0.006], 0.0052, 0.0046, 7))
    G.with(S.metal, () => G.rod([x0 - 0.003, mid + 0.014, HAND.z - 0.006], [x0 - 0.013, mid + 0.017, HAND.z - 0.006], 0.0014, 0.0021, 6))
    return
  }
  // The thumb's side: radio, speed brake and wing sweep, top to bottom.
  const card = A.piece(44, 62, (p) => {
    p.fill('#a5a8a4')
    const ink = '#15181a'
    p.text('BOTH', 9, 27, 2.1, ink)
    p.text('ICS', 0.5, 19, 2.1, ink)
    p.text('EXT', -7, 9, 2.8, ink, 'center', 700)
    p.text('RET', 11.5, 7, 2.8, ink, 'center', 700)
    p.text('AUTO', -16.4, -11, 2, ink, 'center', 700)
    p.text('FWD', 0, -7.4, 2, ink, 'center', 700)
    p.text('BOMB', 5.6, -20, 2, ink, 'center', 700)
  }, 1.3)
  const [u0, v0, u1, v1] = card.rect
  const X = x1 + 0.0002
  G.with(S.print, () =>
    G.poly(GRIP_SECTION.map(([a, b]) => [X, mid + b * 0.93, HAND.z + a * 0.93]), [1, 0, 0], 0,
      GRIP_SECTION.map(([a, b]) => [u0 + (u1 - u0) * (0.5 - (a * 930) / 44), v0 + (v1 - v0) * (0.5 + (b * 930) / 62)])),
  )
  const stud = (up, r, h) =>
    G.move(X, mid + up, HAND.z - up * 0.42, () =>
      G.turn('y', 90, () => G.with(S.rubber, () => G.lathe([[r, 0], [r * 0.95, h * 0.45], [r * 0.6, h * 0.8], [0, h]], 12))))
  stud(0.0185, 0.0062, 0.007)
  stud(-0.0145, 0.0098, 0.0085)
  G.with(IVORY, () => {
    // Two walls for the speed brake slide to run between.
    for (const k of [-1, 1]) G.move(X + 0.0022, mid + 0.0035 + k * 0.0066, HAND.z - 0.0018, () => G.box(0.0055, 0.0018, 0.019, 0.0005))
  })
}

/** Where the speed brake's thumb slide sits on the right grip. */
export const SLIDE = [0.0162, HAND.y + 0.0035, HAND.z - 0.0018]
export function buildSpeedbrakeSlide(G) {
  G.with(S.black, () => {
    G.box(0.005, 0.0105, 0.0095, 0.0008)
    for (let i = -2; i <= 2; i++) G.move(0.0028, 0, i * 0.0019, () => G.box(0.0014, 0.0098, 0.0009, 0.0002))
  })
}

/** FLAP, in letters you could not miss, on a paddle that is one. */
export function buildFlapLever(G, A) {
  const w = 0.03
  const l = 0.038
  const c = [-0.0375, 0.196]
  G.with(S.darkMetal, () =>
    G.sweep([[0, 0.166, 0], [-0.0015, 0.185, 0], [-0.01, 0.194, 0], [c[0] + w / 2 + 0.001, c[1], 0]], [[-0.004, -0.0018], [0.004, -0.0018], [0.004, 0.0018], [-0.004, 0.0018]], { up: [0, 1, 0.01] }),
  )
  const top = A.piece(30, 40, (p) => {
    p.fill('#bfc0b6')
    p.age(30, 40, 0.5)
    'FLAP'.split('').forEach((t, i) => p.text(t, 0, 14.4 - i * 9.6, 7.8, '#191b1c', 'center', 700, 1.15))
  }, 1)
  const [u0, v0, u1, v1] = top.rect
  const y = (t) => c[1] + 0.0045 - (t * 2 - 1) ** 2 * 0.0028
  G.with(S.print, () =>
    G.skin(1, 4, (u, v) => [c[0] + (u - 0.5) * w, y(v), (0.5 - v) * l], { uvs: (u, v) => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v] }),
  )
  G.with(IVORY, () => G.move(c[0], c[1] - 0.0026, 0, () => G.box(w - 0.0004, 0.0092, l - 0.0004, 0.0018)))
}

/** The emergency sweep handle, folded down under its cover and going along for the ride. */
export function buildSweepLever(G) {
  G.with(S.metal, () => G.rod([0, 0.165, 0], [0, 0.19, 0], 0.0036, 0.0036, 6))
  for (let i = 0; i < 4; i++)
    G.with(i % 2 ? S.black : S.yellow, () => G.move(0, 0.1905, -0.0105 + i * 0.007, () => G.box(0.0125, 0.0085, 0.0068, 0.0012)))
}

/** The bat of the THROTTLE MODE switch, about the point it tilts on. */
export function buildThrottleMode(G) {
  G.with(S.darkMetal, () => G.rod([0, 0, 0], [0, 0.007, 0], 0.0022, 0.0022, 7))
  G.with(IVORY, () => {
    G.rod([0, 0.006, 0], [0, 0.0165, 0], 0.0028, 0.0042, 9)
    G.rod([0, 0.0165, 0], [0, 0.0185, 0], 0.0042, 0.003, 9)
  })
}
/** AUTO is forward, BOOST is the middle, and MAN is for when neither works. */
export const THROTTLE_MODE = {
  at: () => new THREE.Vector3(-COLUMN / 2 - 35 * K, (-INLET / 2 - 28) * K, RAIL + 5 * K).applyMatrix4(consoleMatrix(-1)),
  auto: -0.46,
  boost: 0,
}

/* ------------------------------------------------------------------ *
 *  Right                                                               *
 * ------------------------------------------------------------------ */

/**
 * The caution-advisory panel, column by column and top to bottom. Amber is a
 * caution, green an advisory; a blank is a blank in the aeroplane too.
 */
const LEGENDS = [
  [['PITCH STAB 1', ID.L_SASP], ['PITCH STAB 2', ID.L_SASP], ['FLAP', ID.L_FLAP], ['HZ TAIL AUTH'], ['L INLET'], ['L RAMPS'], ['L GEN'],
    ['L OIL HOT'], ['L FUEL PRESS'], null, ['TRANS/RECT', 0, 1], ['INTEG TRIM', 0, 1], ['ENG FIRE EXT', 0, 1]],
  [['ROLL STAB 1', ID.L_SASR], ['ROLL STAB 2', ID.L_SASR], null, ['RUDDER AUTH'], ['R INLET'], ['R RAMPS'], ['R GEN'],
    ['R OIL HOT'], ['R FUEL PRESS'], ['WING SWEEP', 0, 1], ['MACH TRIM', 0, 1], null, ['AUX FIRE EXT', 0, 1]],
  [['YAW STAB OP', ID.L_SASY], ['YAW STAB OUT', ID.L_SASY], ['SPOILERS'], ['AUTO PILOT'], ['OIL PRESS'], ['L ENG SEC'], ['CANOPY'],
    ['CADC'], ['L FUEL LOW'], ['RATS', ID.L_RATS, 1], ['WSHLD HOT', 0, 1], ['AHRS', 0, 1], null],
  [['EMERG JETT'], ['LADDER'], ['START VALVE'], ['INLET ICE'], ['BLEED DUCT'], ['R ENG SEC'], ['BINGO'],
    ['HYD PRESS'], ['R FUEL LOW'], null, ['LAUNCH BAR', 0, 1], null, null],
]

export function buildRightConsole(kit) {
  deck(kit, 1)

  const inn = new Column(kit, 1, -1)
  inn.box(64, spoilerPanel)
  inn.box(166, cautionPanel)
  inn.box(62, generatorPanel)
  inn.box(126, airPanel)
  inn.box(64, externalPanel)
  inn.box(60, transferPanel)

  const out = new Column(kit, 1, 1)
  out.box(80, oxygenQuantity)
  out.box(66, compassPanel)
  out.box(56, arraPanel)
  out.box(184, lightPanel)
  out.box(86, testPanel)
  out.box(58, cameraPanel)
  out.box(52, recorderPanel)
  out.gap(4)
  out.box(66, defogPlacard, { dzus: false, t: 1.5 })

  canopyHandle(kit)
}

function spoilerPanel(P) {
  P.fix([-52, 25], [-52, -18], [4, -26], [58, 15])
  P.words([
    ['SPOILER FLR ORIDE', -8, 24, 6.4],
    ['INBD', -40, 12, 5], ['ORIDE', -40, 0, 5], ['NORM', -40, -16, 5],
    ['OUTBD', 14, 12, 5], ['ORIDE', 14, 0, 5], ['NORM', 14, -16, 5],
  ])
  P.cover(-14, -5, 36)
  P.cover(42, -5, 36)
}

function cautionPanel(P) {
  const [w, h] = [29, 10.6]
  P.art((p) => {
    for (const s of [-1, 1]) p.text(down('TO RELAMP DEPRESS MODULE LIFT LATCH'), s * 65.4, -3, 2.1, DIM, 'center', 600, 1)
  })
  // Four modules above and four below, with a gap where they lift apart.
  P.legends(0, 0, 123, 151, 5, LEGENDS.flatMap((rows, c) =>
    rows.map((r, i) => {
      const [t, lamp, green] = r ?? ['']
      return [(c - 1.5) * 30.4, 70 - i * 11.55 - (i > 6 ? 1.6 : 0), w, h, t, green ? GREEN : AMBER, lamp]
    }),
  ))
  P.frame(0, 0, 123, 151, { w: 2, h: 3.4, r: 1.5 })
}

function generatorPanel(P) {
  P.fix([-56, 22], [22, 24], [6, -23])
  P.words([
    ['MASTER GEN', -18, 24, 6.4], ['L', -46, 14, 5], ['R', -8, 14, 5],
    ['NORM', -27, 7, 5], ['OFF/\nRESET', -27, -6, 4.6], ['TEST', -27, -20, 5],
    ['EMERG', 27, 15, 5.6], ['NORM', 21, 2, 4.8, 'left'], ['OFF/\nRESET', 21, -14, 4.4, 'left'],
  ])
  P.art((p) => {
    p.line(-46, 7, -37, 7, INK, 0.6)
    p.line(-17, 7, -8, 7, INK, 0.6)
    p.line(-46, -20, -36, -20, INK, 0.6)
    p.line(-18, -20, -8, -20, INK, 0.6)
    bars(p, 14, 8.6, 40, 8.6, 4, HAZARD)
    bars(p, 15, 4, 15, -25, 4, HAZARD)
  })
  P.sw(-47, -5, 1)
  P.sw(-8, -5, 1)
  P.frameGuard(52, -2, 1)
}

function airPanel(P) {
  P.fix([-54, 50], [59, 32], [59, -34], [-54, -44])
  P.words([
    ['AIR CONDITION', -20, 52, 6], ['AIR SOURCE', 38, 52, 5.6],
    ['TEMP', -57, 38, 4.8], ['CABIN\nPRESS', -30, 38, 4.8], ['RAM\nAIR', -1, 38, 4.8],
    ['MAN', -65, 27, 3.8], ['AUTO', -65, 17, 3.8], ['DUMP', -39, 26, 4], ['NORM', -39, 13, 4], ['INCR', -11, 27, 4], ['DECR', -11, 9, 4],
    ['TEMP', -24, -14, 5.4], ['COOL', -46, -20, 4.6], ['WARM', -2, -20, 4.6],
    ['RAM', 28, 38, 4.6, 'right'], ['L ENG', 28, 17, 4.6, 'right'], ['R ENG', 28, -4, 4.6, 'right'], ['BOTH\nENG', 28, -25, 4.4, 'right'], ['OFF', 28, -46, 4.6, 'right'],
  ])
  P.sw(-54, 21, -1, { k: 0.85 })
  P.sw(-27, 19, -1, { k: 0.85 })
  P.sw(2, 18, 0, { k: 0.85, cap: 'tab' })
  P.thumb(-24, -36, 6)
  // One of five. The one that is in is the one standing on its corner.
  for (let i = 0; i < 5; i++) {
    const [x, y] = [42, 38 - i * 21]
    P.art((p) => p.shade(x, y, 15, 0.6))
    P.make((B) =>
      B.move(x, y, 0, () => {
        B.turn('z', i === 3 ? 45 : 0, () => B.with(IVORY, () => B.slab(17.5, 17.5, i === 3 ? 4.6 : 6.6, 2)))
        B.with({ ...S.metal, rough: 0.3 }, () => B.disc(7, i === 3 ? 4.7 : 6.7, null, 14))
      }),
    )
  }
}

function externalPanel(P) {
  P.fix([-52, 22], [-52, -24], [58, 24], [58, -24])
  P.words([
    ['EXT ENVIRONMENT', -2, 25, 5.8], ['WIND SHIELD', -32, 14, 5], ['AIR', -44, 2, 5], ['OFF', -44, -14, 5],
    ['ENG/PROBE\nANTI-ICE', 30, 14, 4.8], ['ORIDE/ON', 18, 1, 4.4, 'right'], ['AUTO/OFF', 18, -9, 4.4, 'right'], ['OFF/OFF', 18, -19, 4.4, 'right'],
  ])
  P.sw(-26, -6, -1)
  P.sw(30, -9, 0, { cap: 'tab' })
}

function transferPanel(P) {
  P.fix([46, 20], [46, -20])
  P.words([['HYD\nTRANSFER\nPUMP', -44, 16, 4.8], ['SHUTOFF', -39, -2, 4.6], ['NORMAL', -39, -18, 4.6]])
  P.cover(-10, -2, 38)
  P.art((p) => p.line(4, 28, 4, -28, '#000', 1.2))
}

/** Half full, which is a morning's flying. */
const OXYGEN_L = 10
function oxygenQuantity(P) {
  const [x, y, r] = [-20, 0, 27]
  const a = (v) => -90 + v * 9
  P.fix([28, 28], [28, -28])
  P.dial(x, y, r, (p) => {
    const all = Array.from({ length: 21 }, (_, i) => i)
    p.ticks(0, 0, r - 4, r - 1, all, a, INK, 0.7)
    p.ticks(0, 0, r - 6.4, r - 1, [0, 4, 8, 12, 16, 20], a, INK, 1.4)
    p.numbers(0, 0, r - 10.6, [0, 4, 8, 12, 16, 20], a, 4.6)
    p.text('LITERS', 0, -7, 3)
    p.text('LIQUID OXYGEN', 0, -12, 3)
    // The flag is only there when the power is not.
    p.rect(0, -18, 12, 5.4, '#030303', 0.4)
  }, { w: 4, h: 6, screws: false })
  P.make((B) => {
    B.move(x, y, 2, () => {
      B.turn('z', -a(OXYGEN_L), () => B.with(S.needle, () => B.poly([[-1.5, 0, 0], [1.5, 0, 0], [1.5, r - 9, 0], [0, r - 5.5, 0], [-1.5, r - 9, 0]], [0, 0, 1])))
      B.with(S.black, () => B.lathe([[3.6, -1], [3.6, 1], [0, 1.4]], 10))
    })
  })
}

function compassPanel(P) {
  P.fix([-53, 12], [32, -22])
  P.words([
    [down('COMP'), -65.5, 0, 4], ['HDG', -47, 13, 4.8], ['PUSH', -47, -26, 4.8], ['SLAVED', 0, 13, 5], [down('COMP'), -20, -8, 4], [down('DG'), 20, -8, 4],
    ['N', 32, 24, 5], ['S', 54, 24, 5], ['LAT', 43, -26, 5],
  ])
  P.art((p) => {
    p.text('SYNC', -15, 23.5, 3.8, INK, 'center', 700, 0.92, 38)
    p.text('IND', 15, 23.5, 3.8, INK, 'center', 700, 0.92, -38)
    // The needle is on the null, so gyro and flux valve agree.
    p.rect(0, 24, 18, 9, '#8d938f', 4)
    p.line(0, 20, 0, 28, '#111', 1)
    p.path([[-59, 5], [-57, 9], [-54, 11]], INK, 0.7)
    p.path([[-35, 5], [-37, 9], [-40, 11]], INK, 0.7)
    p.text('-', -61, 1, 5)
    p.text('+', -33, 1, 5)
    // Latitude is on a card under the knob, read against the arrow.
    p.path([[41, 17], [45, 17], [43, 13.6]], INK)
    p.circle(43, -5, 18, '#0a0b0b')
    p.ticks(43, -5, 14, 17.4, Array.from({ length: 13 }, (_, i) => (i - 6) * 10), (v) => v, INK, 0.6)
    ;[10, 20, 30, 40, 50].forEach((v, i) => p.text(v, 43 + Math.sin((i - 2) * 0.56) * 11.6, -5 + Math.cos((i - 2) * 0.56) * 11.6, 3))
  })
  P.pot(-47, -7, 9.5, 0, { top: S.metal })
  P.rotary(0, -8, 14, 0, { style: { ...S.greyLight, kind: KIND.PLASTIC } })
  P.pot(43, -8, 8, 20, { top: S.metal })
  P.sw(43, 24, -1, { cap: 'bare', across: true, k: 0.65 })
}

function arraPanel(P) {
  P.words([
    [down('ARA'), -65, 12, 3.6], [down('63'), -65, -12, 3.6], [down('CONTROL'), -58, 0, 3.6], [down('CHANNEL'), 4, 0, 4],
    ['BIT', 20, 17, 5], ['PRESS', 20, -17, 4.8], ['POWER', 44, 23, 5], ['ON', 44, 14, 4.8], ['OFF', 44, -17, 4.8],
  ])
  P.art((p) => {
    const at = (c) => 180 + 9 + (c - 1) * 18
    p.ticks(-27, 0, 11.5, 15.5, Array.from({ length: 20 }, (_, i) => i + 1), at, INK, 0.8)
    p.numbers(-27, 0, 20.4, Array.from({ length: 10 }, (_, i) => i * 2 + 1), at, 4)
    p.path([[-12, 25], [4, 25]], INK, 0.7)
    p.path([[-12, -25], [4, -25]], INK, 0.7)
    p.circle(61, 0, 4.4, '#040404')
  })
  // Channel 11, as the ship is.
  P.rotary(-27, 0, 9.5, 9, { h: 9 })
  P.press(20, 0, 5)
  P.sw(44, -1, 1)
  P.glow(61, 0, 5, 5, (p) => {
    p.fill('#040404')
    p.circle(0, 0, 2.3, '#1d6b35')
  }, 12)
}

function lightPanel(P) {
  P.fix([-52, 82], [-52, -18], [-50, -82], [48, 82], [54, -82])
  P.words([
    ['MASTER LIGHT', 0, 84, 6.6],
    ['POSITION', -44, 72, 5], ['WING', -44, 63, 5], ['BRT', -56, 54, 4.2], ['OFF', -56, 45, 4.2], ['DIM', -56, 36, 4.2],
    ['TAIL', -44, 25, 5], ['BRT', -56, 16, 4.2], ['OFF', -56, 7, 4.2], ['DIM', -56, -2, 4.2],
    ['FLASH', -53, -25, 4.2], ['STEADY', -53, -35, 4.2],
    ['ANTI\nCOLLISION', -44, -57, 4.8], ['ON', -56, -69, 4.2], ['OFF', -56, -78, 4.2],
    ['ACM', -1, 74, 4.8], ['INDEXER', -1, 40, 4.8], ['INSTRUMENT', -1, 6, 4.8], ['CONSOLE', -1, -28, 4.8], ['FORMATION', -1, -62, 4.8],
    ['HOOK BYPASS', 47, 66, 4.8], ['FIELD', 40, 57, 4.4, 'right'], ['CARRIER', 40, 46, 4.4, 'right'],
    ['TAXI', 48, 32, 5], ['ON', 36, 22, 4.4, 'right'], ['OFF', 36, 13, 4.4, 'right'],
    ['WHITE FLOOD', 47, -8, 4.8], ['BRT', 37, -17, 4.2, 'right'], ['OFF', 37, -26, 4.2, 'right'], ['DIM', 37, -35, 4.2, 'right'],
    ['RED FLOOD', 47, -50, 4.8], ['BRT', 37, -59, 4.2, 'right'], ['MED', 37, -68, 4.2, 'right'], ['DIM', 37, -77, 4.2, 'right'],
  ])
  P.art((p) => {
    p.path([[-27, 78], [-27, -45], [-66, -45]], INK, 0.9)
    for (const y of [74, 40, 6, -28, -62]) p.text('BRT', 17, y - 7.5, 3.6)
  })
  // By day: wheels right down so that the lamps they dim come on full, except
  // the indexer's, which has the sun to compete with.
  ;[[74, 0], [40, 14], [6, 0], [-28, 0], [-62, 0]].forEach(([y, v]) => P.thumb(-1, y - 16, v, { w: 44 }))
  P.sw(-41, 45, 0, { cap: 'tab', k: 0.9 })
  P.sw(-41, 7, 0, { cap: 'tab', k: 0.9 })
  P.sw(-37, -31, -1, { k: 0.85 })
  P.sw(-41, -74, 1, { k: 0.9 })
  P.sw(50, 50, -1)
  P.sw(50, -26, 0)
  P.sw(50, -68, -1, { cap: 'tab' })
  // TAXI is a bar, so that a boot-sized glove can find it in the dark.
  P.art((p) => p.shade(50, 17, 15, 0.6)).make((B) =>
    B.move(50, 17, 0, () => {
      B.with(S.darkMetal, () => B.lathe([[6, 0], [6, 1.8], [3.4, 1.8]], 8))
      B.turn('x', 17, () =>
        B.with(IVORY, () => {
          B.lathe([[2.3, 1], [2.3, 13]], 6)
          B.move(3, 0, 12, () => B.slab(32, 7, 6, 1))
        }),
      )
    }),
  )
}

function testPanel(P) {
  P.fix([-54, 28], [-54, -32], [8, -36], [28, 34])
  // Pull to turn, push to test. The B has no use for the A's Mach lever stop.
  const stops = [
    ['OFF', 180], ['LTS', 210], ['FIRE DET/EXT', 240], ['INST', 270], ['OBC', 292], ['EMERG GEN', 318],
    ['WG SWP', 42], ['FLT GR DN', 68], ['FLT GR UP', 90], ['D/L RAD', 118], ['STICK SW', 146],
  ]
  P.words([
    ['MASTER TEST', -22, 36, 6], ['EMERG\nFLT HYD', 48, 31, 5], ['HIGH', 20, 6, 4.4, 'left'], ['LOW', 20, -8, 4.4, 'left'], ['AUTO\n(LOW)', 20, -25, 4.4, 'left'],
  ])
  P.art((p) => {
    const [x, y] = [-22, -11]
    for (const [t, d] of stops) {
      const [sn, cs] = [Math.sin(d * RAD), Math.cos(d * RAD)]
      p.line(x + sn * 14.5, y + cs * 14.5, x + sn * 17, y + cs * 17, INK, 0.7)
      p.text(t, x + sn * 19, y + cs * 21.5, 3.4, INK, sn > 0.2 ? 'left' : sn < -0.2 ? 'right' : 'center', 700, sn > 0.2 ? 0.66 : 0.8)
    }
    p.line(15, 38, 15, -38, INK, 0.8)
    p.rect(-22, 24, 60, 12, '#070808', 1)
    p.frame(-22, 24, 60, 12, '#4a4f50', 0.8, 1)
    p.line(-22, 30, -22, 18, '#4a4f50', 0.8)
  })
  P.legends(-22, 24, 57, 10, 5, [[-36.5, 24, 27, 9.4, 'GO', GREEN, 0], [-7.5, 24, 27, 9.4, 'NO GO', '#d13a2c', 0]])
  P.rotary(-22, -11, 13, 180)
  P.cover(53, -14, 42)
}

function cameraPanel(P) {
  P.fix([-46, 12], [-46, -14], [16, 20], [18, -8])
  P.art((p) => {
    // Embossed tape: this went in after the aeroplane was built.
    const tape = (t, x, y, w) => {
      p.rect(x, y, w, 8.4, '#7a2018', 0.4)
      p.text(t, x, y, 5, '#d9c9c2', 'center', 700)
    }
    tape('HUD CAMRA', -14, 20, 54)
    tape('OFF', -13, 9.5, 20)
    tape('NORMAL', -43, 1, 32)
    tape('RUN', 14, 3, 20)
    tape('TRG', -36, -13, 20)
  })
  P.sw(-14, -8, 0, { cap: 'bare', k: 1.1 })
}

function recorderPanel(P) {
  P.words([
    ['VTR CONTROL PANEL', -8, 19, 5], ['POWER', -46, 9, 4.2], ['ON', -26, 5, 4.4], ['OFF', -26, -14, 4.4],
    ['MODE', 42, 12, 4.2], ['RECORD', 12, 5, 4.4], ['STANDBY', 12, -14, 4.4],
  ])
  P.sw(-46, -6, 1, { cap: 'bare' })
  P.sw(42, -4, -1, { cap: 'bare' })
}

/** Aft and outboard: all the air to the canopy, or most of it to the pilot. */
function defogPlacard(P) {
  P.words([['CANOPY\nDEFOG', 0, 20, 5], ['CABIN\nAIR', 0, -21, 5]])
  P.art((p) => p.rect(40, 0, 9, 46, '#030303', 4))
  P.make((B) =>
    B.move(40, -14, 0, () => {
      B.with(S.metal, () => B.sweep([[0, 0, -2], [0, -4, 24], [0, -5, 34]], [[-4, -1], [4, -1], [4, 1], [-4, 1]], { up: [0, 1, 0.1] }))
      B.move(0, -5.6, 38, () => B.with(S.knob, () => B.lathe([[0, -9], [6.4, -6.4], [9, 0], [6.4, 6.4], [0, 9]], 12)))
    }),
  )
}

/**
 * The canopy handle, on the right wall under the sill: a box with the positions
 * written along it and a lever hanging from the bottom. CLOSE, in flight.
 */
function canopyHandle({ B, A }) {
  const [w, h] = [96, 21]
  const face = A.piece(w, h, (p) => {
    p.fill('#17191a')
    p.age(w, h, 0.4)
    const stops = ['BOOST', 'CLOSE', 'HOLD', 'OPEN', 'AUX\nOPEN']
    p.text('CANOPY', 0, 6.6, 4, INK, 'center', 700)
    stops.forEach((t, i) => {
      const x = (i - 2) * 18.4
      p.text(t, x, -1.4, t.length > 6 ? 2.6 : 3.2, INK, 'center', 700)
      p.line(x, -5.4, x, -9.4, INK, 0.7)
    })
  }, 0.95)
  // Facing across the cockpit and tipped up at the eye, forward to the left.
  const m = new THREE.Matrix4().makeRotationY(-Math.PI / 2)
  m.multiply(new THREE.Matrix4().makeRotationX(-24 * RAD))
  m.setPosition(0.4075, 0.8, -7.13)
  B.at(m, () => {
    B.with(S.black, () => B.move(0, 0, -0.012, () => B.box(w / 1000 + 0.005, h / 1000 + 0.004, 0.024, 0.0025)))
    B.with(S.print, () => B.card(0, 0, 0.0003, w / 1000, h / 1000, face.rect))
    B.move(-0.0184, -0.013, -0.006, () => {
      B.with(S.metal, () => B.sweep([[0, 0, 0], [0, -0.016, 0.006], [0, -0.03, 0.008]], [[-0.004, -0.0016], [0.004, -0.0016], [0.004, 0.0016], [-0.004, 0.0016]], { up: [0, 0, 1] }))
      B.with(S.yellow, () => B.rod([-0.013, -0.034, 0.008], [0.013, -0.034, 0.008], 0.0055, 0.0055, 9))
    })
  })
}

/* ------------------------------------------------------------------ */

/** The top of a console: light grey sheet, the rails the boxes hang in, and what is aft of them. */
function deck({ B }, s) {
  const w = COLUMN * 2 + 0.003
  const l = SIDE.zAft - SIDE.zFwd
  B.at(consoleMatrix(s), () => {
    B.with(DECK, () => {
      B.move(0, -l / 2, -0.004, () => B.box(w, l, 0.008, 0.0012))
      // A lip all the way along the inboard edge: it is where the light catches.
      B.move((-s * w) / 2 + s * 0.0004, -l / 2, 0.0005, () => B.box(0.0026, l, 0.011, 0.001))
    })
    // Aft of the last box there is nothing but lids, under the pilot's elbow.
    const from = s < 0 ? 0.536 : 0.512
    const n = 3
    const d = (l - from - 0.012) / n
    B.with(S.grey, () => {
      for (let i = 0; i < n; i++)
        B.move(0, -from - d * (i + 0.5), 0.0002, () => B.slab(w - 0.012, d - 0.004, 0.003, 0.0008))
    })
  })
}
