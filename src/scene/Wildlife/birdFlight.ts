import { mulberry32 } from '@lib/random';

/**
 * birdFlight — where the seabirds fly.
 *
 * Gulls kite around the ship above the mast (the top is at y ≈ 25): each
 * holds a circle whose centre wanders slowly, rising and sinking a little,
 * gliding mostly and flapping in bursts. A bird in a steady turn banks at
 * atan(v² / rg), so tighter, faster circles lean harder — into the turn.
 *
 * Albatrosses sweep a wide loop out on the open sea, skimming the swell:
 * the dynamic-soaring cycle of a climb into the wind, a banked turn at the
 * top and a long swoop back down to within a metre or two of the waves,
 * almost never flapping. Their height is relative to the sea surface, so
 * they ride over the swell.
 *
 * Pure and deterministic in time; Seabirds draws it.
 */

export const GRAVITY = 9.8;

export type Vec3 = [number, number, number];

export interface BirdPose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. */
  heading: number;
  /** Nose up (+) or down. */
  pitch: number;
  /** Roll about the body axis; applied after yaw and pitch ('YXZ'). */
  bank: number;
  /** 0 = gliding, 1 = flapping hard. */
  flap: number;
}

// ── Gulls ──

export const MAST_TOP = 25.2;
export const GULL_ALT_MIN = 31;
export const GULL_ALT_MAX = 46;
/** Altitude swing either side of a gull's mean height. */
export const GULL_BOB = 2.5;
export const GULL_RADIUS_MIN = 14;
export const GULL_RADIUS_MAX = 38;
/** How far a circle's centre wanders. */
export const GULL_DRIFT = 8;

export interface Gull {
  cx: number;
  cz: number;
  radius: number;
  altitude: number;
  speed: number;
  /** +1 circles from +x toward +z (clockwise from above), −1 the other way. */
  dir: number;
  phase: number;
  flapSeed: number;
}

export function createGulls(count: number, seed = 5): Gull[] {
  const rand = mulberry32(seed);
  return Array.from({ length: count }, () => ({
    cx: (rand() * 2 - 1) * 12,
    cz: (rand() * 2 - 1) * 24,
    radius: GULL_RADIUS_MIN + rand() * (GULL_RADIUS_MAX - GULL_RADIUS_MIN),
    altitude: GULL_ALT_MIN + GULL_BOB + rand() * (GULL_ALT_MAX - GULL_ALT_MIN - 2 * GULL_BOB),
    speed: 8 + rand() * 4,
    dir: rand() < 0.5 ? -1 : 1,
    phase: rand() * Math.PI * 2,
    flapSeed: rand() * Math.PI * 2,
  }));
}

/** Bank angle for a level turn at `speed` on radius `radius`. */
export function turnBank(speed: number, radius: number): number {
  return Math.atan((speed * speed) / (radius * GRAVITY));
}

export function gullPose(g: Gull, t: number): BirdPose {
  const w = (g.dir * g.speed) / g.radius;
  const theta = g.phase + w * t;
  const cx = g.cx + GULL_DRIFT * Math.sin(0.04 * t + g.phase);
  const cz = g.cz + GULL_DRIFT * Math.cos(0.031 * t + g.phase);
  const x = cx + g.radius * Math.cos(theta);
  const z = cz + g.radius * Math.sin(theta);
  const y = g.altitude + GULL_BOB * Math.sin(0.17 * t + g.phase * 1.3);

  const vx = -g.radius * w * Math.sin(theta) + GULL_DRIFT * 0.04 * Math.cos(0.04 * t + g.phase);
  const vz = g.radius * w * Math.cos(theta) - GULL_DRIFT * 0.031 * Math.sin(0.031 * t + g.phase);
  const vy = GULL_BOB * 0.17 * Math.cos(0.17 * t + g.phase * 1.3);

  // Flap in bursts — about a third of the time — and glide between
  const burst = Math.sin(0.45 * t + g.flapSeed);
  const flap = smoothstep(0.35, 0.6, burst);

  return {
    position: [x, y, z],
    heading: Math.atan2(-vx, -vz),
    pitch: Math.atan2(vy, Math.hypot(vx, vz)),
    // dir +1 runs x → z, a right turn seen from above (y up, heading 0 = −Z),
    // and a right turn rolls the right wing down: negative bank
    bank: -g.dir * turnBank(g.speed, g.radius),
    flap,
  };
}

// ── Albatrosses ──

export const SKIM_MIN = 1.2; // lowest pass above the sea
export const SKIM_CLIMB = 6; // top of the soaring climb, above that
const SOAR_RATE = 0.33; // soaring cycles, rad/s

export interface Albatross {
  rx: number;
  rz: number;
  speed: number;
  dir: number;
  phase: number;
}

export function createAlbatrosses(count: number, seed = 9): Albatross[] {
  const rand = mulberry32(seed);
  return Array.from({ length: count }, () => ({
    rx: 95 + rand() * 40,
    rz: 120 + rand() * 50,
    speed: 13 + rand() * 4,
    dir: rand() < 0.5 ? -1 : 1,
    phase: rand() * Math.PI * 2,
  }));
}

/**
 * An albatross's pose, with position[1] its height ABOVE THE SEA SURFACE
 * (the caller adds the local wave height).
 */
export function albatrossPose(a: Albatross, t: number): BirdPose {
  const mean = (a.rx + a.rz) / 2;
  const w = (a.dir * a.speed) / mean;
  const theta = a.phase + w * t;
  const x = a.rx * Math.cos(theta);
  const z = a.rz * Math.sin(theta);
  const vx = -a.rx * w * Math.sin(theta);
  const vz = a.rz * w * Math.cos(theta);

  // Climb, turn at the top, swoop back down to skim the waves
  const soar = Math.sin(SOAR_RATE * t + a.phase);
  const lift = Math.max(0, soar);
  const y = SKIM_MIN + SKIM_CLIMB * lift * lift;
  const vy = soar > 0 ? SKIM_CLIMB * 2 * lift * SOAR_RATE * Math.cos(SOAR_RATE * t + a.phase) : 0;

  // Banking hardest round the top of the climb, wings near level skimming
  const bank = -a.dir * (turnBank(a.speed, mean) + 0.7 * lift);

  return {
    position: [x, y, z],
    heading: Math.atan2(-vx, -vz),
    pitch: Math.atan2(vy, Math.hypot(vx, vz)),
    bank,
    flap: 0,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return u * u * (3 - 2 * u);
}
