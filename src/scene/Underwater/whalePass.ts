import { FLOOR_CLAMP_Y } from './seafloorHeight';

/**
 * whalePass — where and when a humpback crosses the diver's view.
 *
 * A pass is planned from the camera at the moment it begins: a straight,
 * level line across the view direction, closest approach CLOSEST_MIN…MAX
 * units ahead (inside underwater visibility, outside arm's reach), from
 * out of the fog on one side into the fog on the other. Mid-water only:
 * below the keel, above the coral. Pure, so the swim is repeatable and
 * testable; WhalePasses schedules the passes and draws the animal.
 */

export type Vec3 = [number, number, number];

export interface WhalePass {
  start: Vec3;
  end: Vec3;
  duration: number;
}

/** Cruise speed, world units/s (≈ m/s horizontally; a humpback cruises
 *  at 2–5). */
export const CRUISE_SPEED = 3.5;
/** Closest approach to the camera, world units. */
export const CLOSEST_MIN = 26;
export const CLOSEST_MAX = 40;
/**
 * Each end of the line is this far either side of closest approach: far
 * enough that the exp² water fog (density 0.012 shallow … 0.02 deep) has
 * the animal at under a tenth of its contrast where it appears and leaves.
 */
export const HALF_RUN = 130;
/** Swimming depth band (world y): under the keel, over the garden. */
export const SWIM_TOP = -14;
export const SWIM_BOTTOM = FLOOR_CLAMP_Y + 8;

/** First pass after diving, then a gap of GAP_MIN…GAP_MAX between passes. */
export const FIRST_PASS_DELAY = 20;
export const GAP_MIN = 90;
export const GAP_MAX = 150;

/**
 * Plan a pass for a camera at `camera` looking along `forward` (any
 * length). `rand` supplies uniform [0, 1) numbers.
 */
export function planPass(camera: Vec3, forward: Vec3, rand: () => number): WhalePass {
  // Horizontal view direction (fall back to −Z when looking straight up/down)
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
  // Across the view, left or right at random
  const side = rand() < 0.5 ? -1 : 1;
  const ax = -fz * side;
  const az = fx * side;

  const closest = CLOSEST_MIN + rand() * (CLOSEST_MAX - CLOSEST_MIN);
  const cx = camera[0] + fx * closest;
  const cz = camera[2] + fz * closest;
  // Near the camera's own depth, inside the band
  const y = Math.min(SWIM_TOP, Math.max(SWIM_BOTTOM, camera[1] + (rand() - 0.5) * 12));

  return {
    start: [cx - ax * HALF_RUN, y, cz - az * HALF_RUN],
    end: [cx + ax * HALF_RUN, y, cz + az * HALF_RUN],
    duration: (2 * HALF_RUN) / CRUISE_SPEED,
  };
}

export interface WhalePose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z, as rovDive's headingAlong. */
  heading: number;
}

/** Pose `t` seconds into a pass (clamped to its ends). A slow vertical
 *  undulation rides on the line, as a fluking body rises and falls. */
export function whalePoseAt(pass: WhalePass, t: number): WhalePose {
  const u = Math.min(Math.max(t / pass.duration, 0), 1);
  const dx = pass.end[0] - pass.start[0];
  const dz = pass.end[2] - pass.start[2];
  return {
    position: [
      pass.start[0] + dx * u,
      pass.start[1] + Math.sin(t * 0.35) * 0.6,
      pass.start[2] + dz * u,
    ],
    heading: Math.atan2(-dx, -dz),
  };
}

/** Seconds until the next pass after one ends. */
export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
