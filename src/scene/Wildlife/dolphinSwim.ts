import { mulberry32 } from '@lib/random';

/**
 * dolphinSwim — where a pod of dolphins swims, and how each one porpoises.
 *
 * The ship holds station, so there is no bow wave to ride; instead the pod
 * circles it, cutting across the bow and down the sides on a wide loop,
 * clear of the hull. Each animal keeps a place in a loose formation and
 * porpoises: a shallow dive, then a ballistic leap clear of the water.
 *
 * The leap is a true projectile (exit speed √(2gh) for apex height h). The
 * dive between leaps is a cubic Hermite that leaves the surface at the
 * previous landing's speed and arrives at the next exit speed, so height
 * and climb rate are both continuous across every surface crossing — no
 * kink where the dolphin goes in or comes out. Leap heights vary leap to
 * leap and grow with the sea state: rougher water, bigger jumps.
 *
 * Pure and deterministic in time, so the motion is testable; DolphinPod
 * draws it. Heights are relative to the local sea surface.
 */

export const DOLPHIN_LENGTH = 2.6;
/** Cruise speed, world units/s (≈ m/s; bottlenose cruise at 5–11). */
export const SWIM_SPEED = 7;
export const GRAVITY = 9.8;

/** Loop semi-axes around the ship (hull waterplane: 7.8 × 31 half-extents). */
export const LOOP_RX = 30;
export const LOOP_RZ = 56;

/** Formation: how far behind the leader, and to either side. */
export const MAX_TRAIL = 14;
export const MAX_LATERAL = 4;

/** Apex heights of a leap at the reference sea, before the sea factor. */
export const LEAP_MIN = 0.3;
export const LEAP_MAX = 1.8;
/** Seconds from one leap's exit to the next. */
export const PERIOD_MIN = 4.5;
export const PERIOD_MAX = 6.5;

// ── The loop, parametrised by distance so the pod swims at constant speed ──

const SAMPLES = 720;
const loopX = new Float64Array(SAMPLES + 1);
const loopZ = new Float64Array(SAMPLES + 1);
const loopS = new Float64Array(SAMPLES + 1);
for (let i = 0; i <= SAMPLES; i++) {
  const a = (i / SAMPLES) * Math.PI * 2;
  loopX[i] = LOOP_RX * Math.cos(a);
  loopZ[i] = LOOP_RZ * Math.sin(a);
  loopS[i] = i === 0 ? 0 : loopS[i - 1] + Math.hypot(loopX[i] - loopX[i - 1], loopZ[i] - loopZ[i - 1]);
}

/** Perimeter of the loop, world units. */
export const LOOP_LENGTH = loopS[SAMPLES];

export interface LoopPoint {
  x: number;
  z: number;
  /** Unit tangent, direction of travel. */
  dx: number;
  dz: number;
}

/** The point `s` units along the loop (any s; it wraps). */
export function loopAt(s: number): LoopPoint {
  const w = ((s % LOOP_LENGTH) + LOOP_LENGTH) % LOOP_LENGTH;
  // Binary search for the segment containing w
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (loopS[mid] <= w) lo = mid;
    else hi = mid;
  }
  const seg = loopS[hi] - loopS[lo];
  const f = seg > 0 ? (w - loopS[lo]) / seg : 0;
  const dx = loopX[hi] - loopX[lo];
  const dz = loopZ[hi] - loopZ[lo];
  const len = Math.hypot(dx, dz) || 1;
  return { x: loopX[lo] + dx * f, z: loopZ[lo] + dz * f, dx: dx / len, dz: dz / len };
}

// ── The pod ──

export interface PodMember {
  /** Distance behind the leader along the loop. */
  trail: number;
  /** Offset to the right of the direction of travel (negative = left). */
  lateral: number;
  /** Seconds per porpoise cycle. */
  period: number;
  /** Time offset, so the pod doesn't leap in unison. */
  offset: number;
  /** Seeds this animal's leap heights. */
  seed: number;
}

export function createPod(count: number, seed = 11): PodMember[] {
  const rand = mulberry32(seed);
  const pod: PodMember[] = [];
  for (let i = 0; i < count; i++) {
    const period = PERIOD_MIN + rand() * (PERIOD_MAX - PERIOD_MIN);
    pod.push({
      // The leader at the front; the rest strung out behind it
      trail: i === 0 ? 0 : 1.5 + rand() * (MAX_TRAIL - 1.5),
      lateral: i === 0 ? 0 : (rand() * 2 - 1) * MAX_LATERAL,
      period,
      offset: rand() * period,
      seed: Math.floor(rand() * 2 ** 31),
    });
  }
  return pod;
}

/** Where member `m` is on the loop at time `t` (before porpoising). */
export function memberTrack(m: PodMember, t: number): LoopPoint {
  const p = loopAt(SWIM_SPEED * t - m.trail);
  // Right of travel (forward × up) is (−dz, dx)
  return { x: p.x - p.dz * m.lateral, z: p.z + p.dx * m.lateral, dx: p.dx, dz: p.dz };
}

// ── Porpoising ──

/** Hash of two integers to [0, 1). */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * How much bigger leaps are than at the reference sea: rough water gives a
 * dolphin more to launch off, a flat calm less.
 */
export function seaLeapFactor(amplitude: number): number {
  return Math.min(1.5, Math.max(0.5, 0.6 + 0.4 * amplitude));
}

/** Apex height of leap number `cycle` for member `m`. */
export function leapHeight(m: PodMember, cycle: number, seaFactor: number): number {
  return (LEAP_MIN + (LEAP_MAX - LEAP_MIN) * hash01(m.seed, cycle)) * seaFactor;
}

/** Speed out of the water for a leap reaching `height`. */
export function exitSpeed(height: number): number {
  return Math.sqrt(2 * GRAVITY * height);
}

export interface Porpoise {
  /** Height relative to the sea surface; > 0 airborne. */
  y: number;
  /** Vertical speed. */
  vy: number;
  airborne: boolean;
}

/**
 * Height of member `m` relative to the surface at time `t`. Each cycle is a
 * dive (from the last landing to the next exit) and then a leap.
 */
export function porpoiseAt(m: PodMember, t: number, seaFactor: number): Porpoise {
  const P = m.period;
  const u = t + m.offset;
  const cycle = Math.floor(u / P);
  const tau = u - cycle * P;

  const vIn = exitSpeed(leapHeight(m, cycle - 1, seaFactor)); // landed at this speed
  const vOut = exitSpeed(leapHeight(m, cycle, seaFactor)); // leaves at this speed
  const air = (2 * vOut) / GRAVITY;
  const dive = P - air;

  if (tau < dive) {
    // Hermite: y(0) = y(dive) = 0, y'(0) = −vIn, y'(dive) = vOut. Both
    // tangent terms are ≤ 0 on [0, 1], so the dive never breaks the surface
    const s = tau / dive;
    const h10 = s * s * s - 2 * s * s + s;
    const h11 = s * s * s - s * s;
    const y = dive * (-vIn * h10 + vOut * h11);
    const vy = -vIn * (3 * s * s - 4 * s + 1) + vOut * (3 * s * s - 2 * s);
    return { y, vy, airborne: false };
  }
  const a = tau - dive;
  return { y: vOut * a - 0.5 * GRAVITY * a * a, vy: vOut - GRAVITY * a, airborne: true };
}
