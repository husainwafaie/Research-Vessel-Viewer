import { mulberry32 } from '@lib/random';

/**
 * tunaRun — a school of yellowfin tuna tearing through mid-water.
 *
 * Planned from the camera like the other passes: an S-curve across the
 * view, its middle CLOSEST_MIN…MAX ahead, from out of the fog on one side
 * into it on the other, at a hard 9 m/s. The school is a flattened, packed
 * ellipsoid of fish laid out once from the plan's seed (rejection sampled
 * so no two are closer than MIN_GAP); every fish follows the same curve,
 * offset along, across and up it, so the school bends round the swerve
 * as one, each banking into it, with a small wander of its own.
 *
 * Pure and deterministic in time; TunaSchool draws it.
 */

export type Vec3 = [number, number, number];

export const TUNA_LENGTH = 1.6;
export const SPEED = 9;
/** Half the run, each side of the middle. */
export const HALF_RUN = 115;
export const DURATION = (2 * HALF_RUN) / SPEED;

export const CLOSEST_MIN = 18;
export const CLOSEST_MAX = 30;
/** Sideways swing of the S, and the rise and fall along it. */
export const SWERVE = 9;
export const UNDULATE = 2.5;
/** Depth band for the path itself. */
export const TOP_Y = -16;
export const BOTTOM_Y = -34;

/** School half-sizes: along, across, up. */
export const SCHOOL: Vec3 = [6.5, 4.2, 2.2];
export const MIN_GAP = 1.15;
const WANDER = 0.25;
const G = 9.81;
const MAX_BANK = 0.55;

export const FIRST_DELAY = 45;
export const GAP_MIN = 100;
export const GAP_MAX = 160;

export interface TunaRun {
  /** Middle of the run, and unit vectors along it and across it (to its
   *  side the S swings toward first). */
  centre: Vec3;
  along: [number, number];
  across: [number, number];
  offsets: Vec3[];
  phases: number[];
}

export function planRun(camera: Vec3, forward: Vec3, count: number, rand: () => number): TunaRun {
  let fx = forward[0];
  let fz = forward[2];
  const len = Math.hypot(fx, fz);
  if (len < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= len;
    fz /= len;
  }
  const side = rand() < 0.5 ? -1 : 1;
  const along: [number, number] = [-fz * side, fx * side];
  // The S swings toward and away from the camera
  const across: [number, number] = [fx, fz];
  const d = CLOSEST_MIN + rand() * (CLOSEST_MAX - CLOSEST_MIN);
  const y = Math.min(TOP_Y, Math.max(BOTTOM_Y, camera[1] + (rand() - 0.5) * 8));
  const r = mulberry32(Math.floor(rand() * 1e9));
  const offsets: Vec3[] = [];
  let tries = 0;
  while (offsets.length < count && tries < count * 400) {
    tries++;
    const p: Vec3 = [(r() * 2 - 1) * SCHOOL[0], (r() * 2 - 1) * SCHOOL[1], (r() * 2 - 1) * SCHOOL[2]];
    if ((p[0] / SCHOOL[0]) ** 2 + (p[1] / SCHOOL[1]) ** 2 + (p[2] / SCHOOL[2]) ** 2 > 1) continue;
    // Room for the wander of both fish too
    if (offsets.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < MIN_GAP + 2 * WANDER)) continue;
    offsets.push(p);
  }
  return {
    centre: [camera[0] + fx * d, y, camera[2] + fz * d],
    along,
    across,
    offsets,
    phases: offsets.map(() => r() * Math.PI * 2),
  };
}

/** The path at distance s along it (s = 0 is the middle). */
export function pathAt(run: TunaRun, s: number): Vec3 {
  // Two bends across the run: hard enough to bank the school into them
  const w = SWERVE * Math.sin((2 * Math.PI * s) / HALF_RUN);
  const y = run.centre[1] + UNDULATE * Math.sin((Math.PI * s) / 70);
  return [
    run.centre[0] + run.along[0] * s + run.across[0] * w,
    y,
    run.centre[2] + run.along[1] * s + run.across[1] * w,
  ];
}

export interface TunaPose {
  position: Vec3;
  heading: number;
  pitch: number;
  bank: number;
}

/** Fish `i`, `t` seconds into the run. */
export function tunaAt(run: TunaRun, i: number, t: number): TunaPose {
  const [fa, fc, fu] = run.offsets[i];
  const ph = run.phases[i];
  // Each fish's own place on the curve, wandering a little
  const s = SPEED * t - HALF_RUN + fa + WANDER * Math.sin(t * 0.9 + ph);
  const h = 0.5;
  const a = pathAt(run, s - h);
  const b = pathAt(run, s + h);
  const tx = (b[0] - a[0]) / (2 * h);
  const ty = (b[1] - a[1]) / (2 * h);
  const tz = (b[2] - a[2]) / (2 * h);
  const th = Math.hypot(tx, tz);
  // Across the path, horizontal: (−tz, tx)/|t|
  const nx = -tz / th;
  const nz = tx / th;
  const p = pathAt(run, s);
  const across = fc + WANDER * Math.sin(t * 0.7 + ph * 1.3);
  const up = fu + WANDER * Math.sin(t * 1.1 + ph * 0.7);
  // Bank into the turn: the path's curvature at this fish
  const c0 = pathAt(run, s - 2 * h);
  const c1 = pathAt(run, s + 2 * h);
  const h0 = Math.atan2(-(p[0] - c0[0]), -(p[2] - c0[2]));
  const h1 = Math.atan2(-(c1[0] - p[0]), -(c1[2] - p[2]));
  let dh = h1 - h0;
  if (dh > Math.PI) dh -= Math.PI * 2;
  if (dh < -Math.PI) dh += Math.PI * 2;
  const kappa = dh / (2 * h);
  return {
    position: [p[0] + nx * across, p[1] + up, p[2] + nz * across],
    heading: Math.atan2(-tx, -tz),
    pitch: Math.atan2(ty, th),
    bank: Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((SPEED * SPEED * kappa) / G))),
  };
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
