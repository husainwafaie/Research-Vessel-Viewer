import { mulberry32 } from '@lib/random';

/**
 * tropicbirdFlight — a pair of white-tailed tropicbirds courting round
 * the ship.
 *
 * Tropicbirds are drawn to ships, and they court in the air: the pair
 * flies in tandem, one just above the other, and in each display glide
 * the upper bird bows its wings down and back while the lower one holds
 * its wings raised, the two zigzagging together, streamers trailing;
 * then a burst of their quick, pigeon-like flapping and another glide.
 *
 * The pair comes in along a straight line, joins a circle round the ship
 * above the mast, rounds it once and a half and leaves along the tangent.
 * The lower bird leads; the upper follows its track a little behind and
 * above. Pure and deterministic in time; Tropicbirds draws it.
 */

export type Vec3 = [number, number, number];

export const RADIUS = 34;
export const ALTITUDE = 31;
export const SPEED = 9;
/** Straight runs in and out, metres, and the laps of the ship between. */
const RUN = 160;
const LAPS = 1.5;
const ARC = LAPS * 2 * Math.PI * RADIUS;
export const DURATION = (2 * RUN + ARC) / SPEED;

/** The upper bird: how far behind the lower it flies, and how high above. */
export const TRAIL = 1.4;
export const ABOVE = 1.3;
/** Zigzag of the pair, metres either side, and its period, seconds. */
const ZIG = 2.4;
const ZIG_PERIOD = 3.4;
/** A display glide every BOUT seconds, lasting GLIDE of it. */
const BOUT = 7.5;
const GLIDE = 4;

export const FIRST_DELAY = 70;
const GAP_MIN = 180;
const GAP_MAX = 300;

const G = 9.8;

export interface PairPlan {
  /** Bearing round the ship where they join the circle, and the sense
   *  they go round it (+1 counter-clockwise from above). */
  join: number;
  dir: 1 | -1;
  /** Offsets of the two birds' beats, and of the displays. */
  seed: number;
}

export function planPair(rand: () => number): PairPlan {
  return { join: rand() * Math.PI * 2, dir: rand() < 0.5 ? 1 : -1, seed: rand() * 100 };
}

/** The leading bird's track, `s` metres along it: position (y = altitude) and heading. */
function track(plan: PairPlan, s: number): { x: number; z: number; h: number } {
  const { join, dir } = plan;
  // On the circle at angle a, the tangent (direction of travel)
  const tangentAt = (a: number) => [-Math.sin(a) * dir, Math.cos(a) * dir];
  if (s < RUN) {
    const [tx, tz] = tangentAt(join);
    const back = RUN - s;
    const x = Math.cos(join) * RADIUS - tx * back;
    const z = Math.sin(join) * RADIUS - tz * back;
    return { x, z, h: Math.atan2(-tx, -tz) };
  }
  if (s < RUN + ARC) {
    const a = join + (dir * (s - RUN)) / RADIUS;
    const [tx, tz] = tangentAt(a);
    return { x: Math.cos(a) * RADIUS, z: Math.sin(a) * RADIUS, h: Math.atan2(-tx, -tz) };
  }
  const a = join + (dir * ARC) / RADIUS;
  const [tx, tz] = tangentAt(a);
  const on = s - RUN - ARC;
  return { x: Math.cos(a) * RADIUS + tx * on, z: Math.sin(a) * RADIUS + tz * on, h: Math.atan2(-tx, -tz) };
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** 1 through a display glide, 0 while flapping, eased between. */
export function displayAt(plan: PairPlan, t: number): number {
  const c = (((t + plan.seed) % BOUT) + BOUT) % BOUT;
  return smooth(0, 0.6, c) * (1 - smooth(GLIDE - 0.6, GLIDE, c));
}

/** Where bird `k` (0 lower, leading; 1 upper) is at plan time t. */
export function tropicbirdAt(plan: PairPlan, k: 0 | 1, t: number): Vec3 {
  const s = Math.min(Math.max(SPEED * t - (k === 1 ? TRAIL : 0), 0), 2 * RUN + ARC);
  const p = track(plan, s);
  // The zigzag, swung wider while they display, the same for both birds
  // at the same point of the track so the upper stays over the lower
  const tt = s / SPEED;
  const lateral = ZIG * (0.4 + 0.6 * displayAt(plan, tt)) * Math.sin((tt / ZIG_PERIOD) * Math.PI * 2);
  const nx = Math.cos(p.h);
  const nz = -Math.sin(p.h);
  const y = ALTITUDE + 1.5 * Math.sin(tt * 0.31 + plan.seed) + (k === 1 ? ABOVE : 0);
  return [p.x + nx * lateral, y, p.z + nz * lateral];
}

export interface BirdState {
  position: Vec3;
  heading: number;
  pitch: number;
  bank: number;
  /** Wingbeat strength, and whether to hold the wings at `hold` rather
   *  than beat them: −1 bowed fully down, +1 raised. */
  flap: number;
  hold: number;
  display: number;
}

export function tropicbirdState(plan: PairPlan, k: 0 | 1, t: number): BirdState {
  const dt = 0.05;
  const p = tropicbirdAt(plan, k, t);
  const a = tropicbirdAt(plan, k, t - dt);
  const c = tropicbirdAt(plan, k, t + dt);
  const vx = (c[0] - a[0]) / (2 * dt);
  const vy = (c[1] - a[1]) / (2 * dt);
  const vz = (c[2] - a[2]) / (2 * dt);
  const speed = Math.max(Math.hypot(vx, vz), 0.1);
  const heading = Math.atan2(-vx, -vz);
  const ax = (c[0] - 2 * p[0] + a[0]) / (dt * dt);
  const az = (c[2] - 2 * p[2] + a[2]) / (dt * dt);
  const lateralAcc = ax * Math.cos(heading) - az * Math.sin(heading);
  const bank = Math.max(-0.9, Math.min(0.9, -Math.atan(lateralAcc / G)));
  const display = displayAt(plan, Math.max(0, t - (k === 1 ? TRAIL / SPEED : 0)));
  return {
    position: p,
    heading,
    // The upper bird tips its head down a little as it bows
    pitch: Math.atan2(vy, speed) - (k === 1 ? 0.12 * display : 0),
    bank,
    flap: 1 - display,
    hold: k === 1 ? -0.5 : 0.55,
    display,
  };
}

export function nextGap(rand: () => number): number {
  return DURATION + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}

/** Seeded plan, for tests. */
export function testPair(seed: number): PairPlan {
  return planPair(mulberry32(seed));
}
