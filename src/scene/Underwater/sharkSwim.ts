import { mulberry32 } from '@lib/random';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

/**
 * sharkSwim — where the sharks patrol.
 *
 * Oceanic whitetips cruise the deep water below the mantas, each on a
 * lazy circle whose centre itself drifts slowly round the ship, so the
 * circling never quite repeats and the shark keeps reappearing out of the
 * fog in new places. Depth rises and falls a little; the body banks
 * gently into the turn and its tail beats faster when it speeds up.
 *
 * Pure and deterministic in time, so testable; SharkPatrol draws them.
 */

export type Vec3 = [number, number, number];

export const SHARK_LENGTH = 3;

/** Circling radius range and angular speed range (rad/s). */
export const CIRCLE_MIN = 14;
export const CIRCLE_MAX = 22;
export const CIRCLE_RATE = 0.09;
/** The circle's centre drifts on a ring this far out, this fast. */
export const DRIFT_RADIUS_MIN = 24;
export const DRIFT_RADIUS_MAX = 38;
export const DRIFT_RATE = 0.012;

/** Depth band (world y): below the mantas, over the garden. */
export const SWIM_TOP = -33;
export const SWIM_BOTTOM = FLOOR_CLAMP_Y + 3;
export const DEPTH_WANDER = 2.5;

export const MAX_BANK = 0.35;

export interface Shark {
  radius: number;
  /** +1 anticlockwise from above, −1 clockwise. */
  dir: number;
  rate: number;
  phase: number;
  driftRadius: number;
  driftPhase: number;
  /** Mean depth. */
  y: number;
  /** Size relative to SHARK_LENGTH. */
  scale: number;
}

export function createSharks(count: number, seed = 31): Shark[] {
  const rand = mulberry32(seed);
  const sharks: Shark[] = [];
  for (let i = 0; i < count; i++) {
    sharks.push({
      radius: CIRCLE_MIN + rand() * (CIRCLE_MAX - CIRCLE_MIN),
      dir: rand() < 0.5 ? -1 : 1,
      rate: CIRCLE_RATE * (0.85 + rand() * 0.3),
      phase: rand() * Math.PI * 2,
      driftRadius: DRIFT_RADIUS_MIN + rand() * (DRIFT_RADIUS_MAX - DRIFT_RADIUS_MIN),
      // Spread round the ship
      driftPhase: (i / count) * Math.PI * 2 + rand(),
      y: SWIM_BOTTOM + DEPTH_WANDER + rand() * (SWIM_TOP - SWIM_BOTTOM - 2 * DEPTH_WANDER),
      scale: 0.85 + rand() * 0.3,
    });
  }
  return sharks;
}

export interface SharkPose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. Euler order YXZ. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Swimming speed, m/s. */
  speed: number;
}

export function sharkPoseAt(s: Shark, t: number): SharkPose {
  const th = s.phase + s.dir * s.rate * t;
  const ph = s.driftPhase + DRIFT_RATE * t;
  // Depth: a slow rise and fall at two incommensurate rates
  const wy1 = 0.05;
  const wy2 = 0.031;
  const position: Vec3 = [
    s.driftRadius * Math.cos(ph) + s.radius * Math.cos(th),
    s.y + DEPTH_WANDER * (0.6 * Math.sin(wy1 * t + s.phase) + 0.4 * Math.sin(wy2 * t + 2 * s.phase)),
    s.driftRadius * Math.sin(ph) + s.radius * Math.sin(th),
  ];
  // Velocity and acceleration (horizontal), for heading and bank
  const w = s.dir * s.rate;
  const vx = -s.driftRadius * DRIFT_RATE * Math.sin(ph) - s.radius * w * Math.sin(th);
  const vz = s.driftRadius * DRIFT_RATE * Math.cos(ph) + s.radius * w * Math.cos(th);
  const ax = -s.driftRadius * DRIFT_RATE ** 2 * Math.cos(ph) - s.radius * w * w * Math.cos(th);
  const az = -s.driftRadius * DRIFT_RATE ** 2 * Math.sin(ph) - s.radius * w * w * Math.sin(th);
  const vy =
    DEPTH_WANDER *
    (0.6 * wy1 * Math.cos(wy1 * t + s.phase) + 0.4 * wy2 * Math.cos(wy2 * t + 2 * s.phase));

  const speed = Math.hypot(vx, vz);
  // Signed turn rate about +Y (positive = yaw growing, a left turn)
  const turn = (vz * ax - vx * az) / Math.max(speed * speed, 1e-6);
  return {
    position,
    yaw: Math.atan2(-vx, -vz),
    pitch: Math.atan2(vy, speed),
    // Lean into the turn: yaw increasing (turning left) rolls left
    roll: Math.max(-MAX_BANK, Math.min(MAX_BANK, turn * speed * 0.6)),
    speed,
  };
}
