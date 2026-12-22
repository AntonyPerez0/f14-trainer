#!/usr/bin/env node
/**
 * The head-up display: where it is, and that it is a Tomcat's.
 *
 *   node scripts/test-hud.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * The symbology was once drawn edge to edge across the window, which made it a
 * game overlay; then on a framed sheet of combiner glass, with airspeed and
 * altitude in boxes, which made it some other aeroplane's. The F-14A and B throw
 * a landing picture with neither of those numbers in it straight onto the
 * windscreen. Every one of those versions looked perfectly plausible on screen.
 *
 * So what is checked here is angles and facts: how big the field is, what trims
 * it, what each scale reads, and that the things which are not on the real
 * display have not crept back.
 */

import {
  FRAME, HUD_DEPRESSION_DEG, HUD_FIELD_DEG, LDG, OPENING, PITCH_LINES, bracketY, fitting, headingBand, headingMarks,
  inField, inOpening, outline, outside, pxPerDeg, raltY, vsiY,
} from '../src/hud/combiner.js'
import { strokeText, strokeWidth } from '../src/hud/strokeFont.js'
import { openingPoints, VIEW_EYE_M } from '../src/cockpit/pitLayout.js'
import { aoaLamps } from '../src/cockpit/indexer.js'
import { VIEW_SETUP } from '../src/scene/viewControl.js'
import { HUD } from '../src/hud/HUD.js'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e

console.log('\n--- sizes are angles ---')
{
  const H = 1000
  const exact = ((H / 2) * Math.tan(Math.PI / 180)) / Math.tan((29 * Math.PI) / 180)
  truthy(near(pxPerDeg(58, H), exact), `a degree is the tangent ratio (${exact.toFixed(1)} px of ${H})`)
  const m = Math.tan((35 * Math.PI) / 180) / Math.tan((15 * Math.PI) / 180)
  truthy(near(pxPerDeg(30, H) / pxPerDeg(70, H), m), `and zooming in grows it by exactly the magnification (${m.toFixed(2)}x)`)
  for (const fov of [VIEW_SETUP.cockpit.fovRange[0], 58, VIEW_SETUP.cockpit.fovRange[1]]) {
    const f = (HUD_FIELD_DEG * pxPerDeg(fov, H)) / H
    truthy(f > 0.18 && f < 0.75, `at ${fov} deg of view the field is ${(f * 100).toFixed(0)}% of the window`)
  }
}

console.log('\n--- the field and the frame ---')
{
  truthy(HUD_FIELD_DEG === 20, 'the projector covers twenty degrees')
  truthy(HUD_DEPRESSION_DEG === 5, 'and its middle, with the aircraft symbol, is five below the datum line')
  // On speed: 7 to 8 degrees nose up on a 3.5 degree path.
  const down = -(7.8 + 3.5)
  truthy(inField(0, down) && inOpening(0, down), 'so the velocity vector is on the glass on an approach, 11.3 degrees below the nose')
  truthy(!inField(0, 6) && !inField(11, -5), 'and what is outside the circle is not drawn')
  truthy(inOpening(0, 0) && inOpening(12, -4) && !inOpening(13, 0), 'the opening is a rounded hole a dozen degrees either side')
  // It once stopped at nine degrees, under ten more of solid plate.
  truthy(inOpening(0, 16) && inOpening(8, 12) && !inOpening(0, 17), 'that runs up to sixteen degrees, where the canopy bow is')
  const over = FRAME.centreDeg + FRAME.halfHDeg - OPENING.centreDeg - OPENING.halfHDeg
  truthy(over > 1 && over < 4, `with ${over.toFixed(1)} degrees of metal over it and ${(FRAME.halfWDeg - OPENING.halfWDeg).toFixed(1)} beside it`)
  let within = true
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2
    const [u, v] = outline(OPENING, a)
    const [U, V] = outline(FRAME, a)
    if (Math.hypot(u, v + 0.08) >= Math.hypot(U, V + 0.08) && v > -0.28) within = false
  }
  truthy(within, 'with metal all the way round it')
}

console.log('\n--- everything fixed on the glass is in view ---')
{
  for (const [name, w, h] of [['a desk, 1280 x 720', 1280, 720], ['a telephone, 844 x 390', 844, 390], ['one held upright, 390 x 844', 390, 844], ['a small laptop, 1024 x 600', 1024, 600]]) {
    const ppd = pxPerDeg(VIEW_SETUP.cockpit.fov, h)
    const f = fitting(ppd)
    const d = f.digitPx / ppd
    const k = f.spread
    const pts = [
      ['heading figure', 15 * LDG.heading.perDeg * k, f.headingY + d / 2],
      ['+1 on the left', (LDG.vsi.labelX + 0.35) * k - strokeWidth('+1') * d, vsiY(1000) * k],
      ['bottom of the left scale', LDG.vsi.x * k, vsiY(-1500) * k],
      ['0 on the right', (LDG.ralt.labelX - 0.3) * k + strokeWidth('0') * d, raltY(0) * k - d / 2],
      ['top of the right scale', LDG.ralt.x * k, raltY(1400) * k],
    ]
    let worst = 0
    let all = true
    for (const [, x, y] of pts) {
      worst = Math.max(worst, Math.hypot(x, y))
      if (!inField(x, y - HUD_DEPRESSION_DEG) || !inOpening(x, y - HUD_DEPRESSION_DEG)) all = false
    }
    truthy(all, `on ${name} the furthest is ${worst.toFixed(1)} degrees out of ${HUD_FIELD_DEG / 2}, and inside the frame`)
    truthy(f.digitPx >= 8, `with figures ${f.digitPx.toFixed(1)} px tall`)
    const pitch = f.headingEvery * LDG.heading.perDeg * k * ppd
    // Half a figure of air, or two numbers side by side read as one.
    truthy(strokeWidth('23') * f.digitPx < pitch - f.digitPx / 2, `and the heading figures, every ${f.headingEvery} degrees, stand apart (${(strokeWidth('23') * f.digitPx).toFixed(0)} px in ${pitch.toFixed(0)})`)
    truthy((f.headingY - (LDG.heading.y + 0.2) * k - d / 2) * ppd > 1, 'and stand clear of the marks under them')
    truthy(LDG.heading.y * k - HUD_DEPRESSION_DEG > 0, 'with the whole scale above the datum line, against the sky')
    void w
  }
  // The smallest telephone there is. The figures cannot get any smaller, so there
  // have to be fewer of them.
  const f = fitting(pxPerDeg(VIEW_SETUP.cockpit.fov, 320))
  const air = f.headingEvery * LDG.heading.perDeg * f.spread * pxPerDeg(VIEW_SETUP.cockpit.fov, 320) - strokeWidth('23') * f.digitPx
  truthy(f.headingEvery === 20 && air > f.digitPx / 2, `on one of 568 x 320 the headings go up in twenties, ${air.toFixed(0)} px apart`)
  truthy(fitting(pxPerDeg(58, 1080)).spread === 1, 'on a full-size screen nothing is moved from where the aeroplane has it')
}

console.log('\n--- cutting a line round a box ---')
{
  const box = [-1, -1, 1, 1]
  const s = (a, b) => JSON.stringify(outside(a, b, box))
  truthy(s([-3, 0], [3, 0]) === s([0, -3], [0, 3]) && outside([-3, 0], [3, 0], box).length === 2, 'one that goes right through is left in two pieces')
  truthy(outside([-0.5, 0], [0.5, 0.2], box).length === 0, 'one inside is gone')
  truthy(s([-3, 2], [3, 2]) === '[[0,1]]' && s([2, -3], [5, 0]) === '[[0,1]]', 'and one that misses is not touched')
}

console.log('\n--- the scales read what they say ---')
{
  truthy(vsiY(0) === 0 && vsiY(1000) > 0 && near(vsiY(1000), -vsiY(-1000)), 'level flight is level with the symbol')
  truthy(vsiY(-9000) === vsiY(-1500), 'and the caret stops at the end of its scale')
  truthy(near(raltY(1000), 0) && raltY(0) < raltY(600), 'a thousand feet is level with the symbol, the sea at the bottom')
  const m = headingMarks(231)
  truthy(m.length === 7 && near(m[3].x, -LDG.heading.perDeg), 'seven heading marks, the nearest in the middle')
  truthy(m.filter((x) => x.label).map((x) => x.label).join() === '22,23,24', 'figures on the tens, two of them dropped from the front: 22 23 24')
  truthy(headingMarks(231, 20).map((x) => x.label).filter(Boolean).join() === '22,24' && [0, 95, 268].every((d) => headingMarks(d, 20).some((x) => x.label)), 'where there is no room, every other one of them, and never none')
  truthy(headingMarks(2).some((x) => x.label === '35') && headingMarks(2).some((x) => x.label === '0'), 'and north is 0 with 35 to the left of it')
  truthy(PITCH_LINES.includes(5) && PITCH_LINES.includes(-30) && !PITCH_LINES.includes(35), 'pitch lines every five degrees to thirty, then every ten')
  truthy(bracketY(15, 15) === 0, 'on speed the E is level with the wing')
  truthy(bracketY(17, 15) < 0 && bracketY(13, 15) > 0, 'slow and it sinks, fast and it rises')
}

console.log('\n--- the lettering ---')
{
  let missing = ''
  let box = 0
  for (const c of '0123456789+-.NESWRGCI') {
    let n = 0
    strokeText(c, 0, 0, 6, (x, y) => {
      n++
      box = Math.max(box, Math.abs(x) - 2.01, Math.abs(y) - 3.01)
    })
    if (!n) missing += c
  }
  truthy(!missing, 'every character a display needs can be drawn')
  truthy(box < 1.4, 'and stays in its cell')
}

console.log('\n--- one rule for all the angle-of-attack lamps ---')
{
  const say = (u) => {
    const l = aoaLamps(u)
    return `${l.slow ? 'S' : ''}${l.on ? 'O' : ''}${l.fast ? 'F' : ''} ${l.light}`
  }
  const table = [[17, 'S green'], [15.8, 'SO amber'], [15, 'O amber'], [14.6, 'O amber'], [14.2, 'OF amber'], [13, 'F red']]
  for (const [u, want] of table) truthy(say(u) === want, `${u} units: ${say(u)}`)
}

console.log('\n--- drawn, from the seat ---')
{
  // A canvas that remembers where the beam went.
  const make = () => {
    const strokes = []
    const clips = []
    const wiped = []
    let path = []
    const g = {
      setTransform() {}, clearRect: (...r) => wiped.push(r), save() {}, restore() {}, clip: () => clips.push(path.slice()), rect() {}, arc() {}, fill() {}, fillText: (t) => texts.push(t),
      beginPath: () => (path = []), closePath() {}, fillRect() {},
      moveTo: (x, y) => path.push([x, y, 1]), lineTo: (x, y) => path.push([x, y, 0]),
      stroke: () => strokes.push(path.slice()),
    }
    const texts = []
    return { g, strokes, texts, clips, wiped }
  }
  let W = 1280
  let H = 720
  const shot = (over = {}, lookYaw = 0, { seat = 0, approach = null } = {}) => {
    const { g, strokes, texts, clips, wiped } = make()
    const hud = Object.create(HUD.prototype)
    Object.assign(hud, { ctx: g, dpr: 1, enabled: true, w: W, h: H, _v: new THREE.Vector3(), _p: new THREE.Vector3() })
    const state = {
      pitchDeg: 7, rollDeg: 0, headingDeg: 231, aoaUnits: 15, vsFpm: -700, aglFt: 360, kcas: 134, altFt: 360, gearNorm: 1,
      position: new THREE.Vector3(0, 110, 0), ...over,
    }
    state.quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler((state.pitchDeg * Math.PI) / 180, (-state.headingDeg * Math.PI) / 180, (-state.rollDeg * Math.PI) / 180, 'YXZ'))
    const h = (state.headingDeg * Math.PI) / 180
    state.velocity = new THREE.Vector3(Math.sin(h), Math.tan((-3.5 * Math.PI) / 180), -Math.cos(h)).multiplyScalar(68)
    const camera = new THREE.PerspectiveCamera(58, W / H, 0.1, 1e5)
    camera.position.set(VIEW_EYE_M.x, VIEW_EYE_M.y + seat, VIEW_EYE_M.z).applyQuaternion(state.quaternion).add(state.position)
    camera.quaternion.copy(state.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), lookYaw))
    camera.updateMatrixWorld()
    hud.draw({ state, camera, cockpit: true, approach })
    return { hud, strokes, texts, clips, wiped, camera, state }
  }
  const on = shot()
  const n = on.hud._lines.length
  truthy(n > 40, `an approach draws ${n} strokes and ${on.hud._dots.length} dots`)
  truthy(on.texts.length === 0, 'and prints nothing: no boxes, no typeface')
  // The velocity vector is a place in the world.
  const p = on.camera.position.clone().add(on.state.velocity.clone().normalize().multiplyScalar(4000)).project(on.camera)
  const vx = (p.x * 0.5 + 0.5) * W
  const vy = (-p.y * 0.5 + 0.5) * H
  const ring = on.hud._lines.find((l) => l.length === 34)
  let cx = 0
  let cy = 0
  for (let i = 0; i < 32; i += 2) {
    cx += ring[i] / 16
    cy += ring[i + 1] / 16
  }
  truthy(Math.hypot(cx - vx, cy - vy) < 0.5, 'the velocity vector is on the point the aeroplane is going to')
  // Airspeed and altitude change nothing at all.
  const same = (a, b) => JSON.stringify(a.hud._lines) === JSON.stringify(b.hud._lines)
  truthy(same(on, shot({ kcas: 350, altFt: 12000 })), 'airspeed and barometric altitude make no difference to it')
  truthy(!same(on, shot({ vsFpm: 300 })) && !same(on, shot({ aglFt: 700 })), 'sink rate and radar altitude do')
  truthy(shot({ gearNorm: 0 }).hud._lines.length < n, 'the E goes with the wheels')
  // Look over your shoulder and there is no HUD.
  truthy(!shot({}, 1.6).hud._lines, 'looking ninety degrees left, it is not there')
  // What the coaming hides is hidden. Sit at the bottom of the seat's travel and
  // the vector goes behind the weapons panel; it used to be drawn on it.
  const seen = ({ clips }, x, y) => clips.every((poly) => {
    let inside = false
    poly.forEach(([ax, ay], i) => {
      const [bx, by] = poly[(i + 1) % poly.length]
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
    })
    return inside
  })
  const low = shot({}, 0, { seat: -0.09 })
  const top = Math.min(...on.hud._lines.flatMap((l) => l.filter((_, i) => i % 2)))
  truthy(on.clips.length === 3 && seen(on, vx, vy) && seen(on, W / 2, top), 'trimmed by the field, the frame and the coaming, with the vector clear of all three')
  truthy(!seen(low, vx, vy) && seen(low, W / 2, top), 'with the seat run down the vector is behind the coaming, and the heading is not')

  // Nothing but the heading is ever drawn where the heading is.
  let runs = 0
  for (const [w, h] of [[1280, 720], [844, 390], [390, 844], [1920, 1080], [1024, 600]]) {
    W = w
    H = h
    const ppd = pxPerDeg(58, H)
    const f = fitting(ppd)
    const [[l, b, r, t]] = headingBand(f, ppd)
    const y0 = H / 2 + Math.tan((HUD_DEPRESSION_DEG * Math.PI) / 180) * (H / 2) / Math.tan((29 * Math.PI) / 180)
    // A pixel in from the edge: the edge is where the lines are allowed to stop.
    const box = [W / 2 + l * ppd + 1, y0 - t * ppd + 1, W / 2 + r * ppd - 1, y0 - b * ppd - 1]
    const count = (o) => {
      let n = 0
      for (const p of o.hud._lines)
        for (let i = 0; i + 3 < p.length; i += 2) {
          const left = outside([p[i], p[i + 1]], [p[i + 2], p[i + 3]], box)
          if (left.reduce((s, [a, c]) => s + c - a, 0) < 1 - 1e-6) n++
        }
      return n
    }
    const own = count(shot({ pitchDeg: 0 }))
    if (!own) runs = NaN
    for (let pitchDeg = 0; pitchDeg <= 18; pitchDeg += 0.5) for (const rollDeg of [0, -28, 60]) if (count(shot({ pitchDeg, rollDeg })) !== own) runs++
  }
  W = 1280
  H = 720
  truthy(runs === 0, 'and no pitch line or its figures runs into the heading, at five sizes, level or banked')

  // Seven degrees up puts the end of the +10 line level with 1600 ft on the scale.
  let figure = 0
  strokeText('+10', 0, 0, 1, (x, y, start) => (figure += start ? 1 : 0))
  const drawn = (aglFt) => shot({ aglFt }).hud._lines.length
  truthy(drawn(1300) - drawn(1600) === figure, 'a pitch figure that would run into the radar altitude caret is left out, and only that one')

  // The trainer's own box lies over the pane when you look round at the ship.
  globalThis.document = { getElementById: () => null }
  globalThis.window = { innerWidth: W }
  const ball = { rangeToRampFt: 2400, lineupDeg: 0.3, lineupFt: 4, ballNorm: 0, deck: { z: 80 } }
  const w = shot({}, 0.65, { approach: ball }).wiped
  truthy(w.length === 2 && w[1][2] === 130 && w[1][3] === 150, 'and it is wiped from under the BALL box before that is drawn')
  truthy(openingPoints(40).every((q) => q.every(Number.isFinite)), 'and the rim it is trimmed to is a real piece of metal')
}

console.log('\n--- and nothing has crept back ---')
{
  const src = readFileSync(join(ROOT, 'src/hud/HUD.js'), 'utf8')
  const pane = src.slice(src.indexOf('  _windscreen('), src.indexOf('  /**\n   * Airspeed, altitude and heading'))
  truthy(pane.length > 1000 && !/kcas|altFt|fillText/.test(pane), 'the windscreen format never reads airspeed or barometric altitude')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall HUD checks passed\n')
process.exit(fails ? 1 : 0)
