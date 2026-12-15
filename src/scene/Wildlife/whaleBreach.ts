import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { WHALE_LENGTH } from '@scene/Underwater/whaleModel';

/**
 * whaleBreach — a humpback hurling itself out of the sea.
 *
 * Planned from wherever the camera is looking, out past the ship and off
 * to one side, like the surfacings. Each breach:
 *
 *   run      up from ~17 m at ~8.5 m/s, steep, in a straight line
 *   leap     ballistic once its centre clears the surface: three-quarters
 *            of the body out at the top, twisting about its long axis
 *            and falling back, so it comes down flat on its side
 *   slam     back through the surface, the water braking it hard
 *
 * Half the time it breaches again a little further on, BREACH_GAP later.
 * The body centre follows the trajectory; its attitude is eased so it
 * leaves the water along its own path and lands flat. Heights are relative
 * to the local sea surface. Pure and deterministic in time; BreachingWhale
 * draws it and throws the spray.
 */

export type Vec3 = [number, number, number];

const G = 9.81;
/** Launch velocity: up, and along the line of travel. */
export const RISE_SPEED = 8.5;
export const ALONG_SPEED = 2.2;
/** Seconds of the run up from depth before the centre breaks the surface. */
export const RUN = 2;
/** Airborne time of the centre: up and back to the surface. */
export const AIRBORNE = (2 * RISE_SPEED) / G;
/** Seconds sinking after the slam, the water braking it. */
export const SINK = 3.5;
const BRAKE = 1.3;
export const BREACH_TIME = RUN + AIRBORNE + SINK;
/** A second breach starts this long after the first. */
export const BREACH_GAP = 13;

/** Launch pitch: along the run's own path. */
export const LAUNCH_PITCH = Math.atan2(RISE_SPEED, ALONG_SPEED);
/** It lands nearly flat, nose a touch high, rolled onto its side. */
export const LAND_PITCH = 0.1;
export const LAND_ROLL = 1.5;

/** Distance from the camera, and bearing off the view direction. */
export const NEAR = 120;
export const FAR = 220;
export const OFF_CENTRE_MIN = 0.2;
export const OFF_CENTRE_MAX = 0.45;

export const FIRST_DELAY = 50;
export const GAP_MIN = 120;
export const GAP_MAX = 200;

export interface BreachPlan {
  /** Where the first breach's centre leaves the surface. */
  x: number;
  z: number;
  /** Unit direction of travel. */
  dx: number;
  dz: number;
  /** Which way it twists: +1 or −1. */
  rollDir: number;
  /** How many breaches: 1 or 2. */
  count: number;
}

export function planBreach(camera: Vec3, forward: Vec3, rand: () => number): BreachPlan {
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
  const dx = -fz * side;
  const dz = fx * side;
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;
  let distance = NEAR + rand() * (FAR - NEAR);
  let x = camera[0] + bx * distance;
  let z = camera[2] + bz * distance;
  while (!clearOfHull(x, z) && distance < FAR * 3) {
    distance += 20;
    x = camera[0] + bx * distance;
    z = camera[2] + bz * distance;
  }
  return { x, z, dx, dz, rollDir: rand() < 0.5 ? -1 : 1, count: rand() < 0.5 ? 1 : 2 };
}

/** Clear of the hull, grown by 30 m, over the whole of both breaches. */
function clearOfHull(x: number, z: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  const r = 30 + WHALE_LENGTH + 2 * BREACH_TIME * ALONG_SPEED;
  return Math.pow(Math.abs(x) / (A + r), P) + Math.pow(Math.abs(z) / (B + r), P) >= 1;
}

export type Phase = 'run' | 'leap' | 'sink' | 'gone';

export interface BreachPose {
  phase: Phase;
  /** Which breach of the plan, 0 or 1. */
  index: number;
  /** Seconds into this breach. */
  local: number;
  /** Body centre; y relative to the sea surface. */
  position: Vec3;
  heading: number;
  pitch: number;
  roll: number;
}

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/** Total length of a plan, seconds. */
export function planDuration(p: BreachPlan): number {
  return (p.count - 1) * BREACH_GAP + BREACH_TIME;
}

/** Pose `t` seconds into the plan. */
export function breachPose(p: BreachPlan, t: number): BreachPose {
  const heading = Math.atan2(-p.dx, -p.dz);
  // Between breaches (and after the last), deep and out of sight
  const index = Math.min(p.count - 1, Math.max(0, Math.floor(t / BREACH_GAP)));
  const local = t - index * BREACH_GAP;
  // Each breach a little further along the line of travel
  const ox = p.x + p.dx * index * 24;
  const oz = p.z + p.dz * index * 24;

  let along: number;
  let y: number;
  let pitch: number;
  let roll = 0;
  let phase: Phase;
  if (local < RUN) {
    phase = 'run';
    const back = RUN - local;
    along = -ALONG_SPEED * back;
    y = -RISE_SPEED * back;
    pitch = LAUNCH_PITCH;
  } else if (local < RUN + AIRBORNE) {
    phase = 'leap';
    const tau = local - RUN;
    along = ALONG_SPEED * tau;
    y = RISE_SPEED * tau - 0.5 * G * tau * tau;
    // Falls back as it twists: slow at first, so it leaves along its
    // path; the roll leads the pitch, as the twist starts at the top
    const u = tau / AIRBORNE;
    pitch = LAUNCH_PITCH + (LAND_PITCH - LAUNCH_PITCH) * smooth(u * 1.1);
    roll = p.rollDir * LAND_ROLL * smooth(u * 1.4 - 0.1);
  } else {
    const s = Math.min(local - RUN - AIRBORNE, SINK);
    phase = local - RUN - AIRBORNE < SINK ? 'sink' : 'gone';
    // Entry velocity (ALONG, −RISE), decaying exponentially in the water
    const k = (1 - Math.exp(-BRAKE * s)) / BRAKE;
    along = ALONG_SPEED * AIRBORNE + ALONG_SPEED * k;
    y = -RISE_SPEED * k - 0.9 * s * s;
    pitch = LAND_PITCH - 0.25 * smooth(s / SINK);
    roll = p.rollDir * LAND_ROLL;
  }
  if (t >= planDuration(p)) phase = 'gone';
  return {
    phase,
    index,
    local,
    position: [ox + p.dx * along, y, oz + p.dz * along],
    heading,
    pitch,
    roll,
  };
}

/**
 * A point in the whale's own frame (head toward −Z) placed by `pose`:
 * roll about the long axis, then pitch, then heading, as Euler 'YXZ'.
 */
export function breachBodyPoint(pose: BreachPose, local: Vec3): Vec3 {
  const [lx, ly, lz] = local;
  const cr = Math.cos(pose.roll);
  const sr = Math.sin(pose.roll);
  const x1 = lx * cr - ly * sr;
  const y1 = lx * sr + ly * cr;
  const cp = Math.cos(pose.pitch);
  const sp = Math.sin(pose.pitch);
  const y2 = y1 * cp - lz * sp;
  const z2 = y1 * sp + lz * cp;
  const ch = Math.cos(pose.heading);
  const sh = Math.sin(pose.heading);
  return [
    pose.position[0] + x1 * ch + z2 * sh,
    pose.position[1] + y2,
    pose.position[2] - x1 * sh + z2 * ch,
  ];
}

/** Fraction of the body's length (along its spine) above the surface. */
export function fractionOut(pose: BreachPose): number {
  let out = 0;
  const N = 40;
  for (let i = 0; i < N; i++) {
    const z = ((i + 0.5) / N - 0.5) * WHALE_LENGTH;
    if (breachBodyPoint(pose, [0, 0, z])[1] > 0) out++;
  }
  return out / N;
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
