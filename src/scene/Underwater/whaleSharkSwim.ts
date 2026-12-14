/**
 * whaleSharkSwim — where the whale shark cruises.
 *
 * One animal, ten metres long, cruising slowly at mid-water on a wide
 * loop round the ship's midsection. The loop's axes turn slowly, so the
 * shark keeps arriving from new directions instead of tracing one fixed
 * oval. Its depth rises and falls a little, gently, as a filter-feeder's
 * does. It passes below the default dive view and across the tour's
 * mid-water stop, well under the bait ball and clear of the hull.
 *
 * Heading, pitch and bank are taken from the path's own velocity and
 * acceleration, so the body always points along its motion and leans a
 * little into the turn. Pure and deterministic in time, so testable;
 * WhaleShark draws it.
 */

export type Vec3 = [number, number, number];

export const WHALE_SHARK_LENGTH = 10;

/** Loop centre and semi-axes (m). */
export const CENTRE: Vec3 = [0, -22, 24];
export const RX = 26;
export const RZ = 36;
/** Cruising speed along the loop (m/s): an unhurried filter-feeder. */
export const CRUISE_SPEED = 1.1;
/** How fast the loop's axes turn (rad/s): a full turn in ~26 minutes. */
export const PRECESSION = 0.004;
/** Slow rise and fall about CENTRE's depth (m). */
export const DEPTH_WANDER = 2;
const DEPTH_RATE = 0.021;

export const MAX_BANK = 0.2;

/** Mean radius of the loop, for turning arc length into angle. */
const MEAN_R = Math.sqrt((RX * RX + RZ * RZ) / 2);
const OMEGA = CRUISE_SPEED / MEAN_R;

/** Position at time t (s). */
export function whaleSharkAt(t: number): Vec3 {
  const th = OMEGA * t;
  const ph = PRECESSION * t;
  const ex = RX * Math.cos(th);
  const ez = RZ * Math.sin(th);
  const c = Math.cos(ph);
  const s = Math.sin(ph);
  return [
    CENTRE[0] + ex * c - ez * s,
    CENTRE[1] + DEPTH_WANDER * Math.sin(DEPTH_RATE * t),
    CENTRE[2] + ex * s + ez * c,
  ];
}

export interface WhaleSharkPose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. Euler order YXZ. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Swimming speed, m/s. */
  speed: number;
}

const H = 0.05;

export function whaleSharkPoseAt(t: number): WhaleSharkPose {
  const position = whaleSharkAt(t);
  const a = whaleSharkAt(t - H);
  const b = whaleSharkAt(t + H);
  const vx = (b[0] - a[0]) / (2 * H);
  const vy = (b[1] - a[1]) / (2 * H);
  const vz = (b[2] - a[2]) / (2 * H);
  const ax = (b[0] - 2 * position[0] + a[0]) / (H * H);
  const az = (b[2] - 2 * position[2] + a[2]) / (H * H);
  const horiz = Math.hypot(vx, vz);
  // Signed turn rate about +Y (positive = yaw growing, a left turn)
  const turn = (vz * ax - vx * az) / Math.max(horiz * horiz, 1e-6);
  return {
    position,
    yaw: Math.atan2(-vx, -vz),
    pitch: Math.atan2(vy, horiz),
    roll: Math.max(-MAX_BANK, Math.min(MAX_BANK, turn * horiz * 1.5)),
    speed: Math.hypot(vx, vy, vz),
  };
}
