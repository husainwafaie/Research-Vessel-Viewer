import { FLOOR_CLAMP_Y } from './seafloorHeight';

/**
 * spermWhaleDive — a sperm whale diving past the diver's view.
 *
 * Planned from the camera when it begins, like the humpback's passes: the
 * whale comes in level just under the keel, out of the fog, noses down
 * into a steep dive across the view, its steepest point CLOSEST_MIN…MAX
 * ahead of the camera, then levels off above the bottom (where it would
 * hunt) and swims off into the dark.
 *
 * Height is a smoothstep of horizontal distance, so the dive steepens and
 * eases off without a kink; the whale moves at constant speed along that
 * curve (an arc-length table built when the dive is planned). Pure and
 * deterministic given `rand`; SpermWhale schedules and draws it, and
 * clicks as it goes.
 */

export type Vec3 = [number, number, number];

export const SPERM_WHALE_LENGTH = 14;
/** Speed along the path, m/s: sperm whales descend at ~1–1.5. */
export const SPEED = 1.6;

/** Level-in height (below the keel) and the level-off height. */
export const TOP_Y = -9;
export const BOTTOM_Y = FLOOR_CLAMP_Y + 9;
/** Horizontal span of the dive: steep, its steepest ~41° down. */
export const DIVE_SPAN = 50;
/** Level runs before and after the dive, so it comes out of the fog
 *  and goes back into it. */
export const LEAD = 70;
export const RUN = 110;

export const CLOSEST_MIN = 26;
export const CLOSEST_MAX = 36;

export const FIRST_DELAY = 75;
export const GAP_MIN = 150;
export const GAP_MAX = 240;

const smooth = (u: number) => u * u * (3 - 2 * u);

/** Height along the path at horizontal distance x (0 = dive begins). */
export function heightAt(x: number): number {
  const u = Math.min(1, Math.max(0, x / DIVE_SPAN));
  return TOP_Y + (BOTTOM_Y - TOP_Y) * smooth(u);
}

/** dy/dx along the path. */
export function slopeAt(x: number): number {
  if (x <= 0 || x >= DIVE_SPAN) return 0;
  const u = x / DIVE_SPAN;
  return ((BOTTOM_Y - TOP_Y) * 6 * u * (1 - u)) / DIVE_SPAN;
}

export interface SpermWhaleDive {
  /** Where the dive begins (x = 0), and the horizontal heading (unit). */
  origin: [number, number];
  dir: [number, number];
  duration: number;
  /** Arc length → horizontal distance, sampled every TABLE_STEP metres. */
  table: Float32Array;
}

const TABLE_STEP = 0.5;

export function planDive(camera: Vec3, forward: Vec3, rand: () => number): SpermWhaleDive {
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
  // Across the view, left or right, angled a little toward or away
  const side = rand() < 0.5 ? -1 : 1;
  const skew = (rand() - 0.5) * 0.6;
  const ax0 = -fz * side;
  const az0 = fx * side;
  const dx = ax0 * Math.cos(skew) - az0 * Math.sin(skew);
  const dz = ax0 * Math.sin(skew) + az0 * Math.cos(skew);

  // The steepest point (mid-dive) passes in front of the camera
  const closest = CLOSEST_MIN + rand() * (CLOSEST_MAX - CLOSEST_MIN);
  const mx = camera[0] + fx * closest;
  const mz = camera[2] + fz * closest;
  const origin: [number, number] = [mx - dx * (DIVE_SPAN / 2), mz - dz * (DIVE_SPAN / 2)];

  // Arc length of the whole path, tabulated
  const xs: number[] = [-LEAD];
  let x = -LEAD;
  let s = 0;
  const h = 0.05;
  while (x < DIVE_SPAN + RUN) {
    const sl = slopeAt(x + h / 2);
    const ds = h * Math.sqrt(1 + sl * sl);
    // Every table entry crossed in this step, placed exactly within it
    while ((xs.length) * TABLE_STEP <= s + ds) {
      xs.push(x + (h * (xs.length * TABLE_STEP - s)) / ds);
    }
    x += h;
    s += ds;
  }
  xs.push(x);
  return {
    origin,
    dir: [dx, dz],
    duration: s / SPEED,
    table: Float32Array.from(xs),
  };
}

export interface SpermWhalePose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. Euler order YXZ. */
  yaw: number;
  /** Nose up positive. */
  pitch: number;
}

export function spermWhalePoseAt(d: SpermWhaleDive, t: number): SpermWhalePose {
  const s = Math.min(Math.max(t, 0), d.duration) * SPEED;
  const k = s / TABLE_STEP;
  const i = Math.min(Math.floor(k), d.table.length - 2);
  const f = Math.min(1, k - i);
  const x = d.table[i] + (d.table[i + 1] - d.table[i]) * f;
  return {
    position: [d.origin[0] + d.dir[0] * x, heightAt(x), d.origin[1] + d.dir[1] * x],
    yaw: Math.atan2(-d.dir[0], -d.dir[1]),
    pitch: Math.atan(slopeAt(x)),
  };
}

/** Seconds until the next dive after one ends. */
export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
