import { hullValue } from '@scene/Vessel/hullWaterplane';

/**
 * pelicanDive — a brown pelican fishing within sight of the ship.
 *
 * Now and then at the surface a dive is planned from wherever the camera is
 * looking: a patch of sea in frame, clear of the hull, crossed side-on.
 * The bird then runs:
 *
 *   approach  cruising in a few metres up, a few wingbeats then a glide
 *   plunge    it tips over and drops, wings sweeping back to fold, half-
 *             rolling as it goes, as brown pelicans do — a free fall that
 *             hits the water at ~60 km/h
 *   under     a moment below, the pouch scooping fish
 *   float     bobbing on the swell, bill tipped up to drain and swallow
 *   takeoff   wings out, pattering along the surface into the air
 *   climb     back up to cruising height, flying on out of the view
 *
 * Heights are relative to the local sea surface (the caller adds the
 * swell). Pure and deterministic in time, so testable; Pelican draws it
 * and throws the splashes.
 */

export type Vec3 = [number, number, number];

export const CRUISE_SPEED = 9;
/** Height the plunge starts from (brown pelicans dive from 10–20 m). */
export const DIVE_HEIGHT = 14;
export const GRAVITY = 9.8;

export const APPROACH = 7;
export const PLUNGE = Math.sqrt((2 * DIVE_HEIGHT) / GRAVITY);
export const UNDER = 1.2;
export const FLOAT = 5;
export const TAKEOFF = 3;
export const CLIMB = 6;
export const DURATION = APPROACH + PLUNGE + UNDER + FLOAT + TAKEOFF + CLIMB;

/** How deep it goes under, and how high it sits on the water. */
export const UNDER_DEPTH = 1.2;
export const FLOAT_Y = 0.15;
/** Height at the end of the takeoff run. */
export const LIFTOFF_Y = 3;
/** Fraction of cruise speed it brakes to by the end of the plunge. */
const PLUNGE_BRAKE = 0.5;
/** The half-roll through the plunge, radians. */
export const PLUNGE_ROLL = Math.PI * 0.5;

/** The dive point sits this far (radians) below the view's centre. */
export const BELOW_MIN = 0.05;
export const BELOW_MAX = 0.22;
export const NEAR = 30;
export const FAR = 110;
export const LEVEL_FAR = 70;
/** The whole flight keeps the bird outside this multiple of the waterplane. */
export const HULL_CLEARANCE = 4;

export const FIRST_DELAY = 15;
export const GAP_MIN = 35;
export const GAP_MAX = 60;

export interface PelicanDive {
  /** Where it hits the water. */
  x: number;
  z: number;
  /** Unit direction of flight. */
  dx: number;
  dz: number;
}

export type Phase = 'approach' | 'plunge' | 'under' | 'float' | 'takeoff' | 'climb' | 'done';

export interface PelicanPose {
  phase: Phase;
  position: Vec3;
  heading: number;
  pitch: number;
  bank: number;
  /** 0 = gliding, 1 = flapping hard. */
  flap: number;
  /** 0 = wings out, 1 = folded back along the body. */
  fold: number;
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/** Distance along the flight line (0 at the dive point), height above the
 *  sea, and their rates, `t` seconds in. */
export function flightAt(t: number): { phase: Phase; s: number; y: number; vs: number; vy: number } {
  const V = CRUISE_SPEED;
  // Braking from V to V·(1 − brake) over the plunge; it hits at s = 0
  const k = (V * PLUNGE_BRAKE) / PLUNGE;
  const plungeRun = V * PLUNGE - 0.5 * k * PLUNGE * PLUNGE;
  let c = t;
  if (c < APPROACH) {
    return { phase: 'approach', s: V * (c - APPROACH) - plungeRun, y: DIVE_HEIGHT, vs: V, vy: 0 };
  }
  c -= APPROACH;
  if (c < PLUNGE) {
    return {
      phase: 'plunge',
      s: V * c - 0.5 * k * c * c - plungeRun,
      y: DIVE_HEIGHT - 0.5 * GRAVITY * c * c,
      vs: V - k * c,
      vy: -GRAVITY * c,
    };
  }
  c -= PLUNGE;
  const drift = 0.8; // carried on a little under water
  if (c < UNDER) {
    const u = c / UNDER;
    return {
      phase: 'under',
      s: drift * smooth(u),
      y: -UNDER_DEPTH * Math.sin(Math.PI * u),
      vs: 0,
      vy: 0,
    };
  }
  c -= UNDER;
  if (c < FLOAT) {
    const u = Math.min(c / 0.6, 1); // pops back up to sit on the water
    return { phase: 'float', s: drift, y: FLOAT_Y * smooth(u), vs: 0, vy: 0 };
  }
  c -= FLOAT;
  const a = V / TAKEOFF;
  if (c < TAKEOFF) {
    const u = c / TAKEOFF;
    return {
      phase: 'takeoff',
      s: drift + 0.5 * a * c * c,
      y: FLOAT_Y + (LIFTOFF_Y - FLOAT_Y) * u * u * u,
      vs: a * c,
      vy: ((LIFTOFF_Y - FLOAT_Y) * 3 * u * u) / TAKEOFF,
    };
  }
  c -= TAKEOFF;
  const run = drift + 0.5 * a * TAKEOFF * TAKEOFF;
  if (c < CLIMB) {
    const u = c / CLIMB;
    // Leaves the takeoff at its climb rate, levels off at cruise height
    const m0 = ((LIFTOFF_Y - FLOAT_Y) * 3) / TAKEOFF;
    const h = DIVE_HEIGHT - LIFTOFF_Y;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const y = LIFTOFF_Y + h01 * h + h10 * m0 * CLIMB;
    const vy = ((-6 * u ** 2 + 6 * u) * h + (3 * u ** 2 - 4 * u + 1) * m0 * CLIMB) / CLIMB;
    return { phase: 'climb', s: run + V * c, y, vs: V, vy };
  }
  return { phase: 'done', s: run + V * CLIMB, y: DIVE_HEIGHT, vs: V, vy: 0 };
}

export function pelicanPoseAt(d: PelicanDive, t: number): PelicanPose {
  const f = flightAt(t);
  const heading = Math.atan2(-d.dx, -d.dz);
  const position: Vec3 = [d.x + d.dx * f.s, f.y, d.z + d.dz * f.s];
  let pitch = Math.atan2(f.vy, Math.max(f.vs, 0.01));
  let bank = 0;
  let flap = 0;
  let fold = 0;

  switch (f.phase) {
    case 'approach': {
      // A few wingbeats, then a glide, then a few more
      const c = t % 3.5;
      flap = c < 1.2 ? 0.8 : 0;
      break;
    }
    case 'plunge': {
      const u = (t - APPROACH) / PLUNGE;
      fold = smooth(Math.min(u / 0.6, 1));
      bank = PLUNGE_ROLL * smooth(u);
      break;
    }
    case 'under':
      fold = 1;
      pitch = -1.2 * (1 - (t - APPROACH - PLUNGE) / UNDER);
      break;
    case 'float': {
      fold = 1;
      // Bill tipped up to drain the pouch and swallow, then settles
      const c = t - APPROACH - PLUNGE - UNDER;
      pitch = 0.7 * Math.sin(Math.PI * Math.min(c / 2.5, 1));
      break;
    }
    case 'takeoff':
      flap = 1;
      fold = 0;
      break;
    case 'climb':
      flap = 0.9;
      break;
    case 'done':
      break;
  }
  return { phase: f.phase, position, heading, pitch, bank, flap, fold };
}

/** Whether the whole flight keeps clear of the ship. */
export function flightClear(d: PelicanDive): boolean {
  for (let t = 0; t <= DURATION; t += 0.25) {
    const [x, , z] = pelicanPoseAt(d, t).position;
    if (hullValue(x, z) < HULL_CLEARANCE) return false;
  }
  return true;
}

/**
 * Plan a dive for a camera at `camera` looking along `forward`, or null if
 * no clear line was found this time (try again later). `rand` supplies
 * uniform [0, 1) numbers.
 */
export function planDive(camera: Vec3, forward: Vec3, rand: () => number): PelicanDive | null {
  let fx = forward[0];
  let fz = forward[2];
  const len = Math.hypot(fx, fz);
  const pitchDown = Math.atan2(-forward[1], len);
  if (len < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= len;
    fz /= len;
  }
  const height = Math.max(camera[1], 1);
  for (let attempt = 0; attempt < 8; attempt++) {
    const down = pitchDown + BELOW_MIN + rand() * (BELOW_MAX - BELOW_MIN);
    const dist =
      down > 0.02
        ? Math.min(FAR, Math.max(NEAR, height / Math.tan(down)))
        : NEAR + rand() * (LEVEL_FAR - NEAR);
    const off = (rand() - 0.5) * 0.6; // left or right of centre
    const x = camera[0] + (fx * Math.cos(off) - fz * Math.sin(off)) * dist;
    const z = camera[2] + (fz * Math.cos(off) + fx * Math.sin(off)) * dist;
    // Across the view, a little toward or away
    const side = rand() < 0.5 ? -1 : 1;
    const a = Math.atan2(-fz * side, fx * side) + (rand() - 0.5) * 0.5;
    for (const flip of [1, -1]) {
      const d = { x, z, dx: Math.sin(a) * flip, dz: Math.cos(a) * flip };
      if (flightClear(d)) return d;
    }
  }
  return null;
}

/** Seconds until the next dive after one ends. */
export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
