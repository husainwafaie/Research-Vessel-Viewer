import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

/**
 * flyingFishFlight — a school of flying fish bursting out of the swell.
 *
 * Now and then at the surface a burst is planned from wherever the camera
 * is looking: a patch of sea ahead, clear of the hull, with the school
 * flying across the view so the glides show side-on. Each fish then runs:
 *
 *   rise   up from below at speed, angled toward the surface
 *   glide  out of the water, pectoral fins spread like wings, a long low
 *          arc a metre or so above the swell
 *   taxi   the tail drops back into the water and sculls hard, skimming
 *          the surface, to launch another glide (zero to two of these)
 *   dive   back under, fins folded
 *
 * The rise and dive are cubic Hermites that meet the glide's climb rate at
 * the surface and never break it themselves. Horizontal speed bleeds off
 * over the flight. Heights are relative to the local sea surface; the
 * caller adds the swell. Pure and deterministic, so testable;
 * FlyingFish draws the school and throws the splashes.
 */

export type Vec3 = [number, number, number];

export const FISH_LENGTH = 0.7;

/** Seconds of underwater run-up before breaking the surface, and of the
 *  dive back down after the last glide. */
export const RISE = 0.8;
export const DIVE = 0.7;
/** Seconds skimming between glides. */
export const TAXI = 0.35;
/** How deep the run-up starts and the dive ends, below the surface. */
export const RUN_DEPTH = 1.4;

export const GLIDE_MIN = 1.4;
export const GLIDE_MAX = 3.4;
export const HEIGHT_MIN = 0.6;
export const HEIGHT_MAX = 1.5;
/** Launch speed, m/s (flying fish leave the water at 10–20). */
export const SPEED_MIN = 13;
export const SPEED_MAX = 17;
/** Fraction of launch speed lost by the end of the flight. */
export const SPEED_LOSS = 0.35;

/** Burst centre: ahead of the camera, this far away horizontally. */
export const NEAR = 18;
export const FAR = 65;
/** Range used when the camera looks level or up, and never sees the sea
 *  ahead come to meet it. */
export const LEVEL_FAR = 45;
/** The burst sits this far (radians) below the centre of the view: the
 *  lower middle of the frame, where the sea is. */
export const BELOW_MIN = 0.06;
export const BELOW_MAX = 0.26;
/** How far fish start from the burst centre, and stagger their launches. */
export const SCATTER = 4;
export const MAX_DELAY = 1.4;
/** Headings fan out this much (radians) about the burst's direction. */
export const FAN = 0.35;
/** Fish stay outside this multiple of the hull waterplane (superellipse). */
export const HULL_CLEARANCE = 2.2;

export const FIRST_DELAY = 6;
export const GAP_MIN = 12;
export const GAP_MAX = 26;

export interface FlyingFish {
  /** Where it breaks the surface. */
  x: number;
  z: number;
  /** Unit direction of travel. */
  dx: number;
  dz: number;
  /** Seconds after the burst starts that this fish's rise begins. */
  delay: number;
  speed: number;
  /** Each glide's duration and apex height (one to three glides). */
  glides: { duration: number; height: number }[];
}

export type Phase = 'rise' | 'glide' | 'taxi' | 'dive' | 'done';

export interface FlightState {
  phase: Phase;
  /** Which glide (or the taxi after it), from 0. */
  glide: number;
  /** Height relative to the sea surface. */
  y: number;
  /** Vertical and horizontal speed. */
  vy: number;
  speed: number;
  /** Distance travelled since breaking the surface (negative in the rise). */
  distance: number;
}

/** Superellipse value of a point against the hull waterplane: 1 on the
 *  waterline, larger outside. */
export function hullValue(x: number, z: number): number {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  return Math.pow(Math.abs(x / A), P) + Math.pow(Math.abs(z / B), P);
}

/** Push a point radially out from the ship until it clears the hull. */
function clearOfHull(x: number, z: number): [number, number] {
  const v = hullValue(x, z);
  if (v >= HULL_CLEARANCE) return [x, z];
  const r = Math.hypot(x, z);
  if (r < 1e-6) return [HULL_WATERPLANE.halfBeam * 2, 0];
  // The superellipse value scales as r^P along a ray from the centre
  const k = Math.pow(HULL_CLEARANCE / Math.max(v, 1e-6), 1 / HULL_WATERPLANE.exponent) * 1.001;
  return [x * k, z * k];
}

/** Seconds from the start of the rise to the end of the dive. */
export function flightDuration(f: FlyingFish): number {
  const air = f.glides.reduce((s, g) => s + g.duration, 0);
  return RISE + air + TAXI * (f.glides.length - 1) + DIVE;
}

/** Glide `g`'s height `s` seconds in: a flat-topped arc, zero at both ends. */
function glideY(g: { duration: number; height: number }, s: number): [number, number] {
  const u = 2 * (s / g.duration) - 1; // −1 … 1
  const y = g.height * (1 - u ** 4);
  const vy = (-g.height * 4 * u ** 3 * 2) / g.duration;
  return [y, vy];
}

/** Exit (or entry) climb rate of a glide: its slope at the surface. */
function glideSlope(g: { duration: number; height: number }): number {
  return (8 * g.height) / g.duration;
}

/** Horizontal distance after `tau` seconds of flight at linearly falling speed. */
function travelled(f: FlyingFish, tau: number, total: number): number {
  return f.speed * (tau - (SPEED_LOSS * tau * tau) / (2 * total));
}

/** Where fish `f` is, `t` seconds after its burst started. */
export function flightAt(f: FlyingFish, t: number): FlightState {
  const total = flightDuration(f);
  const tau = t - f.delay; // into its own flight
  const surfaceAt = RISE; // tau at which it breaks the surface
  const speed = f.speed * (1 - (SPEED_LOSS * Math.min(Math.max(tau, 0), total)) / total);
  const distance = travelled(f, tau, total) - travelled(f, surfaceAt, total);

  if (tau < 0) return { phase: 'rise', glide: 0, y: -RUN_DEPTH, vy: 0, speed, distance };
  if (tau >= total) return { phase: 'done', glide: 0, y: -RUN_DEPTH, vy: 0, speed, distance };

  if (tau < RISE) {
    // y(0) = −d, y'(0) = 0, y(1) = 0, y'(1) = exit slope: both terms ≤ 0
    const s = tau / RISE;
    const m1 = glideSlope(f.glides[0]) * RISE;
    const h00 = 2 * s ** 3 - 3 * s ** 2 + 1;
    const h11 = s ** 3 - s ** 2;
    const y = h00 * -RUN_DEPTH + h11 * m1;
    const vy = ((6 * s ** 2 - 6 * s) * -RUN_DEPTH + (3 * s ** 2 - 2 * s) * m1) / RISE;
    return { phase: 'rise', glide: 0, y, vy, speed, distance };
  }

  let c = tau - RISE;
  for (let i = 0; i < f.glides.length; i++) {
    const g = f.glides[i];
    if (c < g.duration) {
      const [y, vy] = glideY(g, c);
      return { phase: 'glide', glide: i, y, vy, speed, distance };
    }
    c -= g.duration;
    if (i < f.glides.length - 1) {
      if (c < TAXI) return { phase: 'taxi', glide: i, y: 0, vy: 0, speed, distance };
      c -= TAXI;
    }
  }

  // The dive: y(0) = 0, y'(0) = −entry slope, y(1) = −d, y'(1) = 0
  const last = f.glides[f.glides.length - 1];
  const s = Math.min(c / DIVE, 1);
  const m0 = -glideSlope(last) * DIVE;
  const h10 = s ** 3 - 2 * s ** 2 + s;
  const h01 = -2 * s ** 3 + 3 * s ** 2;
  const y = h10 * m0 + h01 * -RUN_DEPTH;
  const vy = ((3 * s ** 2 - 4 * s + 1) * m0 + (-6 * s ** 2 + 6 * s) * -RUN_DEPTH) / DIVE;
  return { phase: 'dive', glide: f.glides.length - 1, y, vy, speed, distance };
}

/** Horizontal position of fish `f` for a state from flightAt. */
export function flightXZ(f: FlyingFish, state: FlightState): [number, number] {
  return [f.x + f.dx * state.distance, f.z + f.dz * state.distance];
}

/**
 * Plan a burst of `count` fish for a camera at `camera` looking along
 * `forward`. `rand` supplies uniform [0, 1) numbers.
 */
export function planBurst(
  camera: Vec3,
  forward: Vec3,
  count: number,
  rand: () => number,
): FlyingFish[] {
  let fx = forward[0];
  let fz = forward[2];
  const len = Math.hypot(fx, fz);
  // How far the view looks down, radians
  const pitchDown = Math.atan2(-forward[1], len);
  if (len < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= len;
    fz /= len;
  }
  // Where a ray a little below the view's centre meets the sea
  const down = pitchDown + BELOW_MIN + rand() * (BELOW_MAX - BELOW_MIN);
  const height = Math.max(camera[1], 1);
  const dist =
    down > 0.02
      ? Math.min(FAR, Math.max(NEAR, height / Math.tan(down)))
      : NEAR + rand() * (LEVEL_FAR - NEAR);
  // A little off the line of sight, so the burst isn't hidden behind itself
  const off = (rand() - 0.5) * 0.5;
  const cx = camera[0] + (fx * Math.cos(off) - fz * Math.sin(off)) * dist;
  const cz = camera[2] + (fz * Math.cos(off) + fx * Math.sin(off)) * dist;

  // Across the view, so the glides show side-on
  const side = rand() < 0.5 ? -1 : 1;
  const heading = Math.atan2(-fz * side, fx * side); // direction (−fz, fx)·side

  const fish: FlyingFish[] = [];
  for (let i = 0; i < count; i++) {
    const a = heading + (rand() * 2 - 1) * FAN;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const r = Math.sqrt(rand()) * SCATTER;
    const b = rand() * Math.PI * 2;
    const [x, z] = clearOfHull(cx + Math.cos(b) * r, cz + Math.sin(b) * r);
    const glides: FlyingFish['glides'] = [];
    const n = 1 + Math.floor(rand() * 2.6); // mostly one or two, a few three
    for (let k = 0; k < n; k++) {
      // Each relaunch is a little lower and shorter than the last
      const fade = 1 - 0.18 * k;
      glides.push({
        duration: (GLIDE_MIN + rand() * (GLIDE_MAX - GLIDE_MIN)) * fade,
        height: (HEIGHT_MIN + rand() * (HEIGHT_MAX - HEIGHT_MIN)) * fade,
      });
    }
    const f: FlyingFish = {
      x,
      z,
      dx,
      dz,
      delay: rand() * MAX_DELAY,
      speed: SPEED_MIN + rand() * (SPEED_MAX - SPEED_MIN),
      glides,
    };
    // Never fly into the ship: turn back the other way, or sit this one out
    if (!pathClear(f)) {
      f.dx = -dx;
      f.dz = -dz;
    }
    if (pathClear(f)) fish.push(f);
  }
  return fish;
}

/** Whether the whole flight, run-up to dive, stays clear of the hull. */
export function pathClear(f: FlyingFish): boolean {
  const total = flightDuration(f);
  for (let t = 0; t <= total; t += 0.1) {
    const [x, z] = flightXZ(f, flightAt(f, f.delay + t));
    if (hullValue(x, z) < HULL_CLEARANCE * 0.5) return false;
  }
  return true;
}

/** Seconds until the whole burst has gone back under. */
export function burstDuration(fish: FlyingFish[]): number {
  return fish.reduce((m, f) => Math.max(m, f.delay + flightDuration(f)), 0);
}

/** Seconds until the next burst after one ends. */
export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
