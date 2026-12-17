import { mulberry32 } from '@lib/random';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';

/**
 * barracudaMill — a "barracuda tornado": a school of chevron barracuda
 * milling in a tall slow column in the deep water, near the seafloor.
 *
 * The column turns as a whole (every fish keeps its place in it, so they
 * never swim through one another), wider at the top than the bottom, and
 * its axis sways and twists over its height so it looks alive rather than
 * spun. Each fish wanders a little about its place.
 *
 * Bring the camera in and the school opens round it: every fish within
 * REACH is pushed straight away from the lens by a smooth falloff, so a
 * hollow forms where you are and closes behind you. The push is chosen
 * monotonic in distance (fish never pass through one another to get out
 * of the way) and leaves none closer than PUSH. Pure in time and camera
 * position, so it needs no state.
 */

export type Vec3 = [number, number, number];

export const BARRACUDA_LENGTH = 1.25;
/** Foot of the column's axis, and its height. */
export const BASE: Vec3 = [-12, -47, 40];
export const HEIGHT = 12;
/** Column radius at the bottom and the top. */
export const R_BOTTOM = 2;
export const R_TOP = 3.6;
/** Spread in and out of that radius. */
const R_SPREAD = 0.8;
/** Turn rate of the whole column (rad/s; −: clockwise from above). */
export const OMEGA = -0.24;
const WANDER = 0.12;
/** Sway of the axis over its height. */
const SWAY = 1.1;
/** Opens round the camera: pushed off by up to PUSH within REACH. */
export const REACH = 8;
export const PUSH = 3.5;
export const MIN_GAP = 0.7;
/** Kept this far over the sand. */
const FLOOR_CLEAR = 1;

export const COUNT_HIGH = 140;
export const COUNT_LOW = 70;

export interface Barracuda {
  /** Height fraction up the column, angle round it, radius out. */
  h: number;
  angle: number;
  r: number;
  phase: number;
  scale: number;
}

const radiusAt = (h: number) => R_BOTTOM + (R_TOP - R_BOTTOM) * h;

function axisAt(h: number, t: number): [number, number] {
  return [
    BASE[0] + SWAY * Math.sin(t * 0.07 + h * 2.2),
    BASE[2] + SWAY * Math.cos(t * 0.053 + h * 1.7),
  ];
}

/** Place without wander or push, at time t. */
function placeAt(b: Barracuda, t: number): Vec3 {
  const [ax, az] = axisAt(b.h, t);
  const a = b.angle + OMEGA * t;
  return [ax + Math.cos(a) * b.r, BASE[1] + b.h * HEIGHT, az + Math.sin(a) * b.r];
}

export function createSchool(count: number, seed = 0xba22): Barracuda[] {
  const rand = mulberry32(seed);
  const school: Barracuda[] = [];
  let tries = 0;
  while (school.length < count && tries < count * 500) {
    tries++;
    const h = rand();
    const b: Barracuda = {
      h,
      angle: rand() * Math.PI * 2,
      r: radiusAt(h) + (rand() * 2 - 1) * R_SPREAD,
      phase: rand() * Math.PI * 2,
      scale: 0.85 + rand() * 0.3,
    };
    // The column is rigid, so spacing at t = 0 (with room for the wander,
    // and the sway that shears neighbours at different heights) holds
    const p = placeAt(b, 0);
    const clear = school.every((o) => {
      const q = placeAt(o, 0);
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > MIN_GAP + 2 * WANDER + 0.25;
    });
    if (clear) school.push(b);
  }
  return school;
}

export interface BarracudaPose {
  position: Vec3;
  heading: number;
}

export function barracudaAt(b: Barracuda, t: number, camera: Vec3): BarracudaPose {
  const p = placeAt(b, t);
  p[0] += WANDER * Math.sin(t * 0.31 + b.phase);
  p[1] += WANDER * Math.sin(t * 0.23 + b.phase * 1.7);
  p[2] += WANDER * Math.cos(t * 0.27 + b.phase * 0.6);

  // Open round the camera: d → d + PUSH·(1 − d/REACH)², monotonic as
  // 2·PUSH < REACH
  const vx = p[0] - camera[0];
  const vy = p[1] - camera[1];
  const vz = p[2] - camera[2];
  const d = Math.hypot(vx, vy, vz);
  if (d < REACH) {
    const push = PUSH * (1 - d / REACH) ** 2;
    if (d > 1e-6) {
      p[0] += (vx / d) * push;
      p[1] += (vy / d) * push;
      p[2] += (vz / d) * push;
    } else {
      p[1] += push;
    }
  }
  const floor = FLOOR_Y + terrainHeight(p[0], p[2]) + FLOOR_CLEAR;
  if (p[1] < floor) p[1] = floor;

  // Swimming round the column: along the tangent of the turn
  const a = b.angle + OMEGA * t;
  const s = Math.sign(OMEGA);
  const tx = -Math.sin(a) * s;
  const tz = Math.cos(a) * s;
  return { position: p, heading: Math.atan2(-tx, -tz) };
}
