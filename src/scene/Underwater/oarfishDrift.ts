/**
 * oarfishDrift — a giant oarfish in the deep mid-water.
 *
 * The longest bony fish: a silver ribbon several metres long, a crimson
 * fin down its whole back and a crest of long red rays over its head. It
 * swims without bending its body, by waves running down that fin, and is
 * mostly seen hanging head-up in the water column, almost motionless. This
 * one hangs for a while, tips slowly over to glide a short way, nearly
 * level, and rises back upright.
 *
 * Its middle follows a slow loop round HOME, advancing quickly while it
 * glides and barely at all while it hangs, and it tips over about that
 * middle, so neither end swings far; the body runs straight from the
 * snout (the model bends it a little). Pure and deterministic in
 * time; Oarfish draws it.
 */

export type Vec3 = [number, number, number];

export const LENGTH = 7.5;
/** Centre of the fish's loop: between the mid-water and twilight stops. */
export const HOME: Vec3 = [20, -31, 31];
export const LOOP_RADIUS = 6;
/** Bob while it hangs, metres. */
export const BOB = 0.6;

/** One posture cycle, seconds, and its parts. */
export const CYCLE = 96;
const HANG_END = 42;
const TILT = 12;
const GLIDE = 30;
const RISE = 12;
/** Speed along the loop gliding, and the creep while it hangs, m/s. */
export const GLIDE_SPEED = 0.38;
export const HANG_SPEED = 0.03;
/** Pitch hanging (nearly straight up) and gliding (a touch nose down). */
export const HANG_PITCH = 1.42;
export const GLIDE_PITCH = -0.06;

export interface OarfishPose {
  /** The snout. */
  head: Vec3;
  /** Yaw about +Y (0 faces −Z), then pitch, nose up (+), then roll. */
  yaw: number;
  pitch: number;
  roll: number;
  /** How upright it hangs (1) versus gliding level (0). */
  upright: number;
  /** Effort of the fin's ripple, 0 … 1. */
  swim: number;
}

function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** How upright at phase c (seconds into the cycle). */
function uprightAt(c: number): number {
  if (c < HANG_END) return 1;
  if (c < HANG_END + TILT) return 1 - smooth((c - HANG_END) / TILT);
  if (c < HANG_END + TILT + GLIDE) return 0;
  if (c < HANG_END + TILT + GLIDE + RISE) return smooth((c - HANG_END - TILT - GLIDE) / RISE);
  return 1;
}

// Distance along the loop through one cycle, tabulated
const STEP = 0.1;
const TABLE = (() => {
  const n = Math.round(CYCLE / STEP);
  const d = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = uprightAt((i + 0.5) * STEP);
    d[i + 1] = d[i] + (HANG_SPEED + (GLIDE_SPEED - HANG_SPEED) * (1 - v)) * STEP;
  }
  return d;
})();
const PER_CYCLE = TABLE[TABLE.length - 1];

function distanceAt(t: number): number {
  const k = Math.floor(t / CYCLE);
  const f = (t - k * CYCLE) / STEP;
  const i = Math.min(TABLE.length - 2, Math.floor(f));
  return k * PER_CYCLE + TABLE[i] + (TABLE[i + 1] - TABLE[i]) * (f - i);
}

export function oarfishPose(t: number): OarfishPose {
  const c = ((t % CYCLE) + CYCLE) % CYCLE;
  const upright = uprightAt(c);
  const a = distanceAt(t) / LOOP_RADIUS;
  const mid: Vec3 = [
    HOME[0] + LOOP_RADIUS * Math.cos(a),
    HOME[1] + BOB * Math.sin(t * 0.11) * upright,
    HOME[2] + LOOP_RADIUS * Math.sin(a),
  ];
  // Facing along the loop (counter-clockwise from above: +x toward +z)
  const tx = -Math.sin(a);
  const tz = Math.cos(a);
  const yaw = Math.atan2(-tx, -tz);
  const pitch = GLIDE_PITCH + (HANG_PITCH - GLIDE_PITCH) * upright;
  const back = tailward({ yaw, pitch });
  const head: Vec3 = [
    mid[0] - back[0] * LENGTH * 0.5,
    mid[1] - back[1] * LENGTH * 0.5,
    mid[2] - back[2] * LENGTH * 0.5,
  ];
  const roll = 0.08 * Math.sin(t * 0.07) + 0.12 * (1 - upright) * Math.sin(t * 0.21);
  // The fin works hardest through the tilt and the glide
  const tipping = 1 - Math.abs(upright - 0.5) * 2;
  const swim = Math.min(1, 0.2 + 0.6 * (1 - upright) + 0.4 * tipping);
  return { head, yaw, pitch, roll, upright, swim };
}

/** Unit vector from the snout toward the tail. */
export function tailward(p: Pick<OarfishPose, 'yaw' | 'pitch'>): Vec3 {
  const cp = Math.cos(p.pitch);
  // The nose points (−sin yaw·cos pitch, sin pitch, −cos yaw·cos pitch)
  return [Math.sin(p.yaw) * cp, -Math.sin(p.pitch), Math.cos(p.yaw) * cp];
}
