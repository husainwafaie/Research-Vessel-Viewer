import { mulberry32 } from '@lib/random';

/**
 * turtleSwim — green sea turtles cruising round the ship and coming up to
 * breathe.
 *
 * Each turtle swims slowly round its own wide ellipse, a few metres down.
 * About once a minute it rises, holds at the surface with its head and the
 * crown of its shell out of the water for a few breaths, then glides back
 * down. The rise and dive are smoothsteps between the two depths, so depth
 * and its rate are continuous; the body pitches to the climb.
 *
 * Heights are relative to the local sea surface (the caller blends in the
 * swell near the top). Pure and deterministic in time, so testable;
 * SeaTurtles draws them.
 */

export type Vec3 = [number, number, number];

export const TURTLE_LENGTH = 1.1;
export const SWIM_SPEED = 0.75;

/** Cruising depth (relative to the surface) and the breathing height. */
export const CRUISE_Y = -8;
/** Body centre at the surface: the shell's crown and the head just out. */
export const BREATH_Y = -0.12;
/** Top of the shell above the body centre. */
export const SHELL_TOP = TURTLE_LENGTH * 0.16;

/** One breathing cycle, seconds: cruise, rise, breathe, dive, cruise. */
export const CRUISE_A = 20;
export const RISE = 10;
export const BREATHE = 6;
export const DIVE = 10;
export const CRUISE_B = 12;
export const CYCLE = CRUISE_A + RISE + BREATHE + DIVE + CRUISE_B;

/** Ellipse semi-axes: outside the hull, inside underwater visibility. */
export const RX_MIN = 20;
export const RX_MAX = 28;
export const RZ_MIN = 40;
export const RZ_MAX = 50;

export type Phase = 'cruise' | 'rise' | 'breathe' | 'dive';

export interface Turtle {
  rx: number;
  rz: number;
  dir: number;
  phase: number;
  /** Offset into the breathing cycle. */
  offset: number;
  scale: number;
}

export function createTurtles(count: number, seed = 41): Turtle[] {
  const rand = mulberry32(seed);
  const out: Turtle[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      rx: RX_MIN + rand() * (RX_MAX - RX_MIN),
      rz: RZ_MIN + rand() * (RZ_MAX - RZ_MIN),
      dir: rand() < 0.5 ? -1 : 1,
      phase: rand() * Math.PI * 2,
      offset: ((i + rand() * 0.4) / count) * CYCLE,
      scale: 0.85 + rand() * 0.3,
    });
  }
  return out;
}

const smooth = (u: number) => u * u * (3 - 2 * u);
const dsmooth = (u: number) => 6 * u * (1 - u);

/** Height relative to the surface, its rate, and the phase, `t` seconds in. */
export function depthAt(tt: Turtle, t: number): { y: number; vy: number; phase: Phase } {
  const c = (((t + tt.offset) % CYCLE) + CYCLE) % CYCLE;
  if (c < CRUISE_A) return { y: CRUISE_Y, vy: 0, phase: 'cruise' };
  if (c < CRUISE_A + RISE) {
    const u = (c - CRUISE_A) / RISE;
    return {
      y: CRUISE_Y + (BREATH_Y - CRUISE_Y) * smooth(u),
      vy: ((BREATH_Y - CRUISE_Y) * dsmooth(u)) / RISE,
      phase: 'rise',
    };
  }
  if (c < CRUISE_A + RISE + BREATHE) return { y: BREATH_Y, vy: 0, phase: 'breathe' };
  const d = c - CRUISE_A - RISE - BREATHE;
  if (d < DIVE) {
    const u = d / DIVE;
    return {
      y: BREATH_Y + (CRUISE_Y - BREATH_Y) * smooth(u),
      vy: ((CRUISE_Y - BREATH_Y) * dsmooth(u)) / DIVE,
      phase: 'dive',
    };
  }
  return { y: CRUISE_Y, vy: 0, phase: 'cruise' };
}

export interface TurtlePose {
  /** y relative to the sea surface. */
  position: Vec3;
  yaw: number;
  pitch: number;
  phase: Phase;
  /** Flipper stroke strength: rowing hardest climbing, idling at the top. */
  stroke: number;
}

/** Mean circumference (Ramanujan), for a constant-speed angle rate. */
function perimeter(tt: Turtle): number {
  const { rx: a, rz: b } = tt;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

export function turtlePoseAt(tt: Turtle, t: number): TurtlePose {
  const th = tt.phase + (tt.dir * SWIM_SPEED * t * Math.PI * 2) / perimeter(tt);
  const x = tt.rx * Math.cos(th);
  const z = tt.rz * Math.sin(th);
  const vx = -tt.rx * Math.sin(th) * tt.dir;
  const vz = tt.rz * Math.cos(th) * tt.dir;
  const d = depthAt(tt, t);
  const horiz = Math.hypot(vx, vz) || 1;
  const climb = Math.atan2(d.vy, SWIM_SPEED);
  // At the surface the head tilts up a little to clear the water
  const pitch = d.phase === 'breathe' ? 0.18 : climb;
  const stroke = d.phase === 'breathe' ? 0.25 : d.phase === 'rise' ? 1 : d.phase === 'dive' ? 0.4 : 0.7;
  return {
    position: [x, d.y, z],
    yaw: Math.atan2(-vx / horiz, -vz / horiz),
    pitch,
    phase: d.phase,
    stroke,
  };
}
