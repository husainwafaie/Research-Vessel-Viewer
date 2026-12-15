import { mulberry32 } from '@lib/random';

/**
 * hammerheadMill — where the scalloped hammerheads school.
 *
 * By day hammerheads gather in schools that mill in a slow loop, all one
 * way, a loose stream of animals rather than a tight ball. Here the stream
 * runs round a circle MILL_RADIUS across whose centre (the "station")
 * itself drifts round the ship once every ~13 minutes, so the school keeps
 * passing through new views. Each shark holds a place in the stream (how
 * far back, how far out, how high) and wanders a little about it.
 *
 * Mean depth sits below the whale shark's loop and the bait ball, inside
 * the mantas' band, which they cross at speed. Pure and deterministic in
 * time; HammerheadSchool draws them.
 */

export type Vec3 = [number, number, number];

export const HAMMERHEAD_LENGTH = 2.7;

/** Depth of the school's middle, world y. */
export const SCHOOL_Y = -30;
/** The station drifts on a ring this far out, this fast (rad/s). */
export const STATION_RADIUS = 36;
export const STATION_RATE = 0.008;
/** The loop the stream mills round, and its cruise speed. */
export const MILL_RADIUS = 10;
export const CRUISE_SPEED = 1.3;
/** Arc of the loop the stream fills, radians, leader to straggler. */
export const STREAM_ARC = 2.3;
/** Spread of places across and up/down the stream, metres either way. */
export const SPREAD_OUT = 2.6;
export const SPREAD_UP = 2.2;
/** Wander about each place, metres. */
export const WANDER = 0.6;

export const MAX_BANK = 0.3;

export interface Hammerhead {
  /** How far back along the stream, radians. */
  back: number;
  /** Offset out from the loop and up from the school's middle. */
  out: number;
  up: number;
  /** Wander phases and size relative to HAMMERHEAD_LENGTH. */
  phase: number;
  scale: number;
}

/** Turning direction: +1 anticlockwise from above. Fixed, as schools mill
 *  one way. */
const DIR = 1;
const OMEGA = CRUISE_SPEED / MILL_RADIUS;

export function createSchool(count: number, seed = 47): Hammerhead[] {
  const rand = mulberry32(seed);
  const school: Hammerhead[] = [];
  for (let i = 0; i < count; i++) {
    // Stratified along the stream so neighbours never start on top of
    // each other, alternating sides across it
    const slot = count > 1 ? i / (count - 1) : 0;
    school.push({
      back: slot * STREAM_ARC + (rand() - 0.5) * (STREAM_ARC / count) * 0.6,
      out: (i % 2 ? 1 : -1) * SPREAD_OUT * (0.25 + 0.75 * rand()),
      up: (rand() * 2 - 1) * SPREAD_UP,
      phase: rand() * Math.PI * 2,
      scale: 0.85 + rand() * 0.3,
    });
  }
  return school;
}

/** The centre the stream mills round at time t. */
export function stationAt(t: number): Vec3 {
  const a = 2.4 + STATION_RATE * t;
  return [STATION_RADIUS * Math.cos(a), SCHOOL_Y, STATION_RADIUS * Math.sin(a)];
}

export function hammerheadAt(h: Hammerhead, t: number): Vec3 {
  const [cx, cy, cz] = stationAt(t);
  const th = DIR * OMEGA * t - DIR * h.back;
  const r = MILL_RADIUS + h.out + WANDER * Math.sin(0.21 * t + h.phase);
  return [
    cx + r * Math.cos(th),
    cy + h.up + WANDER * 0.8 * Math.sin(0.17 * t + 2.3 * h.phase),
    cz + r * Math.sin(th),
  ];
}

export interface HammerheadPose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. Euler order YXZ. */
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
}

const DT = 0.05;

export function hammerheadPoseAt(h: Hammerhead, t: number): HammerheadPose {
  const p0 = hammerheadAt(h, t - DT);
  const p1 = hammerheadAt(h, t);
  const p2 = hammerheadAt(h, t + DT);
  const vx = (p2[0] - p0[0]) / (2 * DT);
  const vy = (p2[1] - p0[1]) / (2 * DT);
  const vz = (p2[2] - p0[2]) / (2 * DT);
  const ax = (p2[0] - 2 * p1[0] + p0[0]) / (DT * DT);
  const az = (p2[2] - 2 * p1[2] + p0[2]) / (DT * DT);
  const speed = Math.hypot(vx, vz);
  // Signed turn rate about +Y (positive = yaw growing, a left turn)
  const turn = (vz * ax - vx * az) / Math.max(speed * speed, 1e-6);
  return {
    position: p1,
    yaw: Math.atan2(-vx, -vz),
    pitch: Math.atan2(vy, speed),
    roll: Math.max(-MAX_BANK, Math.min(MAX_BANK, turn * speed * 0.6)),
    speed: Math.hypot(vx, vy, vz),
  };
}
