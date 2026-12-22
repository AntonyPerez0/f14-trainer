import * as THREE from 'three'

import { KIND, roundRect, rounded } from './PitGeometry.js'
import { BLACK, DIM, INK } from './PanelAtlas.js'
import { LIVE } from './pitMaterial.js'

/**
 * A metal plate with things screwed to it.
 *
 * Everything on it is placed once, in millimetres: the same call that puts a
 * switch at (40, -12) also prints its legend, and the shadow it throws on the
 * paint, at (40, -12). Nothing is lined up by eye.
 */

/** Finishes, as linear-light reflectances. */
export const S = {
  white: { c: [1, 1, 1], rough: 0.62, metal: 0, kind: KIND.PAINT },
  grey: { c: [0.062, 0.07, 0.078], rough: 0.6, metal: 0, kind: KIND.PAINT },
  greyLight: { c: [0.13, 0.142, 0.15], rough: 0.58, metal: 0, kind: KIND.PAINT },
  /** The front office itself: everything not black in there is this. */
  light: { c: [0.36, 0.375, 0.38], rough: 0.6, metal: 0, kind: KIND.PAINT },
  frame: { c: [0.082, 0.09, 0.097], rough: 0.56, metal: 0, kind: KIND.PAINT },
  black: { c: [0.02, 0.021, 0.023], rough: 0.5, metal: 0, kind: KIND.PAINT },
  crackle: { c: [0.026, 0.027, 0.029], rough: 0.62, metal: 0, kind: KIND.CRACKLE },
  rubber: { c: [0.012, 0.012, 0.013], rough: 0.82, metal: 0, kind: KIND.PLASTIC },
  bezel: { c: [0.011, 0.0115, 0.012], rough: 0.36, metal: 0, kind: KIND.PAINT },
  knob: { c: [0.014, 0.0145, 0.0155], rough: 0.42, metal: 0, kind: KIND.PLASTIC },
  metal: { c: [0.42, 0.43, 0.44], rough: 0.34, metal: 1, kind: KIND.METAL },
  darkMetal: { c: [0.13, 0.133, 0.14], rough: 0.42, metal: 0.9, kind: KIND.METAL },
  chrome: { c: [0.62, 0.62, 0.63], rough: 0.2, metal: 1, kind: KIND.METAL },
  needle: { c: [0.78, 0.78, 0.74], rough: 0.5, metal: 0, kind: KIND.FACE },
  face: { c: [1, 1, 1], rough: 0.13, metal: 0, kind: KIND.FACE },
  print: { c: [1, 1, 1], rough: 0.45, metal: 0, kind: KIND.FACE },
  yellow: { c: [0.62, 0.40, 0.03], rough: 0.5, metal: 0, kind: KIND.PAINT },
  red: { c: [0.40, 0.022, 0.016], rough: 0.45, metal: 0, kind: KIND.PAINT },
  thread: { c: [0.24, 0.235, 0.2], rough: 0.9, metal: 0, kind: KIND.PLASTIC },
}

const unlit = (hex) => {
  const c = new THREE.Color(hex).multiplyScalar(0.14)
  return `#${c.getHexString()}`
}

export class Panel {
  /**
   * @param {{B: object, L: object, A: object}} kit static geometry, live geometry, atlas
   * @param {{corners: number[][], r?: number, t?: number, base?: string, density?: number, age?: number}} o
   */
  constructor(kit, o) {
    this.kit = kit
    this.o = { r: 3, t: 2.4, base: BLACK, density: 1, age: 1, screws: true, ...o }
    this.arts = []
    this.builds = []
    const xs = this.o.corners.map((c) => c[0])
    const ys = this.o.corners.map((c) => c[1])
    this.x0 = Math.min(...xs)
    this.x1 = Math.max(...xs)
    this.y0 = Math.min(...ys)
    this.y1 = Math.max(...ys)
  }

  static rect(kit, w, h, o = {}) {
    return new Panel(kit, {
      corners: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]],
      ...o,
    })
  }

  art(fn) {
    this.arts.push(fn)
    return this
  }

  make(fn) {
    this.builds.push(fn)
    return this
  }

  text(...a) {
    return this.art((p) => p.text(...a))
  }

  /** Print it, cut it out, and fit the parts. `m` places it, in metres. */
  finish(m) {
    const { B, L, A } = this.kit
    const o = this.o
    const w = this.x1 - this.x0
    const h = this.y1 - this.y0
    const cx = (this.x0 + this.x1) / 2
    const cy = (this.y0 + this.y1) / 2
    const outline = rounded(o.corners, o.r, 2)
    if (o.screws) {
      const c = o.corners
      const mid = [cx, cy]
      c.forEach((p, i) => {
        const q = c[(i + 1) % c.length]
        const l = Math.hypot(q[0] - p[0], q[1] - p[1])
        const inset = (a) => {
          const dx = mid[0] - a[0]
          const dy = mid[1] - a[1]
          return [a[0] + Math.sign(dx) * 5, a[1] + Math.sign(dy) * 5]
        }
        const n = o.screws === 'corners' ? 0 : l > 150 ? 2 : l > 90 ? 1 : 0
        const [a, b] = [inset(p), inset(q)]
        for (let k = 0; k <= n; k++) this.screw(a[0] + ((b[0] - a[0]) * k) / (n + 1), a[1] + ((b[1] - a[1]) * k) / (n + 1))
      })
    }
    const printed = A.piece(w, h, (p) => {
      p.fill(o.base)
      p.age(w, h, o.age, cx, cy)
      for (const f of this.arts) f(p)
    }, o.density, cx, cy)
    const mm = m.clone().multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001))
    B.at(mm, () => {
      B.with(S.white, () => B.plate(outline, o.t, 0.9, printed.uv))
      B.move(0, 0, o.t, () => {
        L.at(mm, () => L.move(0, 0, o.t, () => {
          for (const f of this.builds) f(B, L, printed.uv)
        }))
      })
    })
    return this
  }

  /* ---- hardware ---------------------------------------------------- */

  screw(x, y, r = 2.5) {
    const turn = (x * 37 + y * 91) % 180
    return this.art((p) => p.shade(x, y, r * 1.9, 0.5)).make((B) =>
      B.move(x, y, 0, () => {
        B.with(S.darkMetal, () => B.lathe([[r, 0], [r * 0.78, 0.7], [0, 0.8]], 7, (k) => (k === 0 ? 0.8 : 0)))
        B.turn('z', turn, () => B.with({ ...S.rubber, wear: 0 }, () => B.card(0, 0, 0.86, r * 1.7, 0.6)))
      }),
    )
  }

  /** A bat-handle toggle. `up` is -1, 0 or 1; `live` makes it follow a value. */
  toggle(x, y, up = 1, o = {}) {
    const bat = (G) =>
      G.with(o.tip ?? S.chrome, () =>
        G.lathe([[1.25, 1.5], [1.7, 8], [2.35, 14], [2.4, 16.2], [1.7, 17.6], [0, 18]], 6),
      )
    this.art((p) => {
      p.shade(x, y, 9, 0.6)
      if (o.label) p.text(o.label, x, y + 14.4, (o.mm ?? 2.6) * 1.2)
      if (o.on) p.text(o.on, x, y + 10.4, 2.5)
      if (o.off) p.text(o.off, x, y - 10.5, 2.5)
    })
    return this.make((B, L) => {
      B.move(x, y, 0, () => {
        B.with(S.darkMetal, () => B.lathe([[5, 0], [5, 1.6], [4.2, 2.2], [3, 2.2]], 6, (k) => (k === 1 ? 1 : 0)))
        B.with(S.metal, () => B.lathe([[3, 1.4], [3, 4.4], [2.3, 5], [0, 5]], 7))
        if (!o.live) B.turn('x', -up * 17, () => bat(B))
      })
      if (o.live)
        L.live(LIVE.TILT, o.live, -0.3, [x, y, 1.5], false, () => L.move(x, y, 0, () => bat(L)))
    })
  }

  /** A switch under a hinged red cover. */
  guard(x, y, label, color = S.red) {
    this.art((p) => {
      p.shade(x, y, 15, 0.6, 0.7, 1)
      if (label) p.text(label, x, y + 19, 3)
    })
    return this.make((B) =>
      B.with(color, () =>
        B.move(x, y, 0, () => {
          B.move(0, 0, 6.8, () => B.turn('x', 7, () => B.slab(12, 26, 1.6, 0.6)))
          B.move(-5.4, 1, 0, () => B.slab(1.3, 23, 7, 0.4))
          B.move(5.4, 1, 0, () => B.slab(1.3, 23, 7, 0.4))
          B.with(S.darkMetal, () => B.rod([-6.5, 12.5, 3], [6.5, 12.5, 3], 1.6, 1.6, 8))
        }),
      ),
    )
  }

  /** A rotary knob with a pointer. `at` is clockwise degrees from twelve. */
  knob(x, y, r = 9, at = -40, o = {}) {
    const h = o.h ?? r * 1.15
    this.art((p) => {
      p.shade(x, y, r * 1.75, 0.65)
      if (o.label) p.text(o.label, x, y + r + (o.stops ? 10 : 6), (o.mm ?? 2.6) * 1.2)
      if (o.stops) {
        const n = o.stops.length
        o.stops.forEach((s, i) => {
          const a = (-60 * (n - 1)) / 4 + (i * 60) / 2 + (o.from ?? 0)
          const t = (a * Math.PI) / 180
          p.line(x + Math.sin(t) * (r + 1), y + Math.cos(t) * (r + 1), x + Math.sin(t) * (r + 2.6), y + Math.cos(t) * (r + 2.6), INK, 0.45)
          p.text(s, x + Math.sin(t) * (r + 5.6), y + Math.cos(t) * (r + 4.8), 2.3)
        })
      }
    })
    return this.make((B) =>
      B.move(x, y, 0, () => {
        B.with(o.style ?? S.knob, () =>
          B.lathe([[r, 0], [r, 1.8], [r * 0.82, 2.6], [r * 0.8, h - 0.9], [r * 0.7, h], [0, h]], 10, (k) => (k === 1 || k === 3 ? 0.6 : 0)),
        )
        B.turn('z', -at, () => {
          // Grips cast into the skirt.
          B.with(o.style ?? S.knob, () => B.move(0, r * 0.1, h * 0.02, () => B.slab(r * 0.5, r * 1.72, h * 1.05, 0.7)))
          B.with(S.needle, () => B.card(0, r * 0.62, h * 1.08 + 0.06, 0.9, r * 0.66))
        })
      }),
    )
  }

  /** A square push-button with a printed cap, optionally a lamp. */
  button(x, y, w, h, label, o = {}) {
    const mm = o.mm ?? 2.4
    this.art((p) => p.shade(x, y, Math.max(w, h) * 0.85, 0.5))
    return this.make((B, L, uv) => {
      void uv
      // A lit lamp is multiplied up a hundredfold, and so is whatever bleeds in
      // from the next thing on the sheet: its print runs on past what is shown.
      const over = o.lamp ? 2 : 0
      const cap = this.kit.A.piece(w - 1.2 + over * 2, h - 1.2 + over * 2, (p) => {
        // A lamp that is off has to look off: dark ink on a darker cap, and
        // all of its brightness left for when it means something.
        p.fill(o.lamp ? '#020202' : (o.bg ?? '#121314'))
        p.text(label, 0, 0, mm, o.lamp ? unlit(o.ink ?? DIM) : (o.ink ?? DIM), 'center', 700)
      }, this.o.density * 1.15)
      B.move(x, y, 0, () => {
        B.with(S.bezel, () => B.slab(w + 2, h + 2, 2.4, 0.7))
        B.with(S.black, () => B.move(0, 0, 1.5, () => B.slab(w, h, 2.6, 0.5)))
      })
      const G = o.lamp ? L : B
      const [u0, v0, u1, v1] = cap.rect
      const [du, dv] = [((u1 - u0) * over) / (w - 1.2 + over * 2), ((v1 - v0) * over) / (h - 1.2 + over * 2)]
      const put = () => G.with(S.print, () => G.card(x, y, 4.2, w - 1.2, h - 1.2, [u0 + du, v0 + dv, u1 - du, v1 - dv]))
      if (o.lamp) L.live(LIVE.LAMP, o.lamp, (o.gain ?? 7) * 7, [0, 0, 0], false, put)
      else put()
    })
  }

  /** The ring round a round instrument, and its glass-smooth face. */
  dial(x, y, r, face, o = {}) {
    this.art((p) => {
      p.shade(x, y, r * 1.42, 0.7)
      p.circle(x, y, r + 0.6, '#0a0b0c')
      p.g.save()
      p.g.translate(x, -y)
      face(p)
      p.g.restore()
    })
    return this.make((B, L, uv) =>
      B.move(x, y, 0, () => {
        B.with(S.face, () => B.disc(r + 0.4, 0.25, (a, b) => uv(a + x, b + y), 22))
        B.with(S.bezel, () => B.ring(r + (o.w ?? 4.2), r, o.h ?? 6, 0.8, r > 25 ? 28 : 20))
        if (o.screws !== false)
          for (let i = 0; i < 4; i++) {
            const a = Math.PI / 4 + (i * Math.PI) / 2
            const q = r + (o.w ?? 4.2) + 2.2
            B.move(Math.cos(a) * q, Math.sin(a) * q, 0, () =>
              B.with(S.darkMetal, () => B.lathe([[1.9, 0], [1.9, 0.4], [1.3, 0.9], [0, 0.9]], 6)),
            )
          }
        void L
      }),
    )
  }

  /** A needle on the last dial's centre, driven by a live angle. */
  needle(x, y, id, len, o = {}) {
    const w = o.w ?? 1.7
    const z = o.z ?? 2.2
    return this.make((B, L) => {
      L.live(LIVE.SPIN, id, 1, [x, y, z], false, () =>
        L.move(x, y, z, () => {
          L.with(o.style ?? S.needle, () => L.poly([[-w * 0.55, -1, 0], [w * 0.55, -1, 0], [w * 0.4, len * 0.86, 0], [0, len, 0], [-w * 0.4, len * 0.86, 0]], [0, 0, 1]))
          if (o.tail !== 0) L.with(S.rubber, () => L.poly([[-w * 0.9, -len * (o.tail ?? 0.28), 0], [w * 0.9, -len * (o.tail ?? 0.28), 0], [w * 0.55, 0, 0], [-w * 0.55, 0, 0]], [0, 0, 1]))
        }),
      )
      if (o.cap !== 0)
        B.move(x, y, 0.3, () => B.with(S.black, () => B.lathe([[w * 1.5, 0], [w * 1.5, z], [w * 1.0, z + 0.7], [0, z + 0.7]], 10)))
    })
  }

  /** One wheel of a counter, seen through a slot. */
  wheel(x, y, id, strip, w, h, z = 0.7) {
    return this.make((B, L) => {
      const k = strip.step
      const [u0, , u1] = strip.rect
      L.live(LIVE.SCROLL, id, k, [0, 0, 0], false, () =>
        L.with(S.print, () => L.card(x, y, z, w, h, [u0, strip.v0 - k / 2, u1, strip.v0 + k / 2])),
      )
    })
  }

  /** A raised frame round a rectangular window. */
  frame(x, y, w, h, o = {}) {
    const W = o.w ?? 5
    const H = o.h ?? 5
    this.art((p) => p.shade(x, y, Math.max(w, h) * 0.72, 0.5, w >= h ? 1 : w / h + 0.15, h >= w ? 1 : h / w + 0.15))
    return this.make((B) =>
      B.move(x, y, 0, () =>
        B.with(o.style ?? S.bezel, () => {
          const loop = roundRect(w, h, o.r ?? 3, 2).map(([a, b]) => [a, b, 0])
          B.sweep(loop, [[0, 0], [W, 0], [W, H - 1], [W - 1, H], [1.6, H], [0, H - 2.2]], {
            up: [0, 0, 1],
            closed: true,
            wear: (e) => (e === 2 || e === 4 ? 0.9 : 0),
          })
        }),
      ),
    )
  }

  /** A pull or T handle standing out of the panel. */
  tee(x, y, w, color, label) {
    if (label) this.text(label, x, y + 12, 2.6)
    this.art((p) => p.shade(x, y, 12, 0.5))
    return this.make((B) =>
      B.move(x, y, 0, () => {
        B.with(S.metal, () => B.rod([0, 0, 0], [0, 0, 12], 2.2, 2.2, 8))
        B.with(color, () => B.rod([-w / 2, 0, 13], [w / 2, 0, 13], 3.6, 3.6, 10))
      }),
    )
  }
}

/** Printed counter wheel: digits 0 to 9 and round to 0 again. */
export function drumStrip(A, labels, w, h, mm, o = {}) {
  const n = labels.length
  const p = A.piece(w, h * n, (pen) => {
    pen.fill(o.bg ?? '#0c0d0e')
    labels.forEach((l, i) => {
      const y = (i - (n - 1) / 2) * h
      if (typeof l === 'function') l(pen, y)
      else pen.text(l, 0, y, mm, o.ink ?? INK, 'center', 700)
    })
  }, o.density ?? 1.3)
  const [, v0, , v1] = p.rect
  const step = (v1 - v0) / n
  return { rect: p.rect, step, v0: v0 + step / 2 }
}
