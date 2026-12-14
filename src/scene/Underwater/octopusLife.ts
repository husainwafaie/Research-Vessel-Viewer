import { FLOOR_Y, terrainHeight } from './seafloorHeight';

/**
 * octopusLife — where the octopus crawls, and how it escapes.
 *
 * It lives on the floor in front of the dive tour's seafloor stop. Left
 * alone, it crawls slowly round an anchor point on a wandering, never-
 * quite-repeating loop. If the camera comes within FLEE_RADIUS it jets
 * away: a burst along the floor away from the viewer (bent a little back
 * toward home, so it never wanders off), lifting off the bottom and
 * settling again as it slows. After landing it takes up crawling from
 * there; the anchor is re-based so the crawl carries on from the landing
 * point without a jump.
 *
 * Pure: the component holds the state (anchor, jet in progress, cooldown)
 * and asks these functions where the animal is. Positions are world XZ;
 * heights sit on the terrain.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** Home: in front of the dive tour's seafloor view. */
export const HOME: Vec2 = [6, 16];
/** It never settles further than this from home. */
export const HOME_RANGE = 14;

/** Crawl: a slow loop this size round the anchor. */
export const WANDER_X = 3;
export const WANDER_Z = 2.4;
const WX = 0.05;
const WZ = 0.037;

/** The camera closer than this spooks it. */
export const FLEE_RADIUS = 7;
/** Seconds after landing before it can be spooked again. */
export const COOLDOWN = 6;

export const JET_TIME = 3;
export const JET_MIN = 6;
export const JET_MAX = 9;
/** Peak height above the floor during a jet. */
export const JET_LIFT = 2.4;

/** Height of the sea floor (world y) at a point. */
export function floorAt(x: number, z: number): number {
  return FLOOR_Y + terrainHeight(x, z);
}

/** Offset of the crawl from its anchor at time t. */
export function wanderOffset(t: number): Vec2 {
  return [WANDER_X * Math.sin(WX * t), WANDER_Z * Math.sin(WZ * t + 1)];
}

export interface CrawlPose {
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. */
  yaw: number;
  speed: number;
}

export function crawlAt(anchor: Vec2, t: number): CrawlPose {
  const [ox, oz] = wanderOffset(t);
  const x = anchor[0] + ox;
  const z = anchor[1] + oz;
  const vx = WANDER_X * WX * Math.cos(WX * t);
  const vz = WANDER_Z * WZ * Math.cos(WZ * t + 1);
  return {
    position: [x, floorAt(x, z), z],
    yaw: Math.atan2(-vx, -vz),
    speed: Math.hypot(vx, vz),
  };
}

/** The anchor that puts the crawl exactly at `at` at time t. */
export function anchorFor(at: Vec2, t: number): Vec2 {
  const [ox, oz] = wanderOffset(t);
  return [at[0] - ox, at[1] - oz];
}

export interface Jet {
  from: Vec2;
  to: Vec2;
}

/** Whether a camera at `camera` is close enough to send it off. */
export function spooked(octopus: Vec3, camera: Vec3): boolean {
  return (
    Math.hypot(camera[0] - octopus[0], camera[1] - octopus[1], camera[2] - octopus[2]) <
    FLEE_RADIUS
  );
}

/** Plan an escape from `from`, away from the camera, bent toward home. */
export function planJet(from: Vec2, camera: Vec3, rand: () => number): Jet {
  let ax = from[0] - camera[0];
  let az = from[1] - camera[2];
  let len = Math.hypot(ax, az);
  if (len < 1e-3) {
    ax = 1;
    az = 0;
    len = 1;
  }
  ax /= len;
  az /= len;
  // A little toward home, more the further out it already is
  const hx = HOME[0] - from[0];
  const hz = HOME[1] - from[1];
  const hl = Math.hypot(hx, hz);
  const pull = hl > 1e-3 ? Math.min(hl / HOME_RANGE, 1) * 0.8 : 0;
  let dx = ax + (hl > 1e-3 ? (hx / hl) * pull : 0);
  let dz = az + (hl > 1e-3 ? (hz / hl) * pull : 0);
  const dl = Math.hypot(dx, dz) || 1;
  dx /= dl;
  dz /= dl;
  const dist = JET_MIN + rand() * (JET_MAX - JET_MIN);
  let to: Vec2 = [from[0] + dx * dist, from[1] + dz * dist];
  // Never settle out of range
  const rx = to[0] - HOME[0];
  const rz = to[1] - HOME[1];
  const r = Math.hypot(rx, rz);
  if (r > HOME_RANGE)
    to = [HOME[0] + (rx / r) * HOME_RANGE, HOME[1] + (rz / r) * HOME_RANGE];
  return { from, to };
}

export interface JetPose {
  position: Vec3;
  /** Unit direction of travel (3D). */
  velocity: Vec3;
  /** 0 = arms spread to crawl, 1 = streamlined behind the mantle. */
  streamline: number;
  done: boolean;
}

/** Where the octopus is `u` (0…1) of the way through a jet. */
export function jetAt(jet: Jet, u: number): JetPose {
  const k = Math.min(Math.max(u, 0), 1);
  // Fast off the mark, slowing to a stop: s = 1 − (1 − k)²
  const s = 1 - (1 - k) * (1 - k);
  const ds = 2 * (1 - k);
  const x = jet.from[0] + (jet.to[0] - jet.from[0]) * s;
  const z = jet.from[1] + (jet.to[1] - jet.from[1]) * s;
  const lift = JET_LIFT * Math.sin(Math.PI * k);
  const y = floorAt(x, z) + lift;
  // Direction of travel (time derivative, up to a common factor)
  const vx = (jet.to[0] - jet.from[0]) * ds;
  const vz = (jet.to[1] - jet.from[1]) * ds;
  const vy = JET_LIFT * Math.PI * Math.cos(Math.PI * k);
  const vl = Math.hypot(vx, vy, vz) || 1;
  // Streamlined almost at once; arms spread again to settle
  const streamline = Math.min(k / 0.08, 1) * (1 - smooth(Math.max((k - 0.6) / 0.4, 0)));
  return {
    position: [x, y, z],
    velocity: [vx / vl, vy / vl, vz / vl],
    streamline,
    done: u >= 1,
  };
}

function smooth(u: number): number {
  const c = Math.min(Math.max(u, 0), 1);
  return c * c * (3 - 2 * c);
}
