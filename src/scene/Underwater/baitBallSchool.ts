import { mulberry32 } from '@lib/random';

/**
 * baitBallSchool — a ball of sardines milling in mid-water off the ship, and a
 * sailfish working it.
 *
 * The sardines circle the ball's centre all in the same sense, each on its
 * own tilted ring, so the ball turns like a slow vortex. The sailfish
 * swims a figure-eight (a lemniscate) centred on the ball: it slashes
 * straight through the middle twice a lap, fast, and turns lazily out at
 * the loop ends. The loop's axis creeps round, so each charge comes from
 * a new direction. Where it passes, sardines shove away from it, leaving
 * a hole that closes behind it, and the whole ball flinches tighter.
 *
 * Pure and deterministic in time, so testable; BaitBall draws it.
 */

export type Vec3 = [number, number, number];

/** The ball's home, in the view from the mid-water tour stop: clear of
 *  the hull's keep-out box (|x| < 12, |z| < 38, y > −7). */
export const HOME: Vec3 = [18, -11, 48];
export const BALL_RADIUS = 4.4;
/** Sardine length (larger than life, so the ball reads from the tour). */
export const SARDINE_LENGTH = 0.55;
/** Milling speed round the ball, m/s. */
export const MILL_SPEED = 1.5;

/** The sailfish's loop: half-width of the figure-eight, metres. */
export const LOOP = 18;
/** Seconds per figure-eight; two charges through the ball per lap. */
export const LAP = 22;
/** How hard the clock is warped: fast through the middle, slow at the ends. */
export const WARP = 0.42;
/** Radians per second the loop's axis turns. */
export const LOOP_TURN = 0.045;
export const SAILFISH_LENGTH = 2.8;

/** Sardines within this distance of the sailfish shove clear of it. */
export const PANIC_RADIUS = 3.2;

export function ballCentre(t: number): Vec3 {
  // A slow wander round its home
  return [
    HOME[0] + 2.5 * Math.sin(0.05 * t),
    HOME[1] + 0.8 * Math.sin(0.083 * t + 1),
    HOME[2] + 3.5 * Math.sin(0.037 * t + 2),
  ];
}

export interface Sardine {
  /** Ring radius and height inside the ball. */
  rho: number;
  h: number;
  theta0: number;
  /** Ring tilt about X and Z, radians. */
  tx: number;
  tz: number;
  /** Speed jitter and wobble phase. */
  speed: number;
  phase: number;
}

/** Fill the ball, packed toward its skin, seeded. */
export function layoutBall(count: number, seed = 11): Sardine[] {
  const rand = mulberry32(seed);
  return Array.from({ length: count }, () => {
    const r = BALL_RADIUS * (0.3 + 0.7 * Math.cbrt(rand()));
    const u = rand() * 2 - 1;
    return {
      rho: Math.max(0.35, r * Math.sqrt(1 - u * u)),
      h: r * u * 0.85, // a little flattened, as balls are
      theta0: rand() * Math.PI * 2,
      tx: (rand() - 0.5) * 0.5,
      tz: (rand() - 0.5) * 0.5,
      speed: MILL_SPEED * (0.8 + 0.4 * rand()),
      phase: rand() * Math.PI * 2,
    };
  });
}

function tilt(p: Vec3, tx: number, tz: number): Vec3 {
  // About X, then about Z
  const cx = Math.cos(tx);
  const sx = Math.sin(tx);
  const y1 = p[1] * cx - p[2] * sx;
  const z1 = p[1] * sx + p[2] * cx;
  const cz = Math.cos(tz);
  const sz = Math.sin(tz);
  return [p[0] * cz - y1 * sz, p[0] * sz + y1 * cz, z1];
}

export interface FishPose {
  position: Vec3;
  /** Unit direction of travel. */
  heading: Vec3;
}

/** A sardine's place in the undisturbed ball (offset from the centre). */
export function millAt(f: Sardine, t: number): FishPose {
  const w = f.speed / f.rho;
  const th = f.theta0 + w * t;
  const bob = 0.2 * Math.sin(th * 2 + f.phase);
  // The ring is tilted about its own centre, which sits on the ball's axis
  const ring = tilt([f.rho * Math.cos(th), bob, f.rho * Math.sin(th)], f.tx, f.tz);
  const p: Vec3 = [ring[0], f.h + ring[1], ring[2]];
  // d/dt of the ring point (before the tilt), then tilted alike
  const v = tilt(
    [
      -f.rho * Math.sin(th) * w,
      0.4 * Math.cos(th * 2 + f.phase) * w,
      f.rho * Math.cos(th) * w,
    ],
    f.tx,
    f.tz,
  );
  const len = Math.hypot(v[0], v[1], v[2]);
  return { position: p, heading: [v[0] / len, v[1] / len, v[2] / len] };
}

/** How far a sardine at `p` is shoved clear of a sailfish at `s`. */
export function shove(p: Vec3, s: Vec3): Vec3 {
  const d: Vec3 = [p[0] - s[0], p[1] - s[1], p[2] - s[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  if (dist >= PANIC_RADIUS || dist < 1e-6) return [0, 0, 0];
  const k = PANIC_RADIUS - dist;
  // Smooth at the edge, and clear of the sailfish's body at the middle
  const amount = (k * k) / PANIC_RADIUS + 0.4 * k;
  return [(d[0] / dist) * amount, (d[1] / dist) * amount, (d[2] / dist) * amount];
}

/** The sailfish's clock, warped to race through the middle of its loop. */
export function loopParam(t: number): number {
  const u = (2 * Math.PI * t) / LAP;
  return u - WARP * Math.sin(2 * u);
}

/** The figure-eight, relative to the ball centre, before it is turned. */
function lemniscate(s: number, t: number): Vec3 {
  const sn = Math.sin(s);
  const d = 1 + sn * sn;
  // A gentle rise and fall, so some charges cut high and some low
  return [
    (LOOP * Math.cos(s)) / d,
    0.9 * Math.sin(s * 0.5 + 0.13 * t),
    (LOOP * sn * Math.cos(s)) / d,
  ];
}

/** Where the sailfish is at time t (world). */
export function sailfishAt(t: number): Vec3 {
  const c = ballCentre(t);
  const p = lemniscate(loopParam(t), t);
  const a = LOOP_TURN * t;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return [c[0] + p[0] * ca - p[2] * sa, c[1] + p[1], c[2] + p[0] * sa + p[2] * ca];
}

export interface SailfishPose {
  position: Vec3;
  velocity: Vec3;
  /** Body up: leans into the turn, toward the sideways acceleration. */
  up: Vec3;
  /** How far the sail is raised, 0 … 1: up as it closes on the ball. */
  sail: number;
}

const H = 1 / 60;
/** Fraction of a fully coordinated bank. */
const BANK = 0.6;

export function sailfishPose(t: number): SailfishPose {
  const a = sailfishAt(t - H);
  const b = sailfishAt(t);
  const c = sailfishAt(t + H);
  const v: Vec3 = [
    (c[0] - a[0]) / (2 * H),
    (c[1] - a[1]) / (2 * H),
    (c[2] - a[2]) / (2 * H),
  ];
  const acc: Vec3 = [
    (c[0] - 2 * b[0] + a[0]) / (H * H),
    (c[1] - 2 * b[1] + a[1]) / (H * H),
    (c[2] - 2 * b[2] + a[2]) / (H * H),
  ];
  // Sideways part of the acceleration (across the direction of travel)
  const sp2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1;
  const along = (acc[0] * v[0] + acc[1] * v[1] + acc[2] * v[2]) / sp2;
  const side: Vec3 = [acc[0] - v[0] * along, 0, acc[2] - v[2] * along];
  // Bank as a turning fish does, a fraction of the coordinated angle
  const k = BANK / 9.81;
  const up0: Vec3 = [side[0] * k, 1, side[2] * k];
  const ul = Math.hypot(up0[0], up0[1], up0[2]);
  const up: Vec3 = [up0[0] / ul, up0[1] / ul, up0[2] / ul];
  const centre = ballCentre(t);
  const dist = Math.hypot(b[0] - centre[0], b[1] - centre[1], b[2] - centre[2]);
  const x = Math.min(1, Math.max(0, (11 - dist) / 6));
  return { position: b, velocity: v, up, sail: x * x * (3 - 2 * x) };
}
