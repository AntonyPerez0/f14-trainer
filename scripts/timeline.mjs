#!/usr/bin/env node
/**
 * Fly the pattern and print everything about it: how long each leg takes, how
 * far it covers, how fast, how steep, and how hard it manoeuvres.
 *
 *   node scripts/timeline.mjs
 *
 * Not a pass/fail test — `test-rails.mjs` does that. This is the instrument you
 * read when the question is "does any of this feel like the right size", which
 * is a question about times and distances rather than about single gate values.
 */

import { Carrier } from '../src/world/Carrier.js'
import { RailsFlight } from '../src/rails/RailsFlight.js'
import { CARRIER, PATTERN, SIM, AIRCRAFT } from '../src/config/constants.js'
import { NM_TO_FT, M_TO_FT } from '../src/util/units.js'

const carrier = new Carrier()
const jet = new RailsFlight(carrier)

const DT = SIM.DT
let t = 0
const legs = new Map()
let prev = { x: jet.position.x, z: jet.position.z }
let last = jet.leg.id

const samples = []

for (let i = 0; i < 120 * 400; i++) {
  carrier.update(DT)
  jet.step(DT)
  t += DT

  const id = jet.leg.id
  const groundFt = Math.hypot(jet.position.x - prev.x, jet.position.z - prev.z) * M_TO_FT
  prev = { x: jet.position.x, z: jet.position.z }

  if (!legs.has(id)) {
    legs.set(id, {
      id,
      t0: t,
      groundFt: 0,
      alt0: jet.altFt,
      kt0: jet.ktas,
      maxBank: 0,
      maxVs: 0,
      minVs: 0,
      turned0: jet.turnedDeg,
      ship0: { ...jet.nav.ship },
    })
  }
  const L = legs.get(id)
  L.groundFt += groundFt
  L.t1 = t
  L.alt1 = jet.altFt
  L.kt1 = jet.ktas
  L.turned1 = jet.turnedDeg
  L.ship1 = { ...jet.nav.ship }
  L.deck1 = { ...jet.nav.deck }
  if (Math.abs(jet.bankDeg) > Math.abs(L.maxBank)) L.maxBank = jet.bankDeg
  L.maxVs = Math.max(L.maxVs, jet.vsFpm)
  L.minVs = Math.min(L.minVs, jet.vsFpm)

  samples.push({
    t,
    id,
    bank: jet.bankDeg,
    alt: jet.altFt,
    kt: jet.ktas,
    vs: jet.vsFpm,
    hdg: jet.headingDeg,
    pitch: jet.state.pitchDeg,
    aoa: jet.state.aoaUnits,
  })

  if (id !== last) last = id
  if (jet.isComplete) break
}

const f = (n, d = 0) => n.toFixed(d).padStart(7)

console.log(`\n${'='.repeat(78)}`)
console.log('  PATTERN TIMELINE')
console.log(`${'='.repeat(78)}\n`)
console.log(
  '  leg              t0     dur    ground     alt        kt     turned   bank',
)
console.log(`  ${'-'.repeat(74)}`)
for (const L of legs.values()) {
  const dur = L.t1 - L.t0
  console.log(
    `  ${L.id.padEnd(14)}${f(L.t0, 1)}s${f(dur, 1)}s ` +
      `${f(L.groundFt / NM_TO_FT, 2)}nm  ${f(L.alt0, 0)}→${L.alt1.toFixed(0).padStart(4)} ` +
      `${f(L.kt0, 0)}→${L.kt1.toFixed(0).padStart(3)} ` +
      `${f(L.turned1 - L.turned0, 0)}°  ${f(L.maxBank, 1)}°`,
  )
}

const total = t
console.log(`\n  total, initial to stop: ${total.toFixed(1)} s`)

/* ---- the sizes everything else is measured against ------------------- */
console.log(`\n${'-'.repeat(78)}`)
console.log('  SCALE')
console.log(`${'-'.repeat(78)}`)
const rows = [
  ['carrier length', CARRIER.HULL_LENGTH_FT, 'ft', 'Nimitz LOA 1,092 ft'],
  ['flight deck width', CARRIER.DECK_WIDTH_FT, 'ft', 'Nimitz 252 ft'],
  ['deck above water', CARRIER.DECK_HEIGHT_FT, 'ft', '~63 ft'],
  ['angled deck', CARRIER.ANGLE_DEG, '°', '9°'],
  ['landing area', CARRIER.LANDING_AREA_LENGTH_FT, 'ft', '~760 ft'],
  ['wire spacing', CARRIER.WIRES_FT[1] - CARRIER.WIRES_FT[0], 'ft', '40 ft'],
  ['ramp to 1 wire', CARRIER.WIRES_FT[0], 'ft', '~175 ft'],
  ['aircraft length', AIRCRAFT.LENGTH_M * M_TO_FT, 'ft', 'F-14B 62.7 ft'],
  ['span spread', AIRCRAFT.SPAN_SPREAD_M * M_TO_FT, 'ft', '64.1 ft'],
  ['span swept', AIRCRAFT.SPAN_SWEPT_M * M_TO_FT, 'ft', '38.2 ft'],
]
for (const [name, v, unit, want] of rows) {
  console.log(`  ${name.padEnd(20)}${v.toFixed(1).padStart(8)} ${unit.padEnd(3)}  (${want})`)
}

/* ---- pattern geometry ------------------------------------------------- */
console.log(`\n${'-'.repeat(78)}`)
console.log('  PATTERN GEOMETRY')
console.log(`${'-'.repeat(78)}`)

const dw = legs.get('DOWNWIND')
const at = legs.get('APPROACH_TURN')
const gr = legs.get('GROOVE')

console.log(`  abeam distance      ${Math.abs(dw.ship1.y).toFixed(0).padStart(8)} ft   ` +
  `(${(Math.abs(dw.ship1.y) / NM_TO_FT).toFixed(2)} nm; book 1.0-1.2 nm)`)
console.log(`  downwind length     ${dw.groundFt.toFixed(0).padStart(8)} ft   ` +
  `(${(dw.t1 - dw.t0).toFixed(1)} s)`)
console.log(`  approach turn       ${(at.t1 - at.t0).toFixed(1).padStart(8)} s    ` +
  `${(at.turned1 - at.turned0).toFixed(0)}° at ${Math.abs(at.maxBank).toFixed(1)}° bank`)

// Turn radius, from speed and bank.
const G = 32.174
const radius = (kt, bank) =>
  ((kt * 1.68781) ** 2) / (G * Math.tan((Math.abs(bank) * Math.PI) / 180))
console.log(`  approach turn radius${radius(at.kt1, at.maxBank).toFixed(0).padStart(8)} ft   ` +
  `(diameter ${(2 * radius(at.kt1, at.maxBank) / NM_TO_FT).toFixed(2)} nm)`)
console.log(`  break radius        ${radius(320, PATTERN.BREAK_BANK_DEG).toFixed(0).padStart(8)} ft` +
  `   (at 320 kt, ${PATTERN.BREAK_BANK_DEG}° bank)`)
console.log(`  groove time         ${(gr.t1 - gr.t0).toFixed(1).padStart(8)} s    ` +
  `(book 15-18 s)`)
console.log(`  groove length       ${gr.groundFt.toFixed(0).padStart(8)} ft   ` +
  `(${(gr.groundFt / NM_TO_FT).toFixed(2)} nm)`)
console.log(`  ship travel, turn   ${(carrier.speedKts * 1.68781 * (at.t1 - at.t0)).toFixed(0).padStart(8)} ft   ` +
  `(at ${carrier.speedKts} kt — this IS the groove)`)

/* ---- how hard does it manoeuvre -------------------------------------- */
console.log(`\n${'-'.repeat(78)}`)
console.log('  SMOOTHNESS  (per-second rates, from the flown path)')
console.log(`${'-'.repeat(78)}`)

let maxRollRate = 0
let maxRollAccel = 0
let maxPitchRate = 0
let maxVsRate = 0
let rollRatePrev = 0
for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1]
  const b = samples[i]
  const rr = (b.bank - a.bank) / DT
  const pr = (b.pitch - a.pitch) / DT
  const vr = (b.vs - a.vs) / DT
  maxRollRate = Math.max(maxRollRate, Math.abs(rr))
  maxRollAccel = Math.max(maxRollAccel, Math.abs((rr - rollRatePrev) / DT))
  maxPitchRate = Math.max(maxPitchRate, Math.abs(pr))
  maxVsRate = Math.max(maxVsRate, Math.abs(vr))
  rollRatePrev = rr
}
console.log(`  peak roll rate      ${maxRollRate.toFixed(1).padStart(8)} °/s`)
console.log(`  peak roll ACCEL     ${maxRollAccel.toFixed(0).padStart(8)} °/s²  ` +
  `(a real jet is 30-90; anything huge is a step input)`)
console.log(`  peak pitch rate     ${maxPitchRate.toFixed(1).padStart(8)} °/s`)
console.log(`  peak vs rate        ${maxVsRate.toFixed(0).padStart(8)} fpm/s`)

console.log('\n  largest vertical-speed steps:')
const vsteps = []
for (let i = 1; i < samples.length; i++) {
  vsteps.push({
    t: samples[i].t,
    id: samples[i].id,
    r: Math.abs((samples[i].vs - samples[i - 1].vs) / DT),
    from: samples[i - 1].vs,
    to: samples[i].vs,
  })
}
vsteps.sort((a, b) => b.r - a.r)
for (const v of vsteps.slice(0, 5)) {
  console.log(
    `    t=${v.t.toFixed(2)}s  ${v.id.padEnd(14)} ${v.r.toFixed(0).padStart(7)} fpm/s ` +
      `(${v.from.toFixed(0)} -> ${v.to.toFixed(0)} fpm)`,
  )
}

// Where do the discontinuities happen?
console.log('\n  largest roll-command steps:')
const steps = []
for (let i = 2; i < samples.length; i++) {
  const rr0 = (samples[i - 1].bank - samples[i - 2].bank) / DT
  const rr1 = (samples[i].bank - samples[i - 1].bank) / DT
  steps.push({ t: samples[i].t, id: samples[i].id, jerk: Math.abs(rr1 - rr0) / DT })
}
steps.sort((a, b) => b.jerk - a.jerk)
for (const s of steps.slice(0, 6)) {
  console.log(`    t=${s.t.toFixed(2)}s  ${s.id.padEnd(14)} ${s.jerk.toFixed(0).padStart(7)} °/s²`)
}
console.log()
