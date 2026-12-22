import * as THREE from 'three'

import { CARRIER } from '../config/constants.js'
import { ESCORTS } from '../world/taskGroup.js'
import { DEG, FT_TO_M, KT_TO_MPS } from '../util/units.js'

/**
 * What ships do to the water.
 *
 * The most conspicuous thing about a carrier at thirty knots is not the
 * carrier. On a real recovery the wake is how you find the ship — you see the
 * white line long before you can make out the hull, and it points at the boat.
 * From the downwind it is the clearest indication of base recovery course you
 * have. So it is worth getting right.
 *
 * It is not an object lying on the sea; it is a change in what the sea is
 * doing. Everything here is GLSL that the ocean's own shader calls, answering
 * "what has this patch of water had done to it": churned white, full of
 * bubbles, flattened, thrown into the ship's own waves, or standing in its
 * shadow. That is also what stops it flapping: water does not pitch with the
 * ship, it is what the ship pitches in.
 *
 * THE SHAPE IS NOT INVENTED
 * A hull leaves two sets of waves — one following along behind it, one peeling
 * off to the sides — and they pile up along two lines at 19.47 degrees either
 * side of the track. That angle is a constant. It does not depend on the
 * ship's speed or size, which is one of the more surprising results in naval
 * hydrodynamics, and every photograph of a ship anyone has ever seen has it
 * in. Here it is not even typed in: the crests come from the ship's speed and
 * the way waves travel (a wave's length sets its speed), and the angle falls
 * out. `npm test` checks that it does.
 */

/** The Kelvin half-angle. Constant for any displacement hull at any speed. */
export const KELVIN_HALF_ANGLE_DEG = 19.47

/** Wavenumber of the wave that keeps pace with the ship: g over speed squared. */
export const KELVIN_K0 = 9.81 / (CARRIER.SPEED_KTS * KT_TO_MPS) ** 2

const F = FT_TO_M

/** The carrier and everyone keeping station on her, in her own frame, metres. */
const SHIPS = [
  { along: 0, stbd: 0, halfLen: CARRIER.HULL_LENGTH_FT * 0.5 * F, halfBeam: CARRIER.HULL_BEAM_FT * 0.5 * F, power: 1, wave: 4 },
  ...ESCORTS.map((e) => ({
    along: e.x * F,
    stbd: e.y * F,
    halfLen: e.lengthFt * 0.5 * F,
    halfBeam: e.beamFt * 0.5 * F,
    power: 0.72,
    wave: 2.2,
  })),
]

/**
 * Ships as boxes with the bow corners cut off, for reflections and shadows:
 * [ship, stbd, along, half width, half length, bottom, top, where the taper
 * begins, half width left at the stem], metres. A ripple smears a reflection
 * far more than these simplify it.
 */
const BOXES = [
  [0, 0, 0, 64 * F, 543 * F, 0, 54 * F, 290 * F, 4 * F],
  [0, -20 * F, 0, 95 * F, 548 * F, 52 * F, 63 * F, 330 * F, 22 * F],
  [0, 76 * F, 60 * F, 18 * F, 84 * F, 60 * F, 122 * F],
  ...ESCORTS.flatMap((e, i) => {
    const L = e.lengthFt * F
    const B = e.beamFt * F
    return [
      [i + 1, 0, 0, B * 0.47, L * 0.5, 0, B * 0.36, L * 0.18, 0.5],
      [i + 1, 0, 0, B * 0.3, L * 0.24, B * 0.33, B * 1.1],
    ]
  }),
]

/** The two planes that cut the corners off: outward normal, and how far out. */
function taper([, , , w, l, , , from = l, tip = w]) {
  const n = Math.hypot(l - from, w - tip)
  if (n < 1e-6) return new THREE.Vector3(1, 0, w + 1)
  const nx = (l - from) / n
  const ny = (w - tip) / n
  return new THREE.Vector3(nx, ny, nx * w + ny * from)
}

export const SHIP_COUNT = SHIPS.length
export const BOX_COUNT = BOXES.length
/** World-anchored coordinates wrap at this, to stay precise. */
export const WRAP_M = 8192

/** Where the ships are and the water they heap up. Both shader stages use it. */
export const SHIP_GLSL = /* glsl */ `
  #define SHIPS ${SHIP_COUNT}
  // Midships relative to the camera (x, z), and the way she is pointing (x, z).
  uniform vec4 uShip[SHIPS];
  // Half length, half beam, how much white water, height of her waves.
  uniform vec4 uShipSize[SHIPS];

  // Half width of the waterline at a fraction t of the half length, bow at 1.
  float hullShape(float t) {
    float b = max(0.0, (t - 0.3) / 0.7), s = max(0.0, (-t - 0.45) / 0.55);
    return max(0.0, 1.0 - b * b * b - 0.82 * s * s * s);
  }

  // How far from the stem the crest she throws aside stands off the plating.
  float bowCrest(float X, float B) { return (1.5 + 0.30 * X / (1.0 + X / (B * 7.0))) * B / 20.0; }

  // Metres of water piled up against a moving hull, above the ordinary waves.
  float shipLift(vec2 p) {
    float h = 0.0;
    for (int i = 0; i < SHIPS; i++) {
      vec2 rel = p - uShip[i].xy, fwd = uShip[i].zw;
      float L = uShipSize[i].x, B = uShipSize[i].y;
      float x = abs(dot(rel, vec2(-fwd.y, fwd.x))), a = dot(rel, fwd);
      float X = L - a;
      if (X < -40.0 || X > 2.0 * L + 150.0 || x > B * 5.0) continue;
      float g = x - hullShape(clamp(a / L, -1.0, 1.0)) * B;
      float c = (g - bowCrest(max(X, 0.0), B)) / (B * 0.16 + 0.055 * max(X, 0.0));
      float bow = exp(-c * c) * smoothstep(-B * 0.35, B * 0.4, X) * exp(-max(X, 0.0) / (B * 4.5));
      // The long wave that runs down her side, low amidships and up at the stern.
      float side = cos(6.2831853 * X / (2.1 * L)) * exp(-max(g, 0.0) / (B * 0.9))
                 * smoothstep(-5.0, 40.0, X) * (1.0 - smoothstep(2.0 * L, 2.0 * L + 90.0, X));
      float t = (X - 2.0 * L - B * 1.6) / (B * 1.1);
      float hump = exp(-t * t - x * x / (B * B * 0.8));
      h += B / 20.0 * (3.4 * bow + 0.75 * side + 1.3 * hump);
    }
    return h;
  }
`

/**
 * Needs SHIP_GLSL, `uNoise` (four independent tiling noises, centred on 0.5)
 * and the size of a pixel on the water, `gStepX` and `gStepY`, declared before
 * it. That last because the noise is read inside branches, where the graphics
 * card's own idea of the size of a pixel is not to be trusted.
 */
export const WAKE_GLSL = /* glsl */ `
  #define BOXES ${BOX_COUNT}
  // The camera in along-track coordinates fixed to the WATER, so that foam
  // stays where it was made and the ship leaves it behind.
  uniform vec2 uTrack;
  uniform vec4 uBoxAt[BOXES];
  uniform vec3 uBoxTop[BOXES];
  uniform vec3 uBoxTaper[BOXES];

  struct Wake {
    float foam;    // how much of the surface is white
    float milk;    // bubbles under it: pale turquoise
    float calm;    // how much of the small chop has been flattened
    vec2 slope;    // the ship's own waves
    float lee;     // close to a hull
  };

  // Stationary-phase solution of the wave pattern behind a moving ship.
  // X is distance aft of the stem, y sideways. Returns slope along (X, y).
  vec2 kelvinWaves(float X, float y, out float cusp, out float crest) {
    const float K0 = ${KELVIN_K0.toFixed(6)};
    y = max(y, 0.5);
    float disc = X * X - 8.0 * y * y;
    float root = sqrt(max(disc, 0.0));
    // Two waves pass through every point inside the wedge, and none outside.
    float near = 1.0 / sqrt(K0 * max(X, 30.0));
    float pile = pow(X * X / (max(disc, 0.0) + 0.03 * X * X), 0.25);
    vec2 g = vec2(0.0);
    crest = 0.0;
    for (int i = 0; i < 2; i++) {
      float t = (X + (i == 0 ? -root : root)) / (4.0 * y);
      float sec = sqrt(1.0 + t * t);
      float ph = K0 * sec * (X - y * t) + (i == 0 ? 0.785 : -0.785);
      // A hull is far too long to make the shortest of these.
      float a = near * pile * exp(-t * t * (i == 0 ? 0.6 : 0.16)) * (i == 0 ? 0.75 : 1.0);
      g += a * cos(ph) * K0 * sec * vec2(1.0, -t);
      if (i == 1) crest = sin(ph);
    }
    float inside = smoothstep(-0.05, 0.03, disc / (X * X));
    cusp = X * 0.353553;
    return g * inside;
  }

  void shipWake(int i, vec2 p, inout Wake w) {
    vec2 rel = p - uShip[i].xy, fwd = uShip[i].zw, right = vec2(-fwd.y, fwd.x);
    float L = uShipSize[i].x, B = uShipSize[i].y, power = uShipSize[i].z;
    float x = dot(rel, right), a = dot(rel, fwd), ax = abs(x);
    float X = L - a;
    if (X < -60.0 || X > 6500.0 || ax > 3.0 * B + 40.0 + 0.40 * max(X, 0.0)) return;

    // Along-track noise, fixed to the water, each finer than the last.
    vec2 q = vec2(dot(p, right), dot(p, fwd)) + uTrack;
    vec4 dq = vec4(dot(gStepX, right), dot(gStepX, fwd), dot(gStepY, right), dot(gStepY, fwd));
    #define WATER_NOISE(s) (textureGrad(uNoise, q / (s) + 0.31, dq.xy / (s), dq.zw / (s)) - 0.5)
    vec4 slow = WATER_NOISE(vec2(512.0, 1024.0));
    vec4 mid = WATER_NOISE(vec2(128.0, 256.0));
    vec4 fine = WATER_NOISE(vec2(32.0, 128.0));
    float churn = 0.0;

    // ---- the propellers' trail ----------------------------------------
    float d = X - 2.0 * L;
    if (d > -B * 1.2 && ax < B * 6.0) {
      float dd = max(d, 0.0);
      float old = smoothstep(0.0, 900.0, dd);
      float wander = slow.x * B * 2.4 * smoothstep(50.0, 1600.0, dd);
      float half_ = B * (0.80 + 0.62 * pow(dd / (B * 10.0), 0.42));
      // Eddies along the edge, growing as they are left behind.
      half_ *= 1.0 + mid.y * 1.0 * old + fine.y * 0.35 * smoothstep(0.0, 150.0, dd);
      float e = abs(x - wander) / half_;
      float start = smoothstep(-B * 1.0, -B * 0.2, d);
      float core = (1.0 - smoothstep(0.38, 1.32, e)) * start;
      float rim = exp(-pow((e - 0.86) / 0.20, 2.0)) * start;
      // Four screws, so the wash starts as streams that merge.
      float jets = cos(x / B * 9.4) * exp(-dd / 420.0);
      // Streaks, drawn out along the track; and thick and thin along it.
      float streak = mid.x * 1.1 + fine.x * 1.3 + slow.w * 0.9 + jets * 0.16;
      float fresh = 0.72 * exp(-dd / 260.0);
      float lasting = 0.44 * exp(-dd / 1100.0) + 0.27 * exp(-dd / 3000.0);
      w.foam += power * core * max(0.0, (fresh + lasting) * (1.0 + streak * 1.35));
      // And a ragged fringe of old lace outside it all.
      float fringe = (1.0 - smoothstep(0.9, 2.1, e)) * start * smoothstep(20.0, 500.0, dd);
      w.foam += power * fringe * 0.26 * exp(-dd / 1500.0) * max(0.0, 0.7 + streak * 2.4);
      w.foam += power * rim * (0.22 * smoothstep(0.0, 200.0, dd) * exp(-dd / 1100.0) + 0.16 * exp(-dd / 2600.0)) * max(0.0, 1.0 + streak * 1.6);
      w.milk += power * core * (0.85 * exp(-dd / 500.0) + 0.42 * exp(-dd / 2100.0)) * max(0.0, 0.9 + mid.w * 1.6 + slow.w * 1.6);
      w.calm = max(w.calm, (1.0 - smoothstep(0.7, 1.6, e)) * start * exp(-dd / 4200.0) * 0.85);
      churn += core * exp(-dd / 260.0);
    }

    // ---- along the hull -----------------------------------------------
    if (X < 2.0 * L + 160.0 && ax < B * 4.0) {
      float t = clamp(a / L, -1.0, 1.0);
      float g = ax - hullShape(t) * B;
      float aft = max(X, 0.0) / (2.0 * L);
      float on = (1.0 + fine.x * 1.8 + mid.x) * smoothstep(-4.0, 14.0, X) * (1.0 - smoothstep(0.96, 1.25, aft));
      float ragged = 1.0 + fine.z * 2.2 + mid.z * 1.4;
      // Water dragged along the plating: a skirt that thickens toward the stern.
      float skirt = exp(-max(g, 0.0) / max((1.6 + 9.0 * aft) * ragged * B / 20.0, 0.4));
      // The wave she pushes aside, breaking as it goes.
      float throwOut = bowCrest(max(X, 0.0), B);
      float bw = (g - throwOut) / ((3.2 + X * 0.040) * max(ragged, 0.35));
      float bow = exp(-bw * bw) * exp(-max(X, 0.0) / (B * 6.5));
      float sheet = (1.0 - smoothstep(throwOut - 1.0, throwOut + 1.0, g)) * exp(-max(X, 0.0) / (B * 4.0));
      w.foam += on * (skirt * 1.05 + bow * 1.5 + sheet) * mix(0.8, 1.0, power);
      w.milk += on * (skirt * 0.6 + bow * 0.4 + sheet * 0.4);
      churn += on * (bow + skirt * 0.6);
      const float D = 1.5;
      float h0 = shipLift(p);
      w.slope += vec2(shipLift(p + vec2(D, 0.0)) - h0, shipLift(p + vec2(0.0, D)) - h0) / D;
      w.lee = max(w.lee, exp(-max(g, 0.0) / 5.0) * step(-0.5, X) * (1.0 - smoothstep(0.97, 1.05, aft)));
    }

    // ---- her own waves ------------------------------------------------
    if (X > 4.0) {
      float cusp, crest;
      vec2 g = kelvinWaves(X, ax, cusp, crest);
      float fade = exp(-X / 2600.0) * smoothstep(4.0, 90.0, X);
      g *= uShipSize[i].w * fade * (1.0 + 1.2 * slow.y);
      w.slope += -fwd * g.x + right * (x < 0.0 ? -1.0 : 1.0) * g.y;
      // The two arms, where the crests pile up and spill: short dashes in
      // echelon, solid near the stem and scattered further out.
      float across = (ax - cusp * 0.97) / (2.5 + 0.034 * X);
      float ridge = smoothstep(0.25, 0.95, crest);
      float arm = exp(-across * across) * ridge * exp(-X / 520.0);
      w.foam += power * arm * smoothstep(-0.10, 0.16, fine.z + mid.y * 0.8 + 0.14 * exp(-X / 220.0)) * 1.05;
    }
    // Boiling water has a surface of its own.
    vec4 boil = WATER_NOISE(vec2(16.0));
    w.slope += (boil.xy * 1.3 + fine.xw * 0.9) * churn;
  }

  // Does a ray from the water at p meet a ship? 0 clear, 1 blocked, with edges
  // softened by how far away the ship is and how rough the water.
  float shipBlocks(vec2 p, vec3 dir, float blur, out float height) {
    float hit = 0.0;
    height = 0.0;
    for (int b = 0; b < BOXES; b++) {
      int i = int(uBoxTop[b].z);
      vec2 rel = p - uShip[i].xy, fwd = uShip[i].zw, right = vec2(-fwd.y, fwd.x);
      vec2 o = vec2(dot(rel, right), dot(rel, fwd)) - uBoxAt[b].xy;
      vec2 h = uBoxAt[b].zw;
      vec2 r = vec2(dot(dir.xz, right), dot(dir.xz, fwd));
      r += vec2(lessThan(abs(r), vec2(1e-4))) * 1e-4;
      vec2 ta = (-h - o) / r, tb = (h - o) / r;
      vec2 lo = min(ta, tb), hi = max(ta, tb);
      float up = max(dir.y, 1e-3);
      float t0 = max(max(lo.x, lo.y), 0.0);
      float t1 = min(hi.x, hi.y);
      for (int j = 0; j < 2; j++) {
        vec3 cut = uBoxTaper[b];
        vec2 n = vec2(j == 0 ? cut.x : -cut.x, cut.y);
        float toward = dot(n, r), gap = cut.z - dot(n, o);
        if (abs(toward) < 1e-4) { if (gap < 0.0) t1 = -1.0; }
        else if (toward > 0.0) t1 = min(t1, gap / toward);
        else t0 = max(t0, gap / toward);
      }
      if (t1 <= t0 || t0 > 900.0) continue;
      float soft = max(blur * t0, 0.15);
      // It only climbs, so it hits if it arrives below the top and leaves above
      // the bottom.
      float m = smoothstep(-soft, soft, uBoxTop[b].y - t0 * up) * smoothstep(0.0, soft + 0.3, t1 - t0);
      if (uBoxTop[b].x > 0.0) m *= smoothstep(-soft, soft, t1 * up - uBoxTop[b].x);
      if (m > hit) { hit = m; height = t0 * up; }
    }
    return hit;
  }
`

/** Puts the ships into the ocean's shader, every frame. */
export class ShipWakes {
  constructor() {
    this.uniforms = {
      uShip: { value: SHIPS.map(() => new THREE.Vector4(1e6, 1e6, 0, -1)) },
      uShipSize: {
        value: SHIPS.map((s) => new THREE.Vector4(s.halfLen, s.halfBeam, s.power, s.wave)),
      },
      uTrack: { value: new THREE.Vector2() },
      uBoxAt: { value: BOXES.map(([, s, a, w, l]) => new THREE.Vector4(s, a, w, l)) },
      uBoxTop: { value: BOXES.map(([i, , , , , lo, hi]) => new THREE.Vector3(lo, hi, i)) },
      uBoxTaper: { value: BOXES.map(taper) },
    }
  }

  /**
   * Position and heading only, at the waterline: none of the deck's pitch,
   * roll or heave belongs to the water.
   */
  update(carrier, eye) {
    const h = carrier.headingDeg * DEG
    const fx = Math.sin(h)
    const fz = -Math.cos(h)
    SHIPS.forEach((s, i) => {
      this.uniforms.uShip.value[i].set(
        carrier.position.x + fx * s.along - fz * s.stbd - eye.x,
        carrier.position.z + fz * s.along + fx * s.stbd - eye.z,
        fx,
        fz,
      )
    })
    const wrap = (v) => ((v % WRAP_M) + WRAP_M) % WRAP_M
    this.uniforms.uTrack.value.set(wrap(-fz * eye.x + fx * eye.z), wrap(fx * eye.x + fz * eye.z))
  }
}

/**
 * The same wave pattern on the CPU, for the test that the arms come out at the
 * angle every photograph shows: how many waves pass through a point.
 */
export function kelvinWaveCount(aft, across) {
  const disc = aft * aft - 8 * across * across
  return aft <= 0 || disc < 0 ? 0 : disc === 0 ? 1 : 2
}
