import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { WHALE_LENGTH } from '@scene/Underwater/whaleModel';

/**
 * whaleSurfacing — a humpback coming up to breathe within sight of the ship.
 *
 * Every minute or two at the surface, a surfacing is planned from wherever
 * the camera is looking: out past the ship, side-on to the view. Then:
 *
 *   rise    up from below, nose a little high, until the back breaks
 *   cruise  a slow roll along the surface, blowing twice
 *   dive    the arch: the nose goes down and the body rotates over until
 *           the flukes lift clear of the water — the "fluke-up" dive
 *   sink    gone, straight down
 *
 * Heights are relative to the local sea surface; the caller adds the swell.
 * Pure and deterministic in time, so the whole sequence is testable;
 * SurfacingWhale draws it and throws the blows.
 */

export type Vec3 = [number, number, number];

export const SURFACE_SPEED = 2.2; // m/s, a lazy cruise
export const RISE = 3;
export const CRUISE = 7;
export const DIVE = 4.5;
export const SINK = 3.5;
export const DURATION = RISE + CRUISE + DIVE + SINK;
/** Seconds into the surfacing at which it blows: the top of each roll. */
export const BLOW_TIMES = [RISE + CRUISE / 8, RISE + (CRUISE * 5) / 8];

/** Body centre heights relative to the surface. */
export const START_DEPTH = -7;
/** Cruising: the back (≈ 0.8 above the centre) clears the water by a hand. */
export const CRUISE_Y = -0.45;
export const DIVE_END_Y = -6;
export const SINK_END_Y = -16;
/** Fully nosed over at the end of the dive. */
export const DIVE_PITCH = -1.15;

/** Distance from the camera. */
export const NEAR = 90;
export const FAR = 170;
/** Bearing off the view direction, radians (≈ 15–28°): the ship sits at
 *  the centre of most views; the frame reaches ~40° either side. */
export const OFF_CENTRE_MIN = 0.26;
export const OFF_CENTRE_MAX = 0.48;

/** The blowhole, in the whale's own frame (head toward −Z). */
export const BLOWHOLE: Vec3 = [0, 0.72, -WHALE_LENGTH * 0.3];
/** The fluke tips' centre, in the whale's own frame. */
export const FLUKES: Vec3 = [0, 0, WHALE_LENGTH / 2];

export interface Surfacing {
  /** Where the middle of the cruise is. */
  x: number;
  z: number;
  /** Unit direction of travel. */
  dx: number;
  dz: number;
}

/**
 * Plan a surfacing for a camera at `camera` looking along `forward`.
 * `rand` supplies uniform [0, 1) numbers.
 */
export function planSurfacing(camera: Vec3, forward: Vec3, rand: () => number): Surfacing {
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
  // Across the view, so it shows side-on
  const dx = -fz * side;
  const dz = fx * side;

  // Off to one side of the view centre, where the ship usually sits — in
  // open water, not hidden behind the hull — but well inside the frame
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;

  let distance = NEAR + rand() * (FAR - NEAR);
  let x = camera[0] + bx * distance;
  let z = camera[2] + bz * distance;
  // Never under or against the ship: push further out until clear of the
  // whole run (plus a body length either side)
  while (!clearOfHull(x, z, dx, dz) && distance < FAR * 3) {
    distance += 20;
    x = camera[0] + bx * distance;
    z = camera[2] + bz * distance;
  }
  return { x, z, dx, dz };
}

const RUN = (SURFACE_SPEED * DURATION) / 2 + WHALE_LENGTH;

function clearOfHull(x: number, z: number, dx: number, dz: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  for (let s = -RUN; s <= RUN; s += 4) {
    const px = x + dx * s;
    const pz = z + dz * s;
    // Superellipse of the hull grown by ~20 m all round
    if (Math.pow(Math.abs(px) / (A + 20), P) + Math.pow(Math.abs(pz) / (B + 20), P) < 1) return false;
  }
  return true;
}

export interface WhalePose {
  /** Body centre; y relative to the sea surface. */
  position: Vec3;
  /** Yaw; 0 faces −Z. */
  heading: number;
  /** Nose up (+) or down. */
  pitch: number;
}

function ease(u: number): number {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
}

/** Pose `t` seconds into surfacing `s` (clamped to its ends). */
export function surfacingPose(s: Surfacing, t: number): WhalePose {
  const tt = Math.min(Math.max(t, 0), DURATION);
  const along = SURFACE_SPEED * (tt - DURATION / 2);
  const heading = Math.atan2(-s.dx, -s.dz);

  let y: number;
  let pitch: number;
  if (tt < RISE) {
    const u = ease(tt / RISE);
    y = START_DEPTH + (CRUISE_Y - START_DEPTH) * u;
    pitch = 0.22 * (1 - u);
  } else if (tt < RISE + CRUISE) {
    const c = tt - RISE;
    // Two slow rolls, one per breath: the back rises, then settles. The
    // sine starts and ends at zero, so the cruise joins the rise and dive
    const roll = Math.sin((c / CRUISE) * Math.PI * 4);
    y = CRUISE_Y + 0.12 * roll;
    pitch = 0.04 * roll;
  } else if (tt < RISE + CRUISE + DIVE) {
    const u = ease((tt - RISE - CRUISE) / DIVE);
    // The body noses over before it sinks (depth lags the pitch), which is
    // what swings the tail stock up and the flukes clear of the water
    y = CRUISE_Y + (DIVE_END_Y - CRUISE_Y) * u * u;
    pitch = DIVE_PITCH * u;
  } else {
    const u = (tt - RISE - CRUISE - DIVE) / SINK;
    // Leave the dive at its end speed (zero, eased), then accelerate down
    y = DIVE_END_Y + (SINK_END_Y - DIVE_END_Y) * u * u;
    pitch = DIVE_PITCH;
  }

  return { position: [s.x + s.dx * along, y, s.z + s.dz * along], heading, pitch };
}

/** A point given in the whale's own frame, placed by `pose` (y relative to
 *  the surface, as the pose). Pitch about X first, then yaw about Y. */
export function bodyPoint(pose: WhalePose, local: Vec3): Vec3 {
  const [lx, ly, lz] = local;
  const cp = Math.cos(pose.pitch);
  const sp = Math.sin(pose.pitch);
  const y1 = ly * cp - lz * sp;
  const z1 = ly * sp + lz * cp;
  const ch = Math.cos(pose.heading);
  const sh = Math.sin(pose.heading);
  return [
    pose.position[0] + lx * ch + z1 * sh,
    pose.position[1] + y1,
    pose.position[2] - lx * sh + z1 * ch,
  ];
}

/** First surfacing after reaching the surface, then a gap between. */
export const FIRST_DELAY = 20;
export const GAP_MIN = 60;
export const GAP_MAX = 100;

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
