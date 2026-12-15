import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { mulberry32 } from '@lib/random';

/**
 * gannetFrenzy — a flock of gannets plunge-diving on a shoal of fish.
 *
 * Every few minutes at the surface a frenzy is planned on a patch of sea in
 * view, clear of the ship. The birds come in over a quarter of a minute,
 * wheel over the shoal on wide banked circles, and one after another fold
 * and plunge, near vertical, hitting the water at ~85 km/h; a few seconds
 * under, a moment on the surface, then they climb back into the wheel.
 * After about a minute the shoal is gone and they leave, climbing away.
 *
 * Each bird's life is a fixed schedule drawn from the plan's seed, and its
 * position a pure function of time; heading, pitch and bank come from its
 * own velocity and turn rate. Heights are relative to the local sea
 * surface. GannetFrenzy draws the flock and throws the splashes.
 */

export type Vec3 = [number, number, number];

const G = 9.81;
export const SPEED = 11;
/** Seconds of flying in, from ~150 m out. */
export const INBOUND = 14;
/** The frenzy ends (no new plunges) this long after it begins. */
export const FRENZY_END = 70;
/** Seconds of flying away at the end. */
export const DEPART = 25;
export const DEPART_SPEED = 12;

/** Entry speed of a plunge, m/s (gannets hit the water at 20–24). */
export const ENTRY_SPEED = 23;
export const UNDER_DEPTH = 2.5;
export const FLOAT_Y = 0.12;
export const CLIMB = 6;

export const NEAR = 70;
export const FAR = 140;
export const OFF_CENTRE_MIN = 0.12;
export const OFF_CENTRE_MAX = 0.38;

export const FIRST_DELAY = 35;
export const GAP_MIN = 150;
export const GAP_MAX = 240;

export type Phase = 'hidden' | 'inbound' | 'circle' | 'plunge' | 'under' | 'float' | 'climb' | 'depart';

interface Dive {
  /** Plunge from the circle at `start`, into the water at `entry`. */
  start: number;
  entry: number;
  surface: number;
  rise: number;
  back: number;
  /** Where it goes in (x, z), and the heading it held. */
  at: [number, number];
  heading: number;
  /** Height it fell from. */
  height: number;
  /** Horizontal velocity at the start of the plunge. */
  vx: number;
  vz: number;
}

export interface Bird {
  centre: [number, number];
  radius: number;
  height: number;
  phase: number;
  /** Starts circling. */
  arrive: number;
  dives: Dive[];
  /** Leaves the circle. */
  leave: number;
}

export interface Frenzy {
  x: number;
  z: number;
  /** Unit direction from the ship out to the shoal: birds join and leave
   *  the wheel on its far side, so they never cross the ship. */
  away: [number, number];
  /** +1 or −1: the way the whole flock wheels. */
  turn: number;
  birds: Bird[];
  duration: number;
}

/** Point on a bird's circle at time t. */
function circlePoint(b: Bird, turn: number, t: number): Vec3 {
  const a = b.phase + (turn * SPEED * t) / b.radius;
  return [b.centre[0] + Math.cos(a) * b.radius, b.height, b.centre[1] + Math.sin(a) * b.radius];
}

/** Velocity along a bird's circle at time t. */
function circleVelocity(b: Bird, turn: number, t: number): [number, number] {
  const a = b.phase + (turn * SPEED * t) / b.radius;
  return [-Math.sin(a) * SPEED * turn, Math.cos(a) * SPEED * turn];
}

export function planFrenzy(
  camera: Vec3,
  forward: Vec3,
  count: number,
  rand: () => number,
): Frenzy {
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
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;
  let distance = NEAR + rand() * (FAR - NEAR);
  let x = camera[0] + bx * distance;
  let z = camera[2] + bz * distance;
  // The wheel (and every bird in it) well clear of the ship
  while (!clearOfHull(x, z) && distance < FAR * 3) {
    distance += 15;
    x = camera[0] + bx * distance;
    z = camera[2] + bz * distance;
  }
  const turn = rand() < 0.5 ? -1 : 1;
  const seed = Math.floor(rand() * 1e9);
  const r = Math.hypot(x, z);
  const away: [number, number] = [x / r, z / r];
  const birds: Bird[] = [];
  for (let i = 0; i < count; i++) birds.push(planBird(x, z, turn, away, mulberry32(seed + i * 7919)));
  const duration = Math.max(...birds.map((b) => b.leave)) + DEPART;
  return { x, z, away, turn, birds, duration };
}

/** Clear of the hull's outline grown by CLEARANCE: room for the widest
 *  circle, its offset and a plunge's drift. */
const CLEARANCE = 45;
function clearOfHull(x: number, z: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  return Math.pow(Math.abs(x) / (A + CLEARANCE), P) + Math.pow(Math.abs(z) / (B + CLEARANCE), P) >= 1;
}

function planBird(x: number, z: number, turn: number, away: [number, number], r: () => number): Bird {
  const b: Bird = {
    centre: [x + (r() - 0.5) * 8, z + (r() - 0.5) * 8],
    radius: 9 + r() * 9,
    height: 17 + r() * 13,
    phase: 0,
    arrive: INBOUND + r() * 10,
    dives: [],
    leave: 0,
  };
  // Join the wheel at its far point from the ship
  const far = Math.atan2(away[1], away[0]);
  const rate = (turn * SPEED) / b.radius;
  b.phase = far - rate * b.arrive;
  let t = b.arrive;
  for (;;) {
    const circle = 3 + r() * 7;
    if (t + circle > FRENZY_END) break;
    const start = t + circle;
    const from = circlePoint(b, turn, start);
    const [vx, vz] = circleVelocity(b, turn, start);
    const fall = (2 * b.height) / ENTRY_SPEED;
    const entry = start + fall;
    // Horizontal drift through the plunge, braking to 30%
    const drift = 0.65 * fall;
    const at: [number, number] = [from[0] + vx * drift, from[2] + vz * drift];
    const surface = entry + 2 + r() * 2.5;
    const rise = surface + 1 + r() * 2.5;
    const back = rise + CLIMB;
    b.dives.push({
      start, entry, surface, rise, back, at,
      heading: Math.atan2(-vx, -vz),
      height: b.height, vx, vz,
    });
    t = back;
  }
  // Leave from the far side too, wheeling on until there
  const t0 = Math.max(t, FRENZY_END);
  const angle = b.phase + rate * t0;
  const target = far + (r() - 0.5) * 1.2;
  const ahead = (((turn * (target - angle)) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  b.leave = t0 + (ahead * b.radius) / SPEED;
  return b;
}

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

interface PathPoint {
  phase: Phase;
  position: Vec3;
  /** 0 = wings out, 1 = folded. */
  fold: number;
  /** Wingbeat strength, 0 = gliding. */
  flap: number;
  /** Set where velocity can't give a heading (on and under the water). */
  heading?: number | undefined;
}

export function birdPath(f: Frenzy, b: Bird, t: number): PathPoint {
  if (t < b.arrive - INBOUND || t > b.leave + DEPART) {
    return { phase: 'hidden', position: [b.centre[0], -50, b.centre[1]], fold: 0, flap: 0 };
  }
  if (t < b.arrive) {
    // In from beyond the shoal, gliding down, on a curve (quadratic
    // Bézier) that meets the wheel along its tangent at cruising speed
    const at = circlePoint(b, f.turn, b.arrive);
    const [vx, vz] = circleVelocity(b, f.turn, b.arrive);
    const half = INBOUND / 2;
    const ctrl: Vec3 = [at[0] - vx * half, at[1] + 8, at[2] - vz * half];
    const from: Vec3 = [
      ctrl[0] + f.away[0] * SPEED * half,
      at[1] + 25,
      ctrl[2] + f.away[1] * SPEED * half,
    ];
    const u = 1 - (b.arrive - t) / INBOUND;
    const w0 = (1 - u) * (1 - u);
    const w1 = 2 * u * (1 - u);
    const w2 = u * u;
    return {
      phase: 'inbound',
      position: [
        from[0] * w0 + ctrl[0] * w1 + at[0] * w2,
        from[1] * w0 + ctrl[1] * w1 + at[1] * w2,
        from[2] * w0 + ctrl[2] * w1 + at[2] * w2,
      ],
      fold: 0,
      flap: 0.7,
    };
  }
  if (t >= b.leave) {
    const at = circlePoint(b, f.turn, b.leave);
    const [vx, vz] = circleVelocity(b, f.turn, b.leave);
    const s = t - b.leave;
    const k = DEPART_SPEED / SPEED;
    return {
      phase: 'depart',
      position: [at[0] + vx * k * s, at[1] + s * 1.6, at[2] + vz * k * s],
      fold: 0,
      flap: 0.8,
    };
  }
  for (const d of b.dives) {
    if (t < d.start) break;
    if (t >= d.back) continue;
    if (t < d.entry) {
      // Free fall plus a push: speed builds to ENTRY_SPEED at the water;
      // the forward speed bleeds off, so it goes in near vertical
      const P = d.entry - d.start;
      const tau = t - d.start;
      const drift = tau - (0.7 * tau * tau) / (2 * P);
      const from = circlePoint(b, f.turn, d.start);
      const u = tau / P;
      return {
        phase: 'plunge',
        position: [from[0] + d.vx * drift, d.height * (1 - u * u), from[2] + d.vz * drift],
        fold: smooth((u - 0.25) / 0.6),
        flap: 0,
      };
    }
    if (t < d.surface) {
      const u = (t - d.entry) / (d.surface - d.entry);
      return {
        phase: 'under',
        position: [d.at[0], -UNDER_DEPTH * Math.sin(Math.PI * u), d.at[1]],
        fold: 1,
        flap: 0,
        heading: d.heading,
      };
    }
    if (t < d.rise) {
      return { phase: 'float', position: [d.at[0], FLOAT_Y, d.at[1]], fold: 1, flap: 0, heading: d.heading };
    }
    // Climbing back into the wheel: off the water and up to its place on
    // the circle, which is moving on as it goes
    const u = (t - d.rise) / CLIMB;
    const target = circlePoint(b, f.turn, t);
    const k = smooth(u);
    return {
      phase: 'climb',
      position: [
        d.at[0] + (target[0] - d.at[0]) * k,
        FLOAT_Y + (target[1] - FLOAT_Y) * Math.sin((Math.PI / 2) * Math.min(1, u * 1.15)),
        d.at[1] + (target[2] - d.at[1]) * k,
      ],
      fold: 1 - smooth(u * 4),
      flap: 1,
      heading: u < 0.15 ? d.heading : undefined,
    };
  }
  return { phase: 'circle', position: circlePoint(b, f.turn, t), fold: 0, flap: 0.35 };
}

export interface GannetPose extends PathPoint {
  heading: number;
  pitch: number;
  bank: number;
}

const DT = 0.05;
const MAX_BANK = 0.75;

export function gannetPoseAt(f: Frenzy, b: Bird, t: number): GannetPose {
  const p = birdPath(f, b, t);
  const a = birdPath(f, b, t - DT).position;
  const c = birdPath(f, b, t + DT).position;
  const vx = (c[0] - a[0]) / (2 * DT);
  const vy = (c[1] - a[1]) / (2 * DT);
  const vz = (c[2] - a[2]) / (2 * DT);
  const vh = Math.hypot(vx, vz);
  if (p.heading !== undefined || p.phase === 'hidden') {
    const heading = p.heading ?? 0;
    // On the water, level; under it, head down then up
    const pitch = p.phase === 'under' ? Math.atan2(vy, 1.5) : 0;
    return { ...p, heading, pitch, bank: 0 };
  }
  const heading = Math.atan2(-vx, -vz);
  const pitch = Math.atan2(vy, Math.max(vh, 1e-3));
  // Bank from the turn rate (headings a step either side), as a
  // coordinated turn banks
  const before = birdPath(f, b, t - 2 * DT).position;
  const after = birdPath(f, b, t + 2 * DT).position;
  const h0 = Math.atan2(-(p.position[0] - before[0]), -(p.position[2] - before[2]));
  const h1 = Math.atan2(-(after[0] - p.position[0]), -(after[2] - p.position[2]));
  let dh = h1 - h0;
  if (dh > Math.PI) dh -= Math.PI * 2;
  if (dh < -Math.PI) dh += Math.PI * 2;
  const rate = dh / (2 * DT);
  const bank = p.phase === 'plunge' ? 0 : Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((vh * rate) / G)));
  return { ...p, heading, pitch, bank };
}

/** Every plunge entry in the frenzy, in time order: [time, x, z]. */
export function entries(f: Frenzy): [number, number, number][] {
  return f.birds
    .flatMap((b) => b.dives.map((d) => [d.entry, d.at[0], d.at[1]] as [number, number, number]))
    .sort((a, b) => a[0] - b[0]);
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
