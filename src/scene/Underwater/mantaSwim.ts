import { mulberry32 } from '@lib/random';

/**
 * mantaSwim — where the manta rays glide, and when they loop.
 *
 * Each manta circles the ship on a wide ellipse of its own, in mid-water
 * under the keel, rising and falling gently along it, and banks into the
 * turn as a gliding wing does: roll from the turn rate and speed, as for a
 * coordinated turn (tan φ = v·ω / g, softened).
 *
 * Every so often one somersaults: the backward loop feeding mantas turn
 * over and over in a plankton patch. Progress round the ellipse pauses
 * while it pitches up through a full vertical circle and comes out where
 * it went in, so the loop joins the glide without a jump.
 *
 * Pure and deterministic in time, so testable; MantaRays draws them.
 */

export type Vec3 = [number, number, number];

/** Wingspan, world units (giant mantas reach 5–7 m). */
export const MANTA_SPAN = 5.2;
/** Glide speed along the path, m/s. */
export const GLIDE_SPEED = 1.6;

/** Ellipse semi-axes range, and the depth band (world y). */
export const RX_MIN = 26;
export const RX_MAX = 40;
export const RZ_MIN = 44;
export const RZ_MAX = 58;
export const DEPTH_TOP = -13;
export const DEPTH_BOTTOM = -30;
/** Vertical wander along the path. */
export const BOB = 2.2;

/** Radius and duration of a somersault. */
export const LOOP_RADIUS = 2.6;
export const LOOP_TIME = 7;
/** Seconds between the starts of successive somersaults. */
export const LOOP_EVERY = 45;

/** Strongest bank, radians. */
export const MAX_BANK = 0.6;
/** Softens the coordinated-turn bank: a manta leans less than a glider. */
export const BANK_GAIN = 6;
const G = 9.8;

export interface Manta {
  rx: number;
  rz: number;
  /** Angle of the ellipse's major axis about +Y. */
  tilt: number;
  /** Mean swimming height (world y). */
  y: number;
  /** +1 anticlockwise seen from above, −1 clockwise. */
  dir: number;
  /** Phase along the path, radians at t = 0. */
  phase: number;
  /** Offset into the somersault schedule, seconds. */
  loopOffset: number;
  /** Size relative to MANTA_SPAN. */
  scale: number;
}

export function createMantas(count: number, seed = 23): Manta[] {
  const rand = mulberry32(seed);
  const mantas: Manta[] = [];
  for (let i = 0; i < count; i++) {
    mantas.push({
      rx: RX_MIN + rand() * (RX_MAX - RX_MIN),
      rz: RZ_MIN + rand() * (RZ_MAX - RZ_MIN),
      tilt: (rand() - 0.5) * 0.7,
      y: DEPTH_TOP - BOB - rand() * (DEPTH_TOP - DEPTH_BOTTOM - 2 * BOB),
      dir: rand() < 0.5 ? -1 : 1,
      phase: rand() * Math.PI * 2,
      // Spread through the cycle, so they don't all flip at once
      loopOffset: ((i + rand() * 0.5) / count) * LOOP_EVERY,
      scale: 0.8 + rand() * 0.35,
    });
  }
  return mantas;
}

/** Mean circumference of the ellipse (Ramanujan). */
function perimeter(m: Manta): number {
  const { rx: a, rz: b } = m;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/** Point on the path at angle θ, with its first and second derivatives. */
function pathAt(m: Manta, th: number) {
  const c = Math.cos(m.tilt);
  const s = Math.sin(m.tilt);
  const ex = m.rx * Math.cos(th);
  const ez = m.rz * Math.sin(th);
  const dx = -m.rx * Math.sin(th);
  const dz = m.rz * Math.cos(th);
  const ddx = -ex;
  const ddz = -ez;
  const rot = (x: number, z: number): [number, number] => [x * c - z * s, x * s + z * c];
  return {
    p: rot(ex, ez),
    d: rot(dx * m.dir, dz * m.dir),
    dd: rot(ddx, ddz),
    y: m.y + BOB * Math.sin(th * 2 + m.phase),
    dy: BOB * 2 * Math.cos(th * 2 + m.phase) * m.dir,
  };
}

/**
 * Seconds of gliding done by time `t` (time spent looping excluded), and
 * how far through a somersault the manta is (0…1), or −1 if not looping.
 */
export function glideClock(m: Manta, t: number): { glide: number; loop: number } {
  const u = t + m.loopOffset;
  const k = Math.floor(u / LOOP_EVERY);
  const into = u - k * LOOP_EVERY;
  // Each cycle: LOOP_EVERY − LOOP_TIME of gliding, then the loop
  const glideSpan = LOOP_EVERY - LOOP_TIME;
  const before = k * glideSpan - m.loopOffset; // glide seconds banked at cycle start
  if (into < glideSpan) return { glide: before + into, loop: -1 };
  return { glide: before + glideSpan, loop: (into - glideSpan) / LOOP_TIME };
}

export interface MantaPose {
  position: Vec3;
  /** Euler angles, applied in YXZ order; yaw 0 faces −Z. */
  yaw: number;
  pitch: number;
  roll: number;
  looping: boolean;
}

export function mantaPoseAt(m: Manta, t: number): MantaPose {
  const { glide, loop } = glideClock(m, t);
  // Angle along the ellipse at constant speed (on average)
  const th = m.phase + (m.dir * (glide * GLIDE_SPEED * Math.PI * 2)) / perimeter(m);
  const q = pathAt(m, th);
  const speedTh = Math.hypot(q.d[0], q.d[1]) || 1; // |dP/dθ|
  const fx = q.d[0] / speedTh;
  const fz = q.d[1] / speedTh;
  const yaw = Math.atan2(-fx, -fz);
  const pitch = Math.atan2(q.dy, speedTh);

  // Turn rate: signed curvature × speed; bank into the turn
  const cross = q.d[0] * q.dd[1] - q.d[1] * q.dd[0];
  const curvature = cross / speedTh ** 3;
  const omega = curvature * GLIDE_SPEED;
  // Positive curvature turns toward −X of travel's right; roll the other way
  // round the nose to lean the lift into it
  const bank = -Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan((GLIDE_SPEED * omega * BANK_GAIN) / G)));

  if (loop < 0) {
    return { position: [q.p[0], q.y, q.p[1]], yaw, pitch, roll: bank, looping: false };
  }

  // Somersault: up and over backwards in the vertical plane of travel. Ease
  // the angle so it enters and leaves at the glide's own (zero) turn rate
  const a = Math.PI * 2 * (loop - Math.sin(loop * Math.PI * 2) / (Math.PI * 2));
  const fwd = Math.sin(a) * LOOP_RADIUS;
  const up = (1 - Math.cos(a)) * LOOP_RADIUS;
  // Bank eases out as it pitches up, and back in after
  const level = Math.cos(Math.PI * loop) ** 2;
  return {
    position: [q.p[0] + fx * fwd, q.y + up, q.p[1] + fz * fwd],
    yaw,
    pitch: pitch + a,
    roll: bank * level,
    looping: true,
  };
}
