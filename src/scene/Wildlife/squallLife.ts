/**
 * squallLife — now and then a rain squall crosses the horizon.
 *
 * A dark shower cloud drifts across the view a kilometre or so out with
 * a grey curtain of rain hanging beneath it, slanted downwind. Its life,
 * compressed to about two minutes:
 *
 *   build    the cloud darkens and swells; then the rain reaches down out
 *            of its base, the curtain lowering until it meets the sea
 *   mature   rain falling steadily, the whole cell drifting across
 *   decay    the rain thins and lifts, then the cloud fades
 *
 * Planned from wherever the camera is looking, well out and off to one
 * side of the view centre, drifting across the line of sight so the
 * motion shows. Pure and deterministic in time, so testable; RainSquall
 * draws it.
 */

export type Vec3 = [number, number, number];

/** Cloud base height and the cloud mass's size, metres. Low, as squall
 *  bases are, so the base and the rain under it sit in a view from the
 *  deck rather than above the top of the frame. */
export const CLOUD_BASE = 240;
export const CLOUD_WIDTH = 620;
export const CLOUD_HEIGHT = 230;
/** Width of the rain curtain under it. */
export const RAIN_WIDTH = 380;
/** How far downwind the curtain's foot trails its top, metres. */
export const SLANT = 70;

export const BUILD = 22;
export const MATURE = 70;
export const DECAY = 26;
export const LIFE = BUILD + MATURE + DECAY;

/** Distance from the camera, metres. */
export const NEAR = 800;
export const FAR = 1200;
/** Bearing off the view direction, radians (≈ 12–30°). */
export const OFF_CENTRE_MIN = 0.2;
export const OFF_CENTRE_MAX = 0.52;
/** Drift speed across the sea, m/s: a brisk squall. */
export const DRIFT_SPEED = 7;

/** First squall this long after the page loads; then a gap between. */
export const FIRST_DELAY = 70;
export const GAP_MIN = 150;
export const GAP_MAX = 240;

export interface Squall {
  /** Where the cell is half-way through its life (x, z). */
  x: number;
  z: number;
  /** Unit drift (and wind) direction. */
  dx: number;
  dz: number;
  /** Seed for its own shape. */
  phase: number;
}

export function planSquall(camera: Vec3, forward: Vec3, rand: () => number): Squall {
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
  const bearing =
    (rand() < 0.5 ? -1 : 1) *
    (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;
  const distance = NEAR + rand() * (FAR - NEAR);
  // Drift across the line of sight, away from the view centre, so it
  // carries on out of view rather than over the ship
  const away = Math.sign(bearing);
  return {
    x: camera[0] + bx * distance,
    z: camera[2] + bz * distance,
    dx: -bz * away,
    dz: bx * away,
    phase: rand() * 100,
  };
}

export interface SquallState {
  phase: 'build' | 'mature' | 'decay' | 'gone';
  /** Cloud opacity, 0 … 1. */
  cloud: number;
  /** How far down the rain reaches, 0 (in the cloud) … 1 (on the sea). */
  reach: number;
  /** Rain density, 0 … 1. */
  rain: number;
  /** The cell's centre on the sea. */
  centre: Vec3;
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
};

/** The squall `t` seconds into its life. */
export function squallAt(s: Squall, t: number): SquallState {
  const tt = Math.min(Math.max(t, 0), LIFE);
  let phase: SquallState['phase'];
  let cloud: number;
  let reach: number;
  let rain: number;
  if (tt < BUILD) {
    phase = 'build';
    const u = tt / BUILD;
    cloud = ease(u * 1.6);
    // Rain only starts once the cloud has mostly built
    reach = ease((u - 0.35) / 0.65);
    rain = ease((u - 0.35) / 0.4);
  } else if (tt < BUILD + MATURE) {
    phase = 'mature';
    cloud = 1;
    reach = 1;
    rain = 1;
  } else {
    const u = (tt - BUILD - MATURE) / DECAY;
    phase = t >= LIFE ? 'gone' : 'decay';
    // Rain thins first and lifts back into the cloud; the cloud goes last
    rain = 1 - ease(u * 1.5);
    reach = 1 - ease((u - 0.2) / 0.6);
    cloud = 1 - ease((u - 0.4) / 0.6);
  }
  const along = DRIFT_SPEED * (tt - LIFE / 2);
  return {
    phase,
    cloud,
    reach,
    rain,
    centre: [s.x + s.dx * along, 0, s.z + s.dz * along],
  };
}

/** Seconds from one squall's start to the next's. */
export function nextGap(rand: () => number): number {
  return LIFE + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
