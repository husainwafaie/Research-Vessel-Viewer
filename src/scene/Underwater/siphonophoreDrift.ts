/**
 * siphonophoreDrift — a giant siphonophore drifting through the twilight
 * zone.
 *
 * A siphonophore is a colony: swimming bells (nectophores) at the front
 * tow a long stem strung with feeding units, each trailing a fishing
 * tentacle. This one is 16 m long and creeps along a wide, slowly heaving
 * loop. Every point of the stem is where the head was `s / SPEED` seconds
 * ago, so the body follows the head's own path exactly, plus a slow sway
 * that grows toward the tail.
 *
 * Its bioluminescence runs as waves from the bells down to the tail, one
 * every GLOW_EVERY seconds. Pure and deterministic in time; Siphonophore
 * draws it, and its shader evaluates glowAt the same way.
 */

export type Vec3 = [number, number, number];

export const LENGTH = 16;
/** Head speed, m/s: towed by its bells, slow. */
export const SPEED = 0.18;
/** Arc length of the swimming bells at the front of the stem. */
export const BELLS_LENGTH = 1.4;

/** The loop the head follows: twilight depth, clear of the anglerfish. */
export const CENTRE: Vec3 = [-8, -38, -2];
export const RADIUS = 14;
/** Slow heave of the loop, metres. */
export const HEAVE = 1.5;

/** Sideways sway at the tail, metres. */
export const SWAY = 0.6;

/** Glow waves: one leaves the bells every GLOW_EVERY s, running down the
 *  stem at GLOW_SPEED, GLOW_WIDTH metres wide. */
export const GLOW_EVERY = 7;
export const GLOW_SPEED = 3;
export const GLOW_WIDTH = 1.6;

const OMEGA = SPEED / RADIUS;
const HEAVE_RATE = 0.021;

/** The head's position at time t. */
export function headAt(t: number): Vec3 {
  const a = OMEGA * t;
  return [
    CENTRE[0] + RADIUS * Math.cos(a),
    CENTRE[1] + HEAVE * Math.sin(HEAVE_RATE * t),
    CENTRE[2] + RADIUS * Math.sin(a),
  ];
}

/** The point `s` metres back along the stem (0 = head) at time t. */
export function stemAt(s: number, t: number): Vec3 {
  const then = t - s / SPEED;
  const p = headAt(then);
  // Sway sideways to the path, out of phase down the stem, growing to the
  // tail: the stem's own slow ripple in the current
  const a = OMEGA * then;
  const k = (s / LENGTH) * SWAY * Math.sin(0.35 * t - s * 0.45);
  return [p[0] + Math.cos(a) * k, p[1] + 0.4 * k, p[2] + Math.sin(a) * k];
}

/** Unit direction toward the head at `s` along the stem. */
export function forwardAt(s: number, t: number): Vec3 {
  const ds = 0.05;
  const a = stemAt(Math.max(0, s - ds), t);
  const b = stemAt(s + ds, t);
  const d: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / len, d[1] / len, d[2] / len];
}

/** Glow 0..1 at `s` along the stem at time t: the sum of waves in flight. */
export function glowAt(s: number, t: number): number {
  // Waves leave the bells at times k·GLOW_EVERY; wave k is at
  // (t − k·GLOW_EVERY)·GLOW_SPEED. Several can be on the stem at once
  const travel = LENGTH / GLOW_SPEED + 2;
  let g = 0;
  const newest = Math.floor(t / GLOW_EVERY);
  for (let k = newest; k >= 0 && (t - k * GLOW_EVERY) <= travel; k--) {
    const front = (t - k * GLOW_EVERY) * GLOW_SPEED;
    const d = (s - front) / GLOW_WIDTH;
    // Fades as it goes, the tail glowing dimmer than the bells
    g += Math.exp(-d * d) * (1 - 0.5 * (front / LENGTH));
  }
  return Math.min(1, g);
}

/** The same glow in GLSL, for the shaders (uTime, aS in metres). */
export const GLOW_GLSL = /* glsl */ `
  float siphGlow(float s, float t) {
    float travel = ${(LENGTH / GLOW_SPEED + 2).toFixed(3)};
    float newest = floor(t / ${GLOW_EVERY.toFixed(1)});
    float g = 0.0;
    for (int i = 0; i < 4; i++) {
      float k = newest - float(i);
      if (k < 0.0) break;
      float age = t - k * ${GLOW_EVERY.toFixed(1)};
      if (age > travel) break;
      float front = age * ${GLOW_SPEED.toFixed(1)};
      float d = (s - front) / ${GLOW_WIDTH.toFixed(2)};
      g += exp(-d * d) * (1.0 - 0.5 * front / ${LENGTH.toFixed(1)});
    }
    return min(1.0, g);
  }
`;
