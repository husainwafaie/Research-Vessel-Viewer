import * as THREE from 'three';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

/**
 * mobulaLeaps — an aggregation of mobula rays leaping out of the sea.
 *
 * Mobulas ("flying" devil rays, ~2 m across) gather in their hundreds and
 * hurl themselves out of the water, over and over, for no reason anyone
 * has settled. Here a patch of sea off to one side of the view erupts for
 * a while: leap after leap, a ray at a time or several at once, each
 *
 *   rise     up out of the water steeply, wings beating
 *   air      ballistic, 1–3 m up: a forward or backward somersault, a
 *            sideways tumble, or just a climb and a pitch over
 *   slap     back down flat on its belly, smack onto the surface
 *
 * Heights are relative to the local sea surface. The patch drifts a little
 * as the school moves. Pure and deterministic: MobulaRays draws the rays
 * and throws the spray.
 */

export type Vec3 = [number, number, number];

export const MOBULA_SPAN = 2.2;
const G = 9.81;

/** Distance of the patch from the camera, and bearing off the view. */
export const NEAR = 55;
export const FAR = 110;
const OFF_MIN = 0.15;
const OFF_MAX = 0.5;
/** Radius of the patch the leaps come from. */
export const PATCH = 14;
const DRIFT = 0.6;

/** The show: leaps spread over this long, thickest in the middle. */
export const SHOW = 48;
export const LEAPS = { high: 26, low: 14 } as const;

/** Launch speeds: up (sets the height), and along. */
const UP_MIN = 4.4;
const UP_MAX = 7.4;
const ALONG_MIN = 1.5;
const ALONG_MAX = 3.5;
/** Underwater before breaking the surface, and sinking after the slap. */
export const RISE = 0.45;
export const SINK = 0.9;

export const FIRST_DELAY = 80;
const GAP_MIN = 150;
const GAP_MAX = 260;

export type Trick = 'flip' | 'backflip' | 'tumble' | 'flop';

export interface Leap {
  /** When its centre breaks the surface, seconds into the show. */
  at: number;
  /** Where (offset from the patch centre), and its heading. */
  x: number;
  z: number;
  heading: number;
  up: number;
  along: number;
  trick: Trick;
  /** Whole turns of its somersault or tumble. */
  turns: number;
}

export interface MobulaPlan {
  centre: [number, number];
  /** Drift of the whole patch (m/s). */
  drift: [number, number];
  leaps: Leap[];
}

export function airTime(leap: Leap): number {
  return (2 * leap.up) / G;
}

export function planMobulas(
  camera: Vec3,
  forward: Vec3,
  count: number,
  rand: () => number,
): MobulaPlan {
  let fx = forward[0];
  let fz = forward[2];
  const fl = Math.hypot(fx, fz);
  if (fl < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= fl;
    fz /= fl;
  }
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_MIN + rand() * (OFF_MAX - OFF_MIN));
  const bx = fx * Math.cos(bearing) - fz * Math.sin(bearing);
  const bz = fx * Math.sin(bearing) + fz * Math.cos(bearing);
  let d = NEAR + rand() * (FAR - NEAR);
  let cx = camera[0] + bx * d;
  let cz = camera[2] + bz * d;
  while (!clearOfHull(cx, cz) && d < FAR * 3) {
    d += 10;
    cx = camera[0] + bx * d;
    cz = camera[2] + bz * d;
  }
  const da = rand() * Math.PI * 2;
  const drift: [number, number] = [Math.cos(da) * DRIFT, Math.sin(da) * DRIFT];
  // The school's general heading, which most leaps roughly follow
  const school = rand() * Math.PI * 2;

  const tricks: Trick[] = [
    'flip',
    'flip',
    'backflip',
    'tumble',
    'tumble',
    'flop',
    'flop',
  ];
  const leaps: Leap[] = [];
  for (let k = 0; k < count; k++) {
    // Thickest in the middle of the show (a sum of two uniforms), with
    // the odd burst of two or three together
    const at =
      k > 0 && rand() < 0.25
        ? leaps[k - 1].at + rand() * 0.8
        : 2 + (SHOW - 6) * ((rand() + rand()) / 2);
    const r = PATCH * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const up = UP_MIN + rand() * (UP_MAX - UP_MIN);
    const trick = tricks[Math.floor(rand() * tricks.length)];
    // As many turns as the time aloft allows, one or two
    const turns = trick === 'flop' ? 0 : up > 6.4 && rand() < 0.5 ? 2 : 1;
    leaps.push({
      at: Math.min(at, SHOW - 3),
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      heading: school + (rand() - 0.5) * 1.6,
      up,
      along: ALONG_MIN + rand() * (ALONG_MAX - ALONG_MIN),
      trick,
      turns,
    });
  }
  leaps.sort((p, q) => p.at - q.at);
  return { centre: [cx, cz], drift, leaps };
}

/** Clear of the hull, grown to cover the patch, its drift and a margin. */
function clearOfHull(x: number, z: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  const r = 25 + PATCH + DRIFT * SHOW;
  return Math.pow(Math.abs(x) / (A + r), P) + Math.pow(Math.abs(z) / (B + r), P) >= 1;
}

export interface MobulaPose {
  visible: boolean;
  /** Centre, y relative to the local sea surface. */
  position: Vec3;
  quaternion: [number, number, number, number];
  /** Wing beat strength (0 … 1). */
  flap: number;
  phase: 'rise' | 'air' | 'sink' | 'gone';
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

const LAUNCH_PITCH = 1.1;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** A leap at `t` seconds into the show. */
export function mobulaAt(plan: MobulaPlan, leap: Leap, t: number): MobulaPose {
  const s = t - leap.at;
  const T = airTime(leap);
  const gone: MobulaPose = {
    visible: false,
    position: [0, -5, 0],
    quaternion: [0, 0, 0, 1],
    flap: 0,
    phase: 'gone',
  };
  if (s < -RISE || s > T + SINK) return gone;
  const hx = Math.sin(leap.heading);
  const hz = Math.cos(leap.heading);
  const cx = plan.centre[0] + plan.drift[0] * t + leap.x;
  const cz = plan.centre[1] + plan.drift[1] * t + leap.z;

  let y: number;
  let o: number;
  let phase: MobulaPose['phase'];
  if (s < 0) {
    // Up from below at launch speed, decelerating as in the air
    y = leap.up * s - 0.5 * G * s * s;
    o = leap.along * s;
    phase = 'rise';
  } else if (s <= T) {
    y = leap.up * s - 0.5 * G * s * s;
    o = leap.along * s;
    phase = 'air';
  } else {
    // The water brakes it hard
    const k = s - T;
    y = -leap.up * 0.35 * (1 - Math.exp(-k * 3)) - 0.3 * k;
    o = leap.along * (T + 0.25 * (1 - Math.exp(-k * 4)));
    phase = 'sink';
  }

  // Attitude: it leaves nose up along its path and comes down flat on its
  // belly; between, its trick. Euler: heading (Y), pitch (X, nose up +),
  // roll (Z), the model's head toward −Z
  const u = smooth(0, T, s);
  const a = Math.min(1, Math.max(0, s / T));
  let pitch = LAUNCH_PITCH * (1 - u) - 0.08 * u;
  let roll = 0;
  const turn = Math.PI * 2 * leap.turns;
  // (nose-up is +pitch: a forward somersault turns the other way)
  if (leap.trick === 'flip') pitch -= turn * a * a * (3 - 2 * a);
  if (leap.trick === 'backflip') pitch += turn * a * a * (3 - 2 * a);
  if (leap.trick === 'tumble')
    roll = turn * a * a * (3 - 2 * a) * (leap.heading > Math.PI ? 1 : -1);
  if (phase === 'rise') pitch = LAUNCH_PITCH;
  // Model forward is −Z; "nose up" is a positive rotation about X
  _e.set(pitch, Math.PI + leap.heading, roll, 'YXZ');
  _q.setFromEuler(_e);

  const flap = phase === 'air' ? 1 : phase === 'rise' ? 0.8 : Math.max(0, 0.6 - (s - T));
  return {
    visible: true,
    position: [cx + hx * o, y, cz + hz * o],
    quaternion: [_q.x, _q.y, _q.z, _q.w],
    flap,
    phase,
  };
}

/** Seconds the whole thing runs, the last ray back under. */
export function showLength(plan: MobulaPlan): number {
  return Math.max(...plan.leaps.map((l) => l.at + airTime(l) + SINK)) + 1;
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
