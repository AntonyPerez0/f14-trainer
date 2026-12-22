import * as THREE from 'three'

import { PATTERN, AIRCRAFT } from '../config/constants.js'
import { S } from './Panel.js'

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
