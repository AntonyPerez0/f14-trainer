import * as THREE from 'three'

import { TARGET_TOUCHDOWN_FT } from '../../config/constants.js'
import { deckToShip } from '../../world/carrierLayout.js'
import { DEG, FT_TO_M } from '../../util/units.js'

/**
 * How the ship you can see is sitting, this frame.
 *
 * The recovery maths treats the deck as a level plate at sixty-three feet; the
 * pitch and roll are there to be looked at. Turned about midships, a third of
 * a degree of pitch lifts the drawn wires a yard away from the ones the
 * aeroplane lands on, and the jet traps with its tyres under the deck. So the
 * ship is turned about the TOUCHDOWN POINT, which leaves the wires and the lens
 * where the maths says they are and gives all the motion to the bow and the
 * mast, where the eye goes to look for it anyway.
 */
const p = deckToShip(TARGET_TOUCHDOWN_FT, 0)
const PIVOT = new THREE.Vector3(p.stbd * FT_TO_M, 0, -p.fwd * FT_TO_M)

const _e = new THREE.Euler(0, 0, 0, 'YZX')
const _y = new THREE.Vector3(0, 1, 0)
const _v = new THREE.Vector3()

export function deckPose(carrier, position, quaternion) {
  const yaw = -carrier.headingDeg * DEG
  quaternion.setFromEuler(_e.set(carrier.pitchDeg * DEG, yaw, -carrier.rollDeg * DEG))
  _v.copy(PIVOT).applyAxisAngle(_y, yaw)
  position.copy(carrier.position).add(_v)
  position.sub(_v.copy(PIVOT).applyQuaternion(quaternion))
}

const _p = new THREE.Vector3()
const _q = new THREE.Quaternion()

/** A point bolted to the ship (ship frame, feet), in the world, metres. */
export function onShip(carrier, fwd, stbd, up, out) {
  deckPose(carrier, _p, _q)
  return out.set(stbd * FT_TO_M, up * FT_TO_M, -fwd * FT_TO_M).applyQuaternion(_q).add(_p)
}

