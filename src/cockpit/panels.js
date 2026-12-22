import * as THREE from 'three'

import { PATTERN, AIRCRAFT } from '../config/constants.js'
import { Panel, S, drumStrip } from './Panel.js'
import { DIM, INK } from './PanelAtlas.js'
import { ID, SCALE, TAPE } from './instruments.js'
import { LIVE } from './pitMaterial.js'
import { PANEL } from './pitLayout.js'

/**
 * What is on the panels.
 *
 * The arrangement follows the F-14B front cockpit: the VDI square under the
 * HUD with the HSD beneath it, flight instruments to the left of them, engines
 * and fuel to the right, the gear handle by the left knee and the hook by the
 * right, throttles and flaps on the left console, lights and the caution panel
 * on the right one.
 */

const range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s)
const FACE = '#0b0c0d'
const AMBER = '#c98a22'
const GREEN = '#35b86a'
const RED = '#c2342a'
const CONSOLE = '#525b62'

/** The instrument panel's own frame, metres. */
export function panelMatrix() {
  const m = new THREE.Matrix4().makeRotationX((-PANEL.tiltDeg * Math.PI) / 180)
  m.setPosition(...PANEL.origin)
  return m
}

/** Millimetres on the instrument panel to the aircraft frame. */
export function onPanel(x, y, z = 0) {
  return new THREE.Vector3(x / 1000, y / 1000, z / 1000).applyMatrix4(panelMatrix())
}

export const VDI = { x: 0, y: -92, w: 150, h: 142 }
export const HSD = { x: 0, y: -274, w: 146, h: 146 }

export function buildInstrumentPanel(kit) {
  const { B, A } = kit
  const M = panelMatrix()
  const digits = drumStrip(A, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], 6, 9, 5.4)
  const small = drumStrip(A, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], 4.4, 6.6, 4)
  const stripes = (p, y) => {
    for (let i = -6; i < 7; i++) p.path([[i * 4, y - 6], [i * 4 + 2, y - 6], [i * 4 + 14, y + 6], [i * 4 + 12, y + 6]], '#d8d8d0')
  }
  const wheel = (p, y) => {
    p.circle(0, y - 0.6, 3.6, INK)
    p.circle(0, y - 0.6, 1.5, FACE)
    p.rect(0, y + 3.4, 1.6, 4, INK)
  }
  const flags = drumStrip(A, [(p, y) => p.text('UP', 0, y, 4.6, INK, 'center', 700), stripes, wheel], 13, 12, 4)
  const brakeFlags = drumStrip(A, [(p, y) => p.text('IN', 0, y, 4.6, INK, 'center', 700), stripes, (p, y) => p.text('OUT', 0, y, 4.4, INK, 'center', 700)], 13, 12, 4)
  const hookFlags = drumStrip(A, [(p, y) => p.text('UP', 0, y, 4.6, INK, 'center', 700), stripes, (p, y) => p.text('DN', 0, y, 4.4, INK, 'center', 700)], 13, 12, 4)

  // The sheet everything is bolted to, seen in the gaps.
  B.at(M, () => B.with(S.black, () => B.move(0, -0.29, -0.012, () => B.box(0.8, 0.44, 0.02, 0.003))))

  /* ---- left: flight instruments ------------------------------------- */
  const L = new Panel(kit, {
    corners: [[-392, -332], [-101, -332], [-101, -8], [-215, -8], [-392, -88]],
    r: 5, base: '#3b4349',
  })

  // Altimeter: one pointer for the hundreds, wheels for the thousands.
  {
    const [x, y, r] = [-155, -58, 39]
    L.dial(x, y, r, (p) => {
      const a = (v) => v * 36
      p.ticks(0, 0, r - 5, r - 0.6, range(0, 9.8, 0.2), a, INK, 0.45)
      p.ticks(0, 0, r - 7, r - 0.6, range(0, 9, 1), a, INK, 1)
      p.numbers(0, 0, r - 12.5, range(0, 9, 1), a, 6.2)
      p.text('ALT', 0, 15.5, 2.6, DIM)
      p.text('100 FT', 0, -9.5, 2.1, DIM)
      p.rect(0, 4, 23, 10.6, '#000', 0.6)
      p.frame(0, 4, 23, 10.6, '#3a3d3e', 0.4, 0.6)
      p.rect(0, -16.5, 19, 7, '#000', 0.5)
      p.text('29.92', 0, -16.5, 3.8, INK)
    })
    L.wheel(x - 7.4, y + 4, ID.ALT10K, digits, 6.6, 9.4)
    L.wheel(x, y + 4, ID.ALT1K, digits, 6.6, 9.4)
    L.wheel(x + 7.4, y + 4, ID.ALT100, digits, 6.6, 9.4)
    L.needle(x, y, ID.ALT, r - 6)
    L.knob(x - 34, y - 38, 5.5, 20, { h: 9 })
  }
  // Airspeed and Mach.
  {
    const [x, y, r] = [-255, -84, 39]
    const a = SCALE.ias
    L.dial(x, y, r, (p) => {
      p.ticks(0, 0, r - 4.6, r - 0.6, [...range(80, 200, 10), ...range(200, 400, 10), ...range(400, 800, 50)], a, INK, 0.45)
      p.ticks(0, 0, r - 7, r - 0.6, [80, 100, 150, 200, 250, 300, 350, 400, 500, 600, 700, 800], a, INK, 1)
      p.numbers(0, 0, r - 12, [100, 150, 200, 250, 300, 400, 600, 800], a, 4.5, (v) => String(v / 10))
      p.text('IAS', 0, 10, 2.8, DIM)
      p.text('KNOTS X10', 0, 6, 1.9, DIM)
      p.rect(0, -13, 21, 8, '#000', 0.5)
      p.frame(0, -13, 21, 8, '#3a3d3e', 0.4, 0.5)
      p.text('MACH', 0, -20, 2.2, DIM)
      p.circle(-3.2, -15.2, 0.55, INK)
      // The two limits that matter in the pattern: wheels and flaps.
      for (const v of [225, 280]) p.ticks(0, 0, r - 0.8, r + 0.6, [v], a, AMBER, 1.6)
    })
    L.wheel(x - 6, y - 13, ID.MACH0, small, 4.6, 6.8)
    L.wheel(x, y - 13, ID.MACH1, small, 4.6, 6.8)
    L.wheel(x + 5, y - 13, ID.MACH2, small, 4.6, 6.8)
    L.needle(x, y, ID.IAS, r - 6)
  }
  // Vertical velocity.
  {
    const [x, y, r] = [-155, -157, 36]
    const a = SCALE.vvi
    L.dial(x, y, r, (p) => {
      const vals = [...range(-1000, 1000, 100), ...range(-6000, -1500, 500), ...range(1500, 6000, 500)]
      p.ticks(0, 0, r - 4, r - 0.6, vals, a, INK, 0.45)
      p.ticks(0, 0, r - 7, r - 0.6, [-6000, -4000, -2000, -1000, -500, 0, 500, 1000, 2000, 4000, 6000], a, INK, 1)
      p.numbers(0, 0, r - 12, [-6000, -4000, -2000, -1000, 0, 1000, 2000, 4000, 6000], a, 4.6, (v) => (v === 6000 || v === -6000 ? '6' : String(Math.abs(v) / 1000)))
      p.text('VERTICAL\nVELOCITY', 7, 6, 2, DIM)
      p.text('1000 FPM', 7, -5.5, 1.9, DIM)
      p.text('UP', -9, 11, 2.2, DIM)
      p.text('DN', -9, -11, 2.2, DIM)
    })
    L.needle(x, y, ID.VVI, r - 5)
  }
  // Radar altimeter, with the low-altitude bug at 200 feet.
  {
    const [x, y, r] = [-251, -179, 34]
    const a = SCALE.ralt
    L.dial(x, y, r, (p) => {
      p.ticks(0, 0, r - 4, r - 0.6, [...range(0, 200, 20), ...range(200, 600, 50), ...range(600, 1000, 100), 2000, 3000, 4000, 5000], a, INK, 0.45)
      p.ticks(0, 0, r - 6.5, r - 0.6, [0, 100, 200, 400, 600, 1000, 5000], a, INK, 1)
      p.numbers(0, 0, r - 11, [0, 100, 200, 400, 600, 1000], a, 4.2, (v) => (v === 1000 ? '1K' : String(v / 10 / 1)))
      p.numbers(0, 0, r - 11, [5000], a, 4.2, () => '5K')
      p.text('RADAR ALT', 0, 6, 2.1, DIM)
      p.text('FEET X10', 0, -7, 1.9, DIM)
      const t = (a(200) * Math.PI) / 180
      p.path([[Math.sin(t) * (r - 5), Math.cos(t) * (r - 5)], [Math.sin(t - 0.08) * r, Math.cos(t - 0.08) * r], [Math.sin(t + 0.08) * r, Math.cos(t + 0.08) * r]], AMBER)
    })
    L.needle(x, y, ID.RALT, r - 6)
    L.button(x + 32, y - 33, 11, 8, 'LOW ALT', { lamp: ID.L_LOWALT, ink: RED, mm: 2 })
  }
  // Angle of attack tape. Fifteen is the only number anybody looks at.
  {
    const [x, y, w, h] = [-345, -146, 32, 92]
    L.art((p) => {
      p.rect(x, y, w, h, FACE, 1.5)
      const at = (u) => y - h / 2 + 5 + TAPE.aoa(u) * (h - 10)
      for (let u = 0; u <= 30; u++) p.line(x - 3, at(u), x - 3 - (u % 5 ? 3 : 6), at(u), INK, u % 5 ? 0.4 : 0.8)
      for (let u = 0; u <= 30; u += 5) p.text(String(u), x - 11.8, at(u), 3.6, u === 15 ? AMBER : INK)
      p.rect(x - 1.4, at(15), 1.4, (AIRCRAFT.AOA_DONUT_BAND * 2 * (h - 10)) / 30, AMBER)
      p.text('AOA', x + 9, y + h / 2 - 4, 2.6, DIM)
      p.text('UNITS', x + 9, y - h / 2 + 4, 2, DIM)
    })
    L.frame(x, y, w, h, { w: 4 })
    L.make((B_, Lv) =>
      Lv.live(LIVE.SLIDE, ID.AOA, (h - 10) / 1000, [0, 1, 0], true, () =>
        Lv.move(x + 2, y - h / 2 + 5, 1.6, () =>
          Lv.with(S.needle, () => Lv.poly([[-3.4, 0, 0], [2.5, 2.6, 0], [10, 2.6, 0], [10, -2.6, 0], [2.5, -2.6, 0]], [0, 0, 1])),
        ),
      ),
    )
  }
  // Wing sweep: where they are, against where the schedule lets them be.
  {
    const [x, y, w, h] = [-345, -262, 32, 98]
    L.art((p) => {
      p.rect(x, y, w, h, FACE, 1.5)
      const at = (d) => y + h / 2 - 5 - TAPE.sweep(d) * (h - 10)
      for (let d = 20; d <= 75; d += 5) p.line(x, at(d), x - (d % 10 ? 3 : 5), at(d), INK, d % 10 ? 0.4 : 0.8)
      for (let d = 20; d <= 70; d += 10) p.text(String(d), x - 10, at(d), 3.4)
      p.text('WING\nSWEEP', x + 9.5, y - h / 2 + 7, 2.2, DIM)
      p.rect(x + 9.5, y + 14, 11, 6, '#1b2a1f', 0.5)
      p.text('AUTO', x + 9.5, y + 14, 2.6, GREEN)
    })
    L.frame(x, y, w, h, { w: 4 })
    L.make((B_, Lv) =>
      Lv.live(LIVE.SLIDE, ID.SWEEP, -(h - 10) / 1000, [0, 1, 0], true, () =>
        Lv.move(x + 1, y + h / 2 - 5, 1.6, () =>
          Lv.with(S.needle, () => Lv.poly([[0, 0, 0], [4.5, 2.2, 0], [9, 2.2, 0], [9, -2.2, 0], [4.5, -2.2, 0]], [0, 0, 1])),
        ),
      ),
    )
  }
  // Wheels, flaps, slats, speedbrake, hook: where everything actually is.
  {
    const [x, y, w, h] = [-190, -264, 158, 86]
    L.art((p) => {
      p.rect(x, y, w, h, '#22272a', 2)
      p.frame(x, y, w, h, '#0a0a0a', 0.6, 2)
      const win = (a, b, t) => {
        p.rect(a, b, 14.6, 13.4, '#000', 0.8)
        p.text(t, a, b + 10, 2.4)
      }
      win(x - 40, y + 22, 'NOSE')
      win(x - 58, y - 4, 'LEFT')
      win(x - 22, y - 4, 'RIGHT')
      win(x + 22, y - 4, 'SPD BRK')
      win(x + 54, y - 4, 'HOOK')
      p.text('LDG GEAR', x - 40, y + 37, 2.6)
      // Flap and slat scales.
      p.rect(x + 38, y + 23, 58, 14, FACE, 1)
      p.text('FLAP', x + 17, y + 26, 2.4)
      p.text('SLAT', x + 17, y + 19.6, 2.4)
      for (let i = 0; i <= 7; i++) {
        p.line(x + 28 + i * 5, y + 23, x + 28 + i * 5, y + 24.6 + (i % 7 ? 0 : 1), INK, 0.5)
      }
      p.text('UP', x + 28, y + 33, 2.4)
      p.text('DN', x + 63, y + 33, 2.4)
      p.text('STAB', x - 54, y - 32, 2.4)
      p.rect(x + 4, y - 32, 96, 7, FACE, 0.8)
      for (let i = 0; i <= 12; i++) p.line(x - 38 + i * 7, y - 30, x - 38 + i * 7, y - (i % 3 ? 31.4 : 32.6), INK, 0.4)
    })
    for (const [a, b, id, st] of [
      [x - 40, y + 22, ID.GEAR_N, flags], [x - 58, y - 4, ID.GEAR_M, flags], [x - 22, y - 4, ID.GEAR_M, flags],
      [x + 22, y - 4, ID.BRAKE, brakeFlags], [x + 54, y - 4, ID.HOOK, hookFlags],
    ]) {
      L.wheel(a, b, id, st, 13, 12, 0.4)
      L.frame(a, b, 13.4, 12.4, { w: 1.6, h: 2.2, r: 0.8 })
    }
    L.make((B_, Lv) => {
      const slide = (id, len, px, py, up) =>
        Lv.live(LIVE.SLIDE, id, len / 1000, [1, 0, 0], true, () =>
          Lv.move(px, py, 0.8, () => Lv.with(S.needle, () => Lv.poly([[0, up ? 3 : -3, 0], [-1.6, 0, 0], [1.6, 0, 0]], [0, 0, 1]))),
        )
      slide(ID.FLAP, 35, x + 28, y + 24.4, false)
      slide(ID.SLAT, 35, x + 28, y + 17.6, true)
      slide(ID.STAB, 84, x - 38, y - 34.4, true)
    })
  }
  L.finish(M)

  /* ---- right: engines, fuel, navigation ------------------------------ */
  const R = new Panel(kit, {
    corners: [[101, -332], [392, -332], [392, -88], [215, -8], [101, -8]],
    r: 5, base: '#3b4349',
  })

  // Engine instrument group: six bars that climb with the throttles.
  {
    const [x, y, w, h] = [158, -70, 104, 112]
    const cols = [
      ['RPM', '%', TAPE.rpm, range(20, 110, 10), (v) => (v % 20 ? '' : v), 96, 104, ID.RPM_L, ID.RPM_R],
      ['TIT', '\u00b0C X100', TAPE.tit, range(200, 1000, 100), (v) => (v % 200 ? '' : v / 100), 780, 935, ID.TIT_L, ID.TIT_R],
      ['FF', 'PPH X1000', TAPE.ff, range(0, 12, 1), (v) => (v % 2 ? '' : v), 99, 99, ID.FF_L, ID.FF_R],
    ]
    const y0 = y - 40
    const H = 80
    R.art((p) => {
      p.rect(x, y, w, h, FACE, 2)
      cols.forEach(([t, unit, f, marks, lab, amber, red], i) => {
        const cx = x + (i - 1) * 34
        p.text(t, cx, y + 50, 3.6)
        p.text(unit, cx, y + 45.6, 1.8, DIM)
        p.rect(cx - 9.5, y0 + H / 2, 5.4, H, '#050505')
        p.rect(cx + 9.5, y0 + H / 2, 5.4, H, '#050505')
        for (const v of marks) {
          const yy = y0 + f(v) * H
          p.line(cx - 5.8, yy, cx - 3.6, yy, INK, 0.5)
          p.line(cx + 5.8, yy, cx + 3.6, yy, INK, 0.5)
          p.text(lab(v), cx, yy, 2.9)
        }
        if (amber < 1000 && i < 2) {
          for (const s of [-1, 1]) {
            p.rect(cx + s * 13.2, y0 + ((f(amber) + f(red)) / 2) * H, 1.2, (f(red) - f(amber)) * H, AMBER)
            p.rect(cx + s * 13.2, y0 + f(red) * H, 2.6, 1.2, RED)
          }
        }
        p.text('L', cx - 9.5, y - 47, 2.6, DIM)
        p.text('R', cx + 9.5, y - 47, 2.6, DIM)
      })
    })
    // Segments, like the liquid-crystal bars they are.
    const seg = kit.A.piece(5, 80, (p) => {
      p.fill('#e7ebe2')
      for (let i = 0; i < 40; i++) p.rect(0, -40 + i * 2, 5, 0.5, '#30332f')
    }, 0.9)
    R.make((B_, Lv) => {
      cols.forEach((c, i) => {
        const cx = x + (i - 1) * 34
        for (const [s, id] of [[-1, c[7]], [1, c[8]]])
          Lv.live(LIVE.BAR, id, 0, [0, 0, 0], false, () =>
            Lv.with(S.print, () => Lv.card(cx + s * 9.5, y0 + H / 2, 0.5, 4.4, H, seg.rect, [0, 0, 1, 1])),
          )
      })
    })
    R.frame(x, y, w, h, { w: 5, h: 6, r: 4 })
  }
  // Standby attitude: its own gyro, for the day the VDI goes dark.
  {
    const [x, y, r] = [262, -84, 34]
    const ball = kit.A.piece(68, 240, (p) => {
      p.rect(0, 60, 68, 121, '#8b8f8e')
      p.rect(0, -60, 68, 121, '#17191a')
      p.line(-34, 0, 34, 0, '#fff', 1)
      for (let d = 10; d <= 60; d += 10) {
        p.line(-9, d * 1.6, 9, d * 1.6, '#17191a', 0.7)
        p.line(-9, -d * 1.6, 9, -d * 1.6, INK, 0.7)
        p.text(d, -14, d * 1.6, 4, '#17191a')
        p.text(d, -14, -d * 1.6, 4, INK)
        p.line(-5, d * 1.6 - 8, 5, d * 1.6 - 8, '#17191a', 0.5)
        p.line(-5, -d * 1.6 + 8, 5, -d * 1.6 + 8, INK, 0.5)
      }
    }, 0.8)
    R.dial(x, y, r, (p) => {
      p.ticks(0, 0, r - 4, r - 0.6, [-60, -30, -20, -10, 0, 10, 20, 30, 60], (v) => v, INK, 0.9)
      p.path([[-2.6, r - 0.5], [2.6, r - 0.5], [0, r - 5]], INK)
    })
    R.make((B_, Lv) =>
      Lv.live(LIVE.BALL, ID.ROLL, (1.6 * (ball.rect[3] - ball.rect[1])) / 240, [x, y, 0], false, () =>
        Lv.with(S.face, () =>
          Lv.move(x, y, 0, () =>
            Lv.disc(r - 4.6, 0.8, (a, b) => [
              (ball.rect[0] + ball.rect[2]) / 2 + (a / 68) * (ball.rect[2] - ball.rect[0]),
              (ball.rect[1] + ball.rect[3]) / 2 + (b / 240) * (ball.rect[3] - ball.rect[1]),
            ]),
          ),
        ),
      ),
    )
    // The little aeroplane.
    R.make((B_) =>
      B_.with(S.yellow, () => {
        B_.move(x - 14, y, 2.4, () => B_.box(12, 1.7, 0.6, 0.2))
        B_.move(x + 14, y, 2.4, () => B_.box(12, 1.7, 0.6, 0.2))
        B_.move(x, y, 2.4, () => B_.box(2, 2, 0.8, 0.2))
      }),
    )
    R.knob(x + 32, y - 32, 5, 60, { h: 9 })
  }
  // Fuel: the total on wheels, the two sides on bars.
  {
    const [x, y, w, h] = [345, -152, 66, 84]
    R.art((p) => {
      p.rect(x, y, w, h, FACE, 2)
      p.text('FUEL QTY', x, y + 37, 3)
      p.rect(x + 11, y + 24, 34, 11, '#000', 0.6)
      p.text('TOTAL', x - 19, y + 24, 2.2, DIM)
      p.text('LBS', x + 24, y + 14.5, 2, DIM)
      for (let i = 0; i <= 10; i++) {
        const yy = y - 36 + i * 4.4
        p.line(x - 5, yy, x - 5 + (i % 5 ? 2 : 3.4), yy, INK, 0.45)
        p.line(x + 5, yy, x + 5 - (i % 5 ? 2 : 3.4), yy, INK, 0.45)
        if (i % 2 === 0) p.text(i, x, yy, 2.8)
      }
      p.rect(x - 9.4, y - 14, 5.4, 44, '#050505')
      p.rect(x + 9.4, y - 14, 5.4, 44, '#050505')
      p.text('L', x - 17, y - 14, 3, DIM)
      p.text('R', x + 17, y - 14, 3, DIM)
      p.text('BINGO', x + 25, y - 30, 2, DIM)
    })
    R.wheel(x - 2.6, y + 24, ID.FUEL10K, digits, 6.6, 9.6)
    R.wheel(x + 4.4, y + 24, ID.FUEL1K, digits, 6.6, 9.6)
    R.wheel(x + 11.4, y + 24, ID.FUEL100, digits, 6.6, 9.6)
    R.wheel(x + 18.4, y + 24, ID.FUEL10, digits, 6.6, 9.6)
    R.wheel(x + 25, y + 24, 0, digits, 6.2, 9.6)
    const seg = kit.A.piece(5, 44, (p) => {
      p.fill('#e7ebe2')
      for (let i = 0; i < 22; i++) p.rect(0, -22 + i * 2, 5, 0.5, '#30332f')
    }, 0.9)
    R.make((B_, Lv) => {
      for (const [s, id] of [[-1, ID.FUEL_L], [1, ID.FUEL_R]])
        Lv.live(LIVE.BAR, id, 0, [0, 0, 0], false, () =>
          Lv.with(S.print, () => Lv.card(x + s * 9.4, y - 14, 0.5, 4.4, 44, seg.rect, [0, 0, 1, 1])),
        )
    })
    R.frame(x, y, w, h, { w: 4 })
  }
  // Bearing, distance, heading: the needle that always points at the ship.
  {
    const [x, y, r] = [157, -192, 42]
    const card = kit.A.piece(r * 2, r * 2, (p) => {
      p.circle(0, 0, r, FACE)
      p.ticks(0, 0, r - 4, r - 0.8, range(0, 355, 5), (v) => v, INK, 0.45)
      p.ticks(0, 0, r - 6.5, r - 0.8, range(0, 350, 10), (v) => v, INK, 0.9)
      for (let d = 0; d < 360; d += 30) {
        const t = (d * Math.PI) / 180
        p.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? d / 10, Math.sin(t) * (r - 11.5), Math.cos(t) * (r - 11.5), 5.4, INK, 'center', 700, 0.92, -d)
      }
    })
    R.dial(x, y, r, (p) => p.circle(0, 0, r, FACE), { w: 4.6 })
    R.make((B_, Lv) =>
      Lv.live(LIVE.SPIN, ID.CARD, 1, [x, y, 0], false, () =>
        Lv.with(S.face, () => Lv.move(x, y, 0, () => Lv.disc(r - 0.5, 0.8, card.uv, 32))),
      ),
    )
    R.make((B_) => B_.with(S.yellow, () => B_.poly([[x - 2.4, y + r + 0.5, 3], [x + 2.4, y + r + 0.5, 3], [x, y + r - 5, 3]], [0, 0, 1])))
    R.needle(x, y, ID.SHIP, r - 9, { w: 2.4, tail: 0.75, z: 2.4 })
    R.text('BDHI', x - 47, y + 41, 2.4)
  }
  // The little ones: hydraulics, oil, nozzles, clock, cabin.
  const mini = (x, y, r, title, f, marks, labels, needles, unit) => {
    R.dial(x, y, r, (p) => {
      p.ticks(0, 0, r - 3.4, r - 0.5, marks, f, INK, 0.5)
      p.numbers(0, 0, r - 7, labels, f, 3)
      p.text(title, 0, r * 0.22 + 2, 1.9, DIM)
      if (unit) p.text(unit, 0, -r * 0.42, 1.7, DIM)
    }, { w: 3, h: 4.6, screws: false })
    needles.forEach((id, i) => R.needle(x, y, id, r - 4.5, { w: 1.2, z: 1.8 + i * 0.5, cap: i ? 0 : 1 }))
  }
  mini(247, -160, 20, 'HYD PRESS', SCALE.hyd, range(0, 4000, 500), [0, 1000, 2000, 3000, 4000], [ID.HYD_C, ID.HYD_F], 'PSI')
  mini(247, -212, 20, 'OIL', SCALE.oil, range(0, 100, 10), [0, 50, 100], [ID.OIL_L, ID.OIL_R], 'PSI')
  mini(247, -264, 20, 'NOZZLE', SCALE.noz, range(0, 5, 0.5), [0, 1, 2, 3, 4, 5], [ID.NOZ_L, ID.NOZ_R], 'POSN')
  {
    const [x, y, r] = [312, -248, 27]
    R.dial(x, y, r, (p) => {
      p.ticks(0, 0, r - 2.6, r - 0.5, range(0, 59, 1), (v) => v * 6, INK, 0.35)
      p.ticks(0, 0, r - 4.4, r - 0.5, range(0, 11, 1), (v) => v * 30, INK, 0.9)
      p.numbers(0, 0, r - 8.4, range(1, 12, 1), (v) => v * 30, 4)
    }, { w: 3.4, h: 5 })
    R.needle(x, y, ID.HOUR, r - 13, { w: 2, z: 1.4 })
    R.needle(x, y, ID.MIN, r - 6, { w: 1.6, z: 1.9, cap: 0 })
    R.needle(x, y, ID.SEC, r - 4, { w: 0.8, z: 2.4, cap: 0, style: S.yellow })
  }
  mini(364, -226, 19, 'CABIN ALT', SCALE.cabin, range(0, 50, 5), [0, 10, 20, 30, 40, 50], [ID.CABIN], 'X1000')
  mini(364, -274, 19, 'G', (v) => (v - 1) * 36, range(-2, 8, 1), [-2, 0, 2, 4, 6, 8], [ID.G])
  R.button(130, -262, 18, 12, 'WING\nSWEEP', { mm: 2.2 })
  R.button(155, -262, 18, 12, 'LAUNCH\nBAR', { mm: 2.2 })
  R.button(180, -262, 18, 12, 'BALL', { lamp: ID.L_BALL, ink: GREEN, mm: 3 })
  R.button(205, -262, 18, 12, 'WHEELS', { lamp: ID.L_WHEELS, ink: RED, mm: 3, gain: 12 })
  R.toggle(130, -305, 1, { label: 'FUEL FEED', mm: 2.1 })
  R.toggle(168, -305, 0, { label: 'DUMP', mm: 2.1 })
  R.toggle(206, -305, -1, { label: 'REFUEL PROBE', mm: 2.1 })
  R.knob(312, -306, 7, -30, { label: 'QTY SEL' })
  R.finish(M)

  /* ---- middle: VDI above HSD ------------------------------------------ */
  const scope = (o, title, keys) => {
    const P = new Panel(kit, {
      corners: [[-99, o.y - o.h / 2 - 20], [99, o.y - o.h / 2 - 20], [99, o.y + o.h / 2 + 14], [-99, o.y + o.h / 2 + 14]],
      r: 7, base: '#2b3034', t: 6, screws: false,
    })
    P.art((p) => p.rect(o.x, o.y, o.w + 4, o.h + 4, '#020303', 6))
    P.frame(o.x, o.y, o.w, o.h, { w: 7, h: 7, r: 7 })
    P.text(title, 0, o.y - o.h / 2 - 13.4, 2.8, DIM)
    keys.forEach(([s, side], i) => {
      const yy = o.y + o.h / 2 - 16 - Math.floor(i / 2) * 34
      P.knob(side * 90, yy - 6, 5.2, i * 47 - 60, { h: 8 })
      P.text(s, side * 90, yy + 4, 1.9)
    })
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) P.screw(sx * 92, o.y + sy * (o.h / 2 + 8), 2.8)
    P.finish(M)
  }
  scope(VDI, 'VERTICAL DISPLAY INDICATOR', [['BRT', -1], ['CONT', 1], ['TRIM', -1], ['FOCUS', 1]])
  scope(HSD, 'HORIZONTAL SITUATION DISPLAY', [['BRT', -1], ['CONT', 1], ['CRS', -1], ['HDG', 1]])
  {
    const P = new Panel(kit, { corners: [[-99, -478], [99, -478], [99, -371], [-99, -371]], r: 5, base: '#31373b' })
    P.text('DISPLAY CONTROL', 0, -379, 3)
    P.text('MODE', -70, -391, 2.4, DIM)
    ;[['T.O.'], ['CRUISE', ID.L_CRUISE], ['A/A'], ['A/G'], ['LDG', ID.L_LDG]].forEach(([t, id], i) =>
      P.button(-72 + i * 36, -402, 30, 13, t, { lamp: id, ink: id ? GREEN : DIM, mm: 3.4 }),
    )
    P.text('STEER CMD', -58, -418, 2.4, DIM)
    ;['TACAN', 'DEST', 'AWL/PCD', 'VEC', 'MAN'].forEach((t, i) => P.button(-72 + i * 36, -429, 30, 11, t, { mm: 2.8 }))
    P.toggle(-66, -458, 1, { label: 'VDI', mm: 2.2 })
    P.toggle(-33, -458, 1, { label: 'HUD', mm: 2.2 })
    P.toggle(0, -458, 1, { label: 'HSD', mm: 2.2 })
    P.knob(40, -457, 7, 30, { label: 'PITCH LAD' })
    P.knob(74, -457, 7, -70, { label: 'HUD BRT' })
    P.finish(M)
  }

  /* ---- by the left knee: gear ------------------------------------------ */
  {
    const P = new Panel(kit, { corners: [[-392, -478], [-103, -478], [-103, -337], [-392, -337]], r: 5, base: '#525b62' })
    const gx = -262
    P.art((p) => {
      p.shade(gx, -392, 34, 0.6, 0.6, 1.3)
      p.rect(gx, -390, 11, 76, '#050505', 5)
      p.frame(gx, -390, 18, 84, '#8f9698', 0.6, 8)
      p.text('LDG\nGEAR', gx - 27, -386, 4.6)
      p.text('UP', gx - 17, -358, 3.4)
      p.text('DN', gx - 17, -424, 3.4)
    })
    P.guard(-345, -372, 'EMERG JETT', S.red)
    P.toggle(-318, -440, 1, { label: 'HOOK BYPASS', mm: 2.2, on: 'CARRIER', off: 'FIELD' })
    P.toggle(-215, -366, 1, { label: 'ANTI SKID', mm: 2.2, on: 'BOTH', off: 'OFF' })
    P.toggle(-175, -366, 1, { label: 'NOSE STRUT', mm: 2.2, on: 'EXT', off: 'KNEEL' })
    P.toggle(-135, -366, -1, { label: 'LAUNCH BAR', mm: 2.2, on: 'ABORT', off: 'NORM' })
    P.art((p) => {
      p.rect(-172, -430, 126, 66, '#d9dccf', 1)
      p.frame(-172, -430, 126, 66, '#55584f', 0.6, 1)
      p.text('CASE I RECOVERY', -172, -403, 4, '#1b1d1c', 'center', 700)
      const row = (i, a, b) => {
        p.text(a, -230, -411 - i * 7, 3.2, '#1b1d1c', 'left', 600)
        p.text(b, -114, -411 - i * 7, 3.2, '#1b1d1c', 'right', 700)
      }
      row(0, 'INITIAL', `${PATTERN.INITIAL_ALT_FT} FT  ${PATTERN.INITIAL_SPEED_KTS} KT`)
      row(1, 'DOWNWIND', `${PATTERN.DOWNWIND_ALT_FT} FT  GEAR FLAP DLC`)
      row(2, 'AOA', `${AIRCRAFT.ONSPEED_AOA_UNITS} UNITS`)
      row(3, 'THE 90', '450-500 FT')
      row(4, 'GROOVE', `${PATTERN.GROOVE_TIME_MIN_S}-${PATTERN.GROOVE_TIME_MAX_S} SEC`)
    })
    P.finish(M)
  }
  /* ---- by the right knee: the hook --------------------------------------- */
  {
    const P = new Panel(kit, { corners: [[103, -478], [392, -478], [392, -337], [103, -337]], r: 5, base: '#525b62' })
    const hx = 262
    P.art((p) => {
      p.shade(hx, -392, 34, 0.6, 0.6, 1.3)
      p.rect(hx, -390, 11, 72, '#050505', 5)
      p.frame(hx, -390, 18, 80, '#c9a227', 1, 8)
      p.text('HOOK', hx + 25, -386, 4.6)
      p.text('UP', hx + 17, -358, 3.4)
      p.text('DN', hx + 17, -422, 3.4)
      p.text('PULL TO TURN - EMER DN', hx, -438, 2.4)
    })
    P.button(330, -362, 28, 13, 'HOOK', { lamp: ID.L_HOOK, ink: AMBER, mm: 4.4 })
    P.tee(335, -410, 26, S.yellow, 'HYD ISOL')
    P.knob(130, -372, 8, -20, { label: 'TACAN CH' })
    P.knob(166, -372, 8, 60, { label: 'VOL' })
    P.toggle(200, -370, 1, { label: 'ICLS', mm: 2.4, on: 'ON', off: 'OFF' })
    P.toggle(228, -370, 1, { label: 'ACL', mm: 2.4, on: 'ON', off: 'STBY' })
    P.knob(135, -430, 11, -50, { label: 'HSD MODE', stops: ['NAV', 'TID', 'ECM'], from: 0 })
    P.knob(180, -430, 11, 0, { label: 'ADI', stops: ['PRI', 'STBY'], from: 15 })
    P.guard(222, -432, 'DUMP')
    P.finish(M)
  }
}

/* ------------------------------------------------------------------ *
 *  Consoles                                                            *
 * ------------------------------------------------------------------ */

/** A plate lying on a console: x right, y forward, z up. */
function consoleMatrix(x, y, z, roll = 0, pitch = 0) {
  const m = new THREE.Matrix4().makeRotationZ((roll * Math.PI) / 180)
  m.multiply(new THREE.Matrix4().makeRotationX(((-90 + pitch) * Math.PI) / 180))
  m.setPosition(x, y, z)
  return m
}

const CX = 0.387
const CY = 0.612
/** Centre of the throttle quadrant's plate, along the aircraft. */
const QUADRANT_Z = -7.255

/** A place on the throttle quadrant, millimetres on its plate, aircraft frame. */
export function onQuadrant(x, y, up = 0) {
  return new THREE.Vector3(x / 1000, y / 1000, up).applyMatrix4(consoleMatrix(-CX, CY, QUADRANT_Z, -5))
}

export function buildLeftConsole(kit) {
  const at = (z, y = CY, pitch = 0) => consoleMatrix(-CX, y, z, -5, pitch)
  const W = 206

  // Forward: fuel management, on the slope up to the panel.
  {
    const P = Panel.rect(kit, W, 116, { base: CONSOLE, density: 0.8 })
    P.text('FUEL MANAGEMENT', 0, 49, 3.4)
    P.toggle(-74, 22, 1, { label: 'WING/EXT', mm: 2.3, on: 'AUTO', off: 'OFF' })
    P.toggle(-37, 22, 1, { label: 'FEED', mm: 2.3, on: 'NORM', off: 'FWD' })
    P.guard(0, 18, 'SHUT OFF L')
    P.guard(34, 18, 'SHUT OFF R')
    P.toggle(72, 22, 0, { label: 'DUMP', mm: 2.3, on: 'ON', off: 'OFF' })
    P.text('INLET RAMPS', -48, -18, 2.8)
    P.toggle(-64, -36, 1, { on: 'AUTO', off: 'STOW' })
    P.toggle(-32, -36, 1, { on: 'AUTO', off: 'STOW' })
    P.knob(24, -34, 9, 20, { label: 'ASYM LMTR' })
    P.knob(68, -34, 9, -40, { label: 'RUD TRIM' })
    P.finish(at(-7.49, CY + 0.014, 14))
  }
  // Flap lever's track, outboard; the throttles' box, inboard.
  {
    const P = Panel.rect(kit, W, 330, { base: CONSOLE, density: 0.8 })
    P.art((p) => {
      p.shade(-74, 40, 30, 0.5, 0.5, 2.4)
      p.rect(-74, 40, 9, 130, '#050505', 4)
      p.text('FLAP', -74, 114, 4)
      p.text('UP', -89, 98, 3)
      p.text('DN', -89, -18, 3)
      for (let i = 0; i <= 7; i++) p.line(-66, 96 - i * 16, -62, 96 - i * 16, INK, 0.6)
      p.shade(18, 20, 120, 0.7, 0.62, 1.2)
      // Slots for the two throttles.
      p.rect(-4, 30, 10, 210, '#040404', 4)
      p.rect(46, 30, 10, 210, '#040404', 4)
      p.text('MIL', 21, 110, 3.4)
      p.text('A/B', 21, 126, 3.4, AMBER)
      p.text('IDLE', 21, -52, 3.4)
      p.text('OFF', 21, -72, 3.4, RED)
      for (let i = 0; i <= 10; i++) p.line(15, 100 - i * 14.5, i % 5 ? 21 : 27, 100 - i * 14.5, INK, 0.5)
      p.text('THROTTLES', 21, 146, 3.4)
      p.text('FRICTION', 78, 112, 2.2)
    })
    P.knob(82, 96, 9, 0)
    P.knob(-74, -60, 8, 30, { label: 'APU' })
    P.toggle(-74, -110, 1, { label: 'ANTI ICE', mm: 2.3, on: 'ON', off: 'AUTO' })
    P.text('THROTTLE MODE', -6, -96, 2.8)
    P.art((p) => {
      p.shade(-18, -124, 9, 0.6)
      p.text('AUTO', -18, -113, 2.2)
      p.text('BOOST', -18, -135, 2.2)
      // The slot the wing-sweep handle runs in.
      p.rect(82, 34, 6, 76, '#050505', 3)
      p.text('WING\nSWEEP', 82, -12, 2.4)
      p.text('20', 92, 66, 2.4)
      p.text('68', 92, 4, 2.4)
    })
    P.button(26, -124, 32, 15, 'AUTO\nTHROT', { lamp: ID.L_APC, ink: GREEN, mm: 3 })
    P.button(72, -124, 30, 15, 'DLC', { lamp: ID.L_DLC, ink: GREEN, mm: 4.4 })
    P.finish(at(QUADRANT_Z))
  }
  // Stability augmentation: three switches and what they answer to.
  {
    const P = Panel.rect(kit, W, 122, { base: CONSOLE, density: 0.8 })
    P.text('AFCS', 0, 53, 3.6)
    P.text('STAB AUG', -50, 42, 3)
    P.toggle(-80, 14, 1, { label: 'PITCH', live: ID.SW_SAS, on: 'ON', off: 'OFF' })
    P.toggle(-50, 14, 1, { label: 'ROLL', live: ID.SW_SAS, on: 'ON', off: 'OFF' })
    P.toggle(-20, 14, 1, { label: 'YAW', live: ID.SW_SAS, on: 'ON', off: 'OFF' })
    P.text('AUTOPILOT', 52, 42, 3)
    P.toggle(22, 14, -1, { label: 'ALT', on: 'ON', off: 'OFF' })
    P.toggle(52, 14, -1, { label: 'HDG', on: 'ON', off: 'OFF' })
    P.toggle(82, 14, -1, { label: 'ENGAGE', on: 'ON', off: 'OFF' })
    P.art((p) => p.line(1, 40, 1, -8, INK, 0.5))
    P.button(-62, -34, 40, 16, 'PITCH STAB', { lamp: ID.L_SASP, ink: AMBER, mm: 3 })
    P.button(-16, -34, 40, 16, 'ROLL STAB', { lamp: ID.L_SASR, ink: AMBER, mm: 3 })
    P.button(30, -34, 40, 16, 'YAW STAB', { lamp: ID.L_SASY, ink: AMBER, mm: 3 })
    P.button(76, -34, 40, 16, 'MACH TRIM', { mm: 3 })
    P.finish(at(-7.022))
  }
  radio(kit, 'V/UHF COMM', '264.0', at(-6.895), W)
  radio(kit, 'TACAN', '073 X', at(-6.785), W)
  {
    const P = Panel.rect(kit, W, 104, { base: CONSOLE, density: 0.7 })
    P.text('ICS', -60, 42, 3)
    P.knob(-76, 14, 9, 20, { label: 'VOL' })
    P.knob(-40, 14, 9, -60, { label: 'AMPL', stops: ['A', 'B', 'E'] })
    P.text('OXYGEN', 42, 42, 3)
    P.toggle(20, 10, 1, { on: 'ON', off: 'OFF' })
    P.knob(62, 12, 11, 90)
    P.tee(0, -32, 40, S.yellow, 'EMER OXY')
    P.finish(at(-6.665))
  }
}

function radio(kit, title, freq, m, W) {
  const P = Panel.rect(kit, W, 104, { base: CONSOLE, density: 0.8 })
  P.text(title, 0, 43, 3.4)
  P.art((p) => {
    p.rect(0, 22, 92, 20, '#040504', 1.5)
    p.text(freq, 0, 22, 11, '#d4672a', 'center', 700, 1)
  })
  P.frame(0, 22, 92, 20, { w: 3, h: 4, r: 1.5 })
  for (let i = 0; i < 4; i++) P.knob(-36 + i * 24, -10, 6.4, i * 70 - 90, { h: 9 })
  P.knob(-82, 14, 9, -40, { label: 'VOL' })
  P.knob(82, 14, 9, 30, { label: 'SQL' })
  P.knob(-64, -34, 8, 0, { label: '' })
  P.toggle(82, -32, 1, {})
  ;['T/R', 'ADF', 'G', 'PRE'].forEach((t, i) => P.button(-30 + i * 23, -36, 19, 11, t, { mm: 3 }))
  P.finish(m)
}

/** The lights a pilot scans when the horn goes: legend, live value, colour. */
const CAUTIONS = [
  ['L GEN'], ['R GEN'], ['OIL PRESS'], ['BLEED DUCT'],
  ['L FUEL PRESS'], ['R FUEL PRESS'], ['L INLET'], ['R INLET'],
  ['FUEL LOW'], ['WSHLD HOT'], ['RAMPS'], ['EMERG JETT'],
  ['PITCH STAB', ID.L_SASP], ['ROLL STAB', ID.L_SASR], ['YAW STAB', ID.L_SASY], ['AUTO PILOT'],
  ['FLAP'], ['WING SWEEP'], ['SPOILERS'], ['HZ TAIL AUTH'],
  ['RUDDER AUTH'], ['LADDER'], ['LAUNCH BAR'], ['CADC'],
  ['HYD PRESS'], ['TRANS/RECT'], ['OBOGS'], ['SPD BRK', ID.L_BRAKE, GREEN],
]

export function buildRightConsole(kit) {
  const at = (z, y = CY, pitch = 0) => consoleMatrix(CX, y, z, 5, pitch)
  const W = 206
  {
    const P = Panel.rect(kit, W, 128, { base: '#26292c', density: 0.95 })
    P.text('CAUTION   ADVISORY', 0, 57, 3)
    CAUTIONS.forEach(([t, id, c], i) => {
      const x = -72 + (i % 4) * 48
      const y = 43 - Math.floor(i / 4) * 15.6
      P.button(x, y, 45, 13, t, { lamp: id, ink: id ? (c ?? AMBER) : '#5d4a26', mm: 3.1 })
    })
    P.finish(at(-7.49, CY + 0.03, 24))
  }
  {
    const P = Panel.rect(kit, W, 150, { base: CONSOLE, density: 0.8 })
    P.text('MASTER LIGHT', 0, 66, 3.4)
    P.knob(-74, 34, 9.5, 20, { label: 'INSTRUMENT' })
    P.knob(-25, 34, 9.5, 40, { label: 'CONSOLE' })
    P.knob(25, 34, 9.5, -30, { label: 'FORMATION' })
    P.knob(74, 34, 9.5, 60, { label: 'ACM' })
    P.toggle(-80, -12, 1, { label: 'WING', on: 'BRT', off: 'DIM' })
    P.toggle(-48, -12, 1, { label: 'TAIL', on: 'BRT', off: 'DIM' })
    P.toggle(-16, -12, 1, { label: 'FLASH', on: 'ON', off: 'OFF' })
    P.toggle(16, -12, -1, { label: 'ANTI-COLL', on: 'ON', off: 'OFF' })
    P.toggle(48, -12, 1, { label: 'HOOK LT', on: 'CARRIER', off: 'FIELD' })
    P.toggle(80, -12, -1, { label: 'TAXI', on: 'ON', off: 'OFF' })
    P.knob(-60, -54, 8, 10, { label: 'FLOOD', stops: ['OFF', 'MED', 'BRT'] })
    P.toggle(0, -54, 1, { label: 'EXT LT MASTER', on: 'ON', off: 'OFF' })
    P.button(60, -52, 40, 15, 'IND LT TEST', { mm: 2.8 })
    P.finish(at(-7.345))
  }
  {
    const P = Panel.rect(kit, W, 150, { base: CONSOLE, density: 0.8 })
    P.text('ENVIRONMENT', 0, 66, 3.4)
    P.knob(-62, 26, 14, -20, { label: 'TEMP', stops: ['COOL', '', 'WARM'] })
    P.toggle(-14, 26, 1, { label: 'CABIN PRESS', on: 'NORM', off: 'DUMP' })
    P.toggle(26, 26, 1, { label: 'AIR SOURCE', on: 'BOTH', off: 'RAM' })
    P.toggle(70, 26, 1, { label: 'WSHLD', on: 'AIR', off: 'OFF' })
    P.text('MASTER GEN', -48, -14, 2.8)
    P.toggle(-68, -38, 1, { on: 'NORM', off: 'OFF' })
    P.toggle(-32, -38, 1, { on: 'NORM', off: 'OFF' })
    P.guard(12, -40, 'EMERG GEN')
    P.knob(62, -40, 11, 60, { label: 'COMPASS', stops: ['DG', 'SLV', 'COMP'] })
    P.finish(at(-7.19))
  }
  radio(kit, 'ARA-63  ICLS', 'CH 11', at(-7.06), W)
  radio(kit, 'IFF', '1200', at(-6.95), W)
  {
    const P = Panel.rect(kit, W, 210, { base: CONSOLE, density: 0.7 })
    P.text('HYD TRANSFER PUMP', -46, 94, 2.8)
    P.guard(-70, 62, '')
    P.toggle(-24, 62, 1, { on: 'NORM', off: 'SHUTOFF' })
    P.text('DEFOG', 52, 94, 2.8)
    P.knob(52, 62, 12, -10)
    P.tee(-48, 0, 46, S.yellow, 'EMERG FLT HYD')
    P.knob(48, -2, 10, 40, { label: 'SEAT' })
    P.art((p) => {
      p.rect(0, -64, 170, 44, '#17191b', 2)
      p.text('WARNING', 0, -50, 5, RED, 'center', 700)
      p.text('THIS AIRCRAFT CONTAINS A CANOPY REMOVAL\nSYSTEM CONTAINING AN EXPLOSIVE CHARGE', 0, -68, 2.9)
    })
    P.finish(at(-6.78))
  }
}

/** The strip of switches under the combiner that faces the pilot. */
export function buildAcmPanel(kit, m) {
  const P = new Panel(kit, {
    corners: [[-102, -23], [102, -23], [98, 22], [-98, 22]], r: 5, base: '#17191a', t: 1.6, density: 1.1,
  })
  P.text('MASTER ARM', -72, 15.5, 2.6)
  P.guard(-72, -4, '')
  P.button(-34, 3, 34, 15, 'MASTER\nCAUTION', { ink: '#6d4d1b', mm: 3 })
  P.button(6, 3, 24, 15, 'WHEELS', { lamp: ID.L_WHEELS, ink: RED, mm: 3.6, gain: 14 })
  P.button(36, 3, 26, 15, 'LDG GEAR', { lamp: ID.L_GEAR, ink: RED, mm: 2.9, gain: 12 })
  ;['HOT\nTRIG', 'SEL', 'SW\nCOOL', 'MSL\nPREP'].forEach((t, i) => P.button(-34 + i * 21, -13.5, 17, 9.5, t, { mm: 2 }))
  P.toggle(68, -4, 1, { label: 'GUN RATE', mm: 2.2 })
  P.knob(88, -2, 5, 40, { h: 8 })
  P.finish(m)
}

/** The pilot's kneeboard: the page he would really have up. */
export function buildKneeboard(kit, m) {
  const { B, A } = kit
  const page = A.piece(120, 170, (p) => {
    p.fill('#d9dacd')
    p.age(120, 170, 0.6)
    const ink = '#20262b'
    p.rect(0, 77, 112, 11, '#20262b')
    p.text('CASE I  -  CVN-73', 0, 77, 5, '#e6e7dc', 'center', 700)
    const rows = [
      ['INITIAL', `${PATTERN.INITIAL_ALT_FT}' / ${PATTERN.INITIAL_SPEED_KTS} KT`],
      ['INBOUND', 'HOOK DOWN  SAS ON'],
      ['BREAK', `${PATTERN.BREAK_BANK_DEG}\u00b0  SPD BRK  IDLE`],
      ['UNDER 280', 'GEAR DOWN'],
      ['UNDER 225', 'SLATS / FLAPS  DLC'],
      ['DOWNWIND', `${PATTERN.DOWNWIND_ALT_FT}'  ${AIRCRAFT.ONSPEED_AOA_UNITS} UNITS`],
      ['THE 90', "450' - 500'"],
      ['3/4 MILE', `${PATTERN.GLIDESLOPE_INTERCEPT_ALT_FT}'  CALL THE BALL`],
      ['GROOVE', `${PATTERN.GROOVE_TIME_MIN_S} - ${PATTERN.GROOVE_TIME_MAX_S} SEC`],
    ]
    rows.forEach(([a, b], i) => {
      const y = 62 - i * 12.4
      p.line(-54, y - 6.2, 54, y - 6.2, '#8d907f', 0.4)
      p.text(a, -53, y, 4.4, ink, 'left', 700)
      p.text(b, 53, y, 4.4, ink, 'right', 600)
    })
    p.text('MEATBALL  LINEUP  ANGLE OF ATTACK', 0, -73, 4, '#7c1d17', 'center', 700)
  }, 0.8)
  const mm = m.clone().multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001))
  B.at(mm, () => {
    B.with(S.black, () => B.box(132, 186, 5, 1.2))
    B.with({ ...S.print, rough: 0.75 }, () => B.card(0, -3, 2.9, 120, 170, page.rect))
    B.with(S.metal, () => {
      B.move(0, 86, 4, () => B.box(70, 9, 4, 1))
      B.rod([-26, 89, 7], [26, 89, 7], 2.2, 2.2, 8)
    })
  })
}
