#!/usr/bin/env node
/**
 * Solve the pattern rather than guess at it.
 *
 *   node scripts/sweep.mjs
 *
 * The abeam distance, the approach-turn bank and the point at which the turn
 * hands over to the lineup capture are not three independent style choices —
 * they are three knobs on one geometric problem, and the thing they jointly
 * determine is the GROOVE TIME, which the book pins at 15 to 18 seconds.
 *
 * Guessing at them one at a time is how the pattern ended up with a 13.4 second
 * groove while the comment above the constants claimed 16. So: fly every
 * combination and look at what actually comes out.
 */

import { Carrier } from '../src/world/Carrier.js'
import { RailsFlight } from '../src/rails/RailsFlight.js'
import { PATTERN, SIM } from '../src/config/constants.js'
import { LEGS } from '../src/rails/legs.js'
import { NM_TO_FT } from '../src/util/units.js'

const turnLeg = LEGS.find((l) => l.id === 'APPROACH_TURN')
const dwLeg = LEGS.find((l) => l.id === 'DOWNWIND')

function fly({ abeamNm, bankDeg, blendMaxDeg, blendBelowDeg, leadFt }) {
  // The legs are module-level constants, so poke them for the duration of the
  // run and put them back. Ugly, and much less ugly than parameterising four
  // files to answer one question.
  const savedBank = turnLeg.guidance.bankDeg
  const savedBlendMax = turnLeg.guidance.blendMaxBankDeg
  const savedBlendBelow = turnLeg.guidance.blendToCentrelineBelowDeg
  const savedLead = turnLeg.guidance.captureLeadFt
  const savedOrigin = dwLeg.guidance.originFt
  const savedAbeam = PATTERN.DOWNWIND_ABEAM_DISTANCE_NM

  turnLeg.guidance.bankDeg = bankDeg
  turnLeg.guidance.blendMaxBankDeg = blendMaxDeg
  turnLeg.guidance.blendToCentrelineBelowDeg = blendBelowDeg
  turnLeg.guidance.captureLeadFt = leadFt
  dwLeg.guidance.originFt = [0, -abeamNm * NM_TO_FT]
  PATTERN.DOWNWIND_ABEAM_DISTANCE_NM = abeamNm

  const carrier = new Carrier()
  const jet = new RailsFlight(carrier)
  const DT = SIM.DT

  let t = 0
  const mark = {}
  let ninetyAlt = null
  let interceptRange = null
  let interceptAlt = null
  let altAt34 = null
  let lastLeg = jet.leg.id
  let maxBankSeen = 0

  for (let i = 0; i < 120 * 400; i++) {
    carrier.update(DT)
    jet.step(DT)
    t += DT

    if (jet.leg.id !== lastLeg) {
      mark[`${lastLeg}_end`] = t
      mark[`${jet.leg.id}_start`] = t
      lastLeg = jet.leg.id
    }
    if (jet.leg.id === 'APPROACH_TURN') {
      maxBankSeen = Math.max(maxBankSeen, Math.abs(jet.bankDeg))
      // The 90: ninety degrees of heading still to sweep.
      if (ninetyAlt == null && Math.abs(jet.nav.grooveHeadingErrorDeg) < 90) {
        ninetyAlt = jet.altFt
      }
      if (interceptRange == null && jet._glidepathLatched) {
        interceptRange = jet.nav.toTouchdownFt
        interceptAlt = jet.altFt + 6.14
      }
    }
    // Altitude at three quarters of a mile, taken INBOUND. Range is not
    // monotonic through the turn — the aeroplane passes 4,580 ft once on the
    // way out with 130 degrees still to turn and once on the way in — and the
    // book's number is about the second one.
    // Restricted to the approach legs. On the INITIAL the aeroplane is running
    // up base recovery course, which is within nine degrees of the groove
    // heading, and it passes close aboard the ship — so an unrestricted check
    // reported the break altitude as the altitude at three quarters of a mile.
    if (
      altAt34 == null &&
      (jet.leg.id === 'APPROACH_TURN' || jet.leg.id === 'GROOVE') &&
      Math.abs(jet.nav.grooveHeadingErrorDeg) < 60 &&
      jet.nav.toTouchdownFt < PATTERN.GLIDESLOPE_INTERCEPT_FT &&
      jet.nav.toTouchdownFt > 0
    ) {
      altAt34 = jet.altFt
    }
    if (jet.isComplete) break
  }

  const out = {
    abeamNm,
    bankDeg,
    blendMaxDeg,
    blendBelowDeg,
    leadFt,
    downwindS: (mark.DOWNWIND_end ?? 0) - (mark.DOWNWIND_start ?? 0),
    turnS: (mark.APPROACH_TURN_end ?? 0) - (mark.APPROACH_TURN_start ?? 0),
    grooveS: (mark.GROOVE_end ?? 0) - (mark.GROOVE_start ?? 0),
    maxBankSeen,
    ninetyAlt: ninetyAlt ?? 0,
    interceptRange: interceptRange ?? 0,
    interceptAlt: interceptAlt ?? 0,
    altAt34: altAt34 ?? 0,
    wire: jet.wire,
    lineupFt: jet.touchdown?.y ?? 99,
    totalS: t,
  }

  turnLeg.guidance.bankDeg = savedBank
  turnLeg.guidance.blendMaxBankDeg = savedBlendMax
  turnLeg.guidance.blendToCentrelineBelowDeg = savedBlendBelow
  turnLeg.guidance.captureLeadFt = savedLead
  dwLeg.guidance.originFt = savedOrigin
  PATTERN.DOWNWIND_ABEAM_DISTANCE_NM = savedAbeam
  return out
}

/* --------------------------------------------------------------------- */

const results = []
for (const abeamNm of [1.2, 1.24, 1.28, 1.32]) {
  for (const bankDeg of [22, 22.5, 23, 23.5, 24]) {
    for (const blendMaxDeg of [26, 27, 28, 29]) {
      for (const blendBelowDeg of [70, 75, 80]) {
        for (const leadFt of [2800, 3500, 4200, 5000]) {
          try {
            results.push(fly({ abeamNm, bankDeg, blendMaxDeg, blendBelowDeg, leadFt }))
          } catch {
            /* a combination that cannot fly is simply not a candidate */
          }
        }
      }
    }
  }
}

const CHECKS = [
  ['groove', (r) => r.grooveS >= PATTERN.GROOVE_TIME_MIN_S && r.grooveS <= PATTERN.GROOVE_TIME_MAX_S],
  ['wire', (r) => r.wire === 3],
  ['lineup', (r) => Math.abs(r.lineupFt) < 20],
  ['the 90', (r) => r.ninetyAlt > 440 && r.ninetyAlt < 510],
  // The book's own words: "intercept glide slope at approximately 3/4 mile,
  // 360 feet". Both halves are the same fact — on a 3.5 degree slope an eye at
  // 360 ft IS 4,580 ft out — so checking the altitude at that range checks the
  // interception. Checking WHERE the glidepath was latched does not: with the
  // chart's own 450-500 ft at the 90, you are already on the slope there.
  ['3/4 mile', (r) => Math.abs(r.altAt34 - 360) < 25],
  ['bank', (r) => r.maxBankSeen <= 30],
]
const score = (r) => CHECKS.filter(([, f]) => f(r)).length
const misses = (r) => CHECKS.filter(([, f]) => !f(r)).map(([n]) => n).join(',')
const inBook = (r) => score(r) === CHECKS.length

const good = results.filter(inBook)

console.log(`\n${results.length} combinations flown, ${good.length} inside every published limit\n`)
console.log(
  ' abeam  bank  blend  hand  lead   dwind  turn  GROOVE   90alt  3/4mi  wire  lineup',
)
console.log(` ${'-'.repeat(78)}`)

// Rank by how central the groove time is in the 15-18 window, then by how
// gentle the manoeuvre is — of two patterns that both fly the book, the one
// that asks for less bank is the better-flown one.
const rank = (r) => Math.abs(r.grooveS - 16.5) + r.maxBankSeen * 0.04
good.sort((a, b) => rank(a) - rank(b))

for (const r of good.slice(0, 20)) {
  console.log(
    ` ${r.abeamNm.toFixed(2)}  ${r.bankDeg.toFixed(1).padStart(4)}° ` +
      `${r.blendMaxDeg.toString().padStart(4)}° ${r.blendBelowDeg.toString().padStart(4)}° ` +
      `${(r.leadFt / 1000).toFixed(1)}k  ` +
      `${r.downwindS.toFixed(1).padStart(5)}s ${r.turnS.toFixed(1).padStart(5)}s ` +
      `${r.grooveS.toFixed(1).padStart(6)}s  ${r.ninetyAlt.toFixed(0).padStart(4)}ft  ` +
      `${r.altAt34.toFixed(0).padStart(5)}ft  ` +
      `${r.wire}  ${r.lineupFt.toFixed(1).padStart(6)}ft`,
  )
}

if (!good.length) {
  console.log('  NONE satisfied all six. Ranked by how many they do satisfy:')
  results.sort((a, b) => score(b) - score(a) || Math.abs(a.grooveS - 16.5) - Math.abs(b.grooveS - 16.5))
  for (const r of results.slice(0, 12)) {
    console.log(
      `  ${score(r)}/6  abeam ${r.abeamNm} bank ${r.bankDeg} blend ${r.blendMaxDeg}/${r.blendBelowDeg} ` +
        `lead ${r.leadFt}: groove ${r.grooveS.toFixed(1)}s, 90 ${r.ninetyAlt.toFixed(0)}ft, ` +
        `3/4mi ${r.altAt34.toFixed(0)}ft, ${r.wire} wire, lineup ${r.lineupFt.toFixed(1)}ft` +
        `   [misses: ${misses(r)}]`,
    )
  }
}
console.log()
