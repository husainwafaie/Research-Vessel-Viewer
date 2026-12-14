/**
 * airlinerPass — now and then an airliner crosses the sky far off, drawing a
 * contrail behind it.
 *
 * The flight is planned from wherever the camera is looking: a few
 * kilometres out, crossing the view, a little above the horizon. The trail
 * condenses a short way behind the engines; each point of it is where the
 * aircraft was `age` seconds ago, carried off by the wind and sinking a
 * little. Two engines lay two trails a few metres apart that spread, merge
 * into one and fade over a minute. The aircraft flies on out of the view
 * and the last of the trail thins away behind it.
 *
 * (The distances are scaled down from a real airliner at 10 km, so the
 * pass fits the view and the camera's far plane.)
 *
 * Pure and deterministic in time, so testable; Contrail draws it on the
 * GPU from the same numbers.
 */

export type Vec3 = [number, number, number];

/** Horizontal distance ahead of the camera, metres. */
export const NEAR = 2600;
export const FAR = 3600;
/** Elevation above the horizon, as seen from the camera, radians (≈ 4–7°). */
export const ELEV_MIN = 0.07;
export const ELEV_MAX = 0.13;
/** Bearing of its closest point off the view centre, radians. */
export const OFF_CENTRE = 0.25;

export const SPEED = 110;
/** Seconds the aircraft takes on its pass (centred on its closest point). */
export const PASS = 80;
/** The trail condenses this long behind the engines, and lasts this long. */
export const GAP = 0.6;
export const MAX_AGE = 60;
/** Width just after it forms, and how fast it spreads (m/s). */
export const WIDTH0 = 5;
export const SPREAD = 1.3;
/** Engine trails start this far either side of the track, and merge. */
export const ENGINE_OFFSET = 9;
export const MERGE_TIME = 9;
/** Upper-level wind carrying the trail off, m/s, and its sinking rate. */
export const WIND: Vec3 = [6, 0, 3];
export const SINK = 0.5;

export const FIRST_DELAY = 15;
export const GAP_MIN = 70;
export const GAP_MAX = 130;
/** One flight, start to the last of its trail fading. */
export const LIFE = PASS + MAX_AGE;

export interface Flight {
  /** Closest point of the track to the camera. */
  origin: Vec3;
  /** Unit horizontal direction of flight. */
  dir: Vec3;
}

export function planFlight(camera: Vec3, forward: Vec3, rand: () => number): Flight {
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
  const b = (rand() * 2 - 1) * OFF_CENTRE;
  const bx = fx * Math.cos(b) - fz * Math.sin(b);
  const bz = fx * Math.sin(b) + fz * Math.cos(b);
  const d = NEAR + rand() * (FAR - NEAR);
  const elev = ELEV_MIN + rand() * (ELEV_MAX - ELEV_MIN);
  const side = rand() < 0.5 ? -1 : 1;
  return {
    origin: [camera[0] + bx * d, camera[1] + d * Math.tan(elev), camera[2] + bz * d],
    // Across the line of sight
    dir: [-bz * side, 0, bx * side],
  };
}

/** The aircraft `tau` seconds into its pass. */
export function aircraftAt(f: Flight, tau: number): Vec3 {
  const s = SPEED * (tau - PASS / 2);
  return [f.origin[0] + f.dir[0] * s, f.origin[1], f.origin[2] + f.dir[2] * s];
}

/** Sideways offset of an engine's trail at `age`: the two close up. */
export function engineOffset(age: number): number {
  return ENGINE_OFFSET * Math.exp(-age / MERGE_TIME);
}

/** A point on one engine's trail (side −1 or +1) laid `age` seconds ago. */
export function trailPoint(f: Flight, tau: number, age: number, side: number): Vec3 {
  const a = aircraftAt(f, tau - age);
  const o = engineOffset(age) * side;
  // Sideways is horizontal, across the track: (−dz, 0, dx)
  return [
    a[0] - f.dir[2] * o + WIND[0] * age,
    a[1] - SINK * age,
    a[2] + f.dir[0] * o + WIND[2] * age,
  ];
}

export function trailWidth(age: number): number {
  return WIDTH0 + SPREAD * age;
}

/** Opacity of the trail at `age`, given how long the flight has run. */
export function trailAlpha(age: number, tau: number): number {
  // None before it formed, none older than the flight, and none laid
  // after the aircraft has left at the end of its pass
  if (age < GAP || age > tau || age > MAX_AGE || tau - age > PASS) return 0;
  const form = Math.min(1, (age - GAP) / 1.2);
  const fade = (1 - age / MAX_AGE) ** 1.5;
  return form * form * (3 - 2 * form) * fade;
}

/** Seconds from one flight's start to the next's. */
export function nextGap(rand: () => number): number {
  return LIFE * 0.6 + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
