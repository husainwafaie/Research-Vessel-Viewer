import * as THREE from 'three';
import { SPERM_WHALE_LENGTH } from './spermWhaleDive';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

/**
 * squidEncounter — a sperm whale locked in a struggle with a giant squid.
 *
 * Planned from the camera, deep in the dim water ahead of it:
 *
 *   drift     the pair comes slowly out of the fog from one side, the
 *             squid's arms spread over the whale's head, its jaw clamped
 *             on the squid; the whale clicking as it comes
 *   struggle  they roll and twist in place, the whale shaking its head,
 *             the squid's arms and long tentacles writhing
 *   escape    the squid lets go in a burst of ink and jets off, mantle
 *             first, arms trailing, accelerating away into the dark
 *   chase     the whale shakes off the ink, turns after it with a rapid
 *             buzz of clicks, and is gone too
 *
 * Pure and deterministic in time (three's maths, no scene); GiantSquid
 * draws both animals and the ink, and makes the clicks.
 */

export type Vec3 = [number, number, number];

const L = SPERM_WHALE_LENGTH;

export const DRIFT = 22;
export const STRUGGLE = 18;
export const SHAKE = 2;
export const JET = 9;
export const CHASE = 20;
export const ESCAPE_AT = DRIFT + STRUGGLE;
export const DURATION = ESCAPE_AT + Math.max(JET, SHAKE + CHASE);

/** How far ahead of the camera they fight, and how far they drift in from. */
export const NEAR = 24;
export const FAR = 32;
export const DRIFT_IN = 40;
/** Depth band for the pair's centre. */
export const TOP_Y = -24;
export const BOTTOM_Y = FLOOR_CLAMP_Y + 9;

export const FIRST_DELAY = 140;
export const GAP_MIN = 240;
export const GAP_MAX = 360;

/** Squid: mantle length and how fast it jets at the end. */
export const MANTLE = 2.2;
export const JET_SPEED = 9;

/**
 * Where the squid hangs off the whale, in the whale's frame (head toward
 * −Z): just off the blunt front of the head, low, where the jaw is, its
 * arms reaching back onto the face and up the forehead, its mantle hanging
 * out in front.
 */
const HOLD = new THREE.Vector3(0, -0.06 * L, -0.56 * L);
/** The squid's own axis (arms toward +Z) turned back and up at the face. */
const HOLD_TURN = new THREE.Quaternion().setFromUnitVectors(
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0.35, 0.94).normalize(),
);

export interface Encounter {
  /** Where they struggle. */
  centre: Vec3;
  /** Unit direction they drift in along (horizontal). */
  across: [number, number];
  /** Unit direction the squid flees in (away from the camera). */
  flee: Vec3;
}

export function planEncounter(camera: Vec3, forward: Vec3, rand: () => number): Encounter {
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
  const side = rand() < 0.5 ? -1 : 1;
  const across: [number, number] = [-fz * side, fx * side];
  const d = NEAR + rand() * (FAR - NEAR);
  const y = Math.min(TOP_Y, Math.max(BOTTOM_Y, camera[1] - 2 + (rand() - 0.5) * 6));
  // Away from the camera, onward along the drift, a touch downward (the
  // floor is never far below)
  const flee = new THREE.Vector3(fx + across[0] * 0.5, -0.07, fz + across[1] * 0.5).normalize();
  return { centre: [camera[0] + fx * d, y, camera[2] + fz * d], across, flee: flee.toArray() as Vec3 };
}

export type Phase = 'drift' | 'struggle' | 'escape' | 'gone';

export interface Pose {
  position: Vec3;
  quaternion: [number, number, number, number];
}

export interface EncounterState {
  phase: Phase;
  whale: Pose & { visible: boolean; stroke: number };
  squid: Pose & {
    visible: boolean;
    /** Arms curled over the whale, 0 … 1. */
    wrap: number;
    /** Writhing, 0 … 1. */
    flail: number;
    /** Arms drawn together behind it, jetting, 0 … 1. */
    bundle: number;
  };
}

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();

/** The whale's pose while the two are locked together. */
function lockedWhale(enc: Encounter, t: number): { p: THREE.Vector3; q: THREE.Quaternion } {
  const [ax, az] = enc.across;
  const heading = Math.atan2(-ax, -az);
  // Slowing as it comes in, then barely drifting
  let along: number;
  if (t < DRIFT) {
    const u = t / DRIFT;
    along = -DRIFT_IN * (1 - u) * (1 - u);
  } else {
    along = 0.3 * (t - DRIFT);
  }
  const fight = smooth((t - DRIFT + 3) / 6);
  const roll = fight * 0.6 * Math.sin((t - DRIFT) * ((Math.PI * 2) / 5));
  const pitch = 0.05 + fight * 0.18 * Math.sin((t - DRIFT) * ((Math.PI * 2) / 2.3));
  const yaw = heading + fight * 0.25 * Math.sin((t - DRIFT) * ((Math.PI * 2) / 7));
  const p = new THREE.Vector3(enc.centre[0] + ax * along, enc.centre[1], enc.centre[2] + az * along);
  const q = new THREE.Quaternion().setFromEuler(e.set(pitch, yaw, roll, 'YXZ'));
  return { p, q };
}

/** The squid held in the jaw, twisting a little against it. */
function heldSquid(whale: { p: THREE.Vector3; q: THREE.Quaternion }, t: number): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = HOLD.clone().applyQuaternion(whale.q).add(whale.p);
  const twist = qa.setFromEuler(e.set(0.15 * Math.sin(t * 1.7), 0, 0.3 * Math.sin(t * 1.1)));
  const q = whale.q.clone().multiply(HOLD_TURN).multiply(twist);
  return { p, q };
}

/** Jetting: mantle (−Z) first along `flee`, so the arms (+Z) trail. */
function jetQuaternion(enc: Encounter): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, -1),
    v.set(...enc.flee),
  );
}

/** Distance jetted τ seconds after letting go: from rest up to JET_SPEED. */
export function jetDistance(tau: number): number {
  const k = 0.7;
  return JET_SPEED * (tau - (1 - Math.exp(-k * tau)) / k);
}

export function encounterAt(enc: Encounter, t: number): EncounterState {
  const toPose = (x: { p: THREE.Vector3; q: THREE.Quaternion }): Pose => ({
    position: x.p.toArray() as Vec3,
    quaternion: x.q.toArray() as [number, number, number, number],
  });

  if (t < ESCAPE_AT) {
    const whale = lockedWhale(enc, t);
    const squid = heldSquid(whale, t);
    const fight = smooth((t - DRIFT + 3) / 6);
    return {
      phase: t < DRIFT ? 'drift' : 'struggle',
      whale: { ...toPose(whale), visible: true, stroke: 1 - 0.5 * fight },
      squid: { ...toPose(squid), visible: true, wrap: 1, flail: 0.35 + 0.65 * fight, bundle: 0 },
    };
  }

  const tau = t - ESCAPE_AT;
  // Squid: lets go where it was held, swings to point mantle-first and
  // jets away
  const atRelease = heldSquid(lockedWhale(enc, ESCAPE_AT), ESCAPE_AT);
  const turn = smooth(tau / 1.8);
  const sq = atRelease.q.clone().slerp(jetQuaternion(enc), turn);
  const sp = atRelease.p.clone().add(v.set(...enc.flee).multiplyScalar(jetDistance(tau)));

  // Whale: shakes its head where it is, then turns after the squid on a
  // curve (quadratic Bézier) and speeds up
  const w0 = lockedWhale(enc, ESCAPE_AT);
  let wp: THREE.Vector3;
  let wq: THREE.Quaternion;
  if (tau < SHAKE) {
    wp = w0.p.clone().add(v.set(enc.across[0], 0, enc.across[1]).multiplyScalar(0.3 * tau));
    const shake = 0.2 * Math.sin(tau * Math.PI * 2 * 1.2) * (1 - tau / SHAKE);
    wq = w0.q.clone().multiply(qb.setFromEuler(e.set(0, shake, 0)));
  } else {
    const u = Math.min((tau - SHAKE) / CHASE, 1);
    const start = w0.p.clone().add(v.set(enc.across[0], 0, enc.across[1]).multiplyScalar(0.3 * SHAKE));
    const ctrl = start.clone().add(new THREE.Vector3(enc.across[0], 0, enc.across[1]).multiplyScalar(12));
    const end = atRelease.p.clone().add(new THREE.Vector3(...enc.flee).multiplyScalar(55));
    const at = (k: number) =>
      start.clone().multiplyScalar((1 - k) * (1 - k))
        .add(ctrl.clone().multiplyScalar(2 * k * (1 - k)))
        .add(end.clone().multiplyScalar(k * k));
    // Speeding up, from a cruise out of the shake to ~7 m/s
    const k = u * (0.6 + 0.4 * u);
    wp = at(k);
    const ahead = at(Math.min(1, k + 0.01)).sub(at(Math.max(0, k - 0.01)));
    const yaw = Math.atan2(-ahead.x, -ahead.z);
    const pitch = Math.atan2(ahead.y, Math.hypot(ahead.x, ahead.z));
    const target = qa.setFromEuler(e.set(pitch, yaw, 0, 'YXZ'));
    // Ease out of the locked attitude into the chase
    wq = w0.q.clone().slerp(target, smooth((tau - SHAKE) / 3));
  }

  return {
    phase: t < DURATION ? 'escape' : 'gone',
    whale: {
      position: wp.toArray() as Vec3,
      quaternion: wq.toArray() as [number, number, number, number],
      visible: t < DURATION,
      stroke: tau < SHAKE ? 0.4 : 1,
    },
    squid: {
      position: sp.toArray() as Vec3,
      quaternion: sq.toArray() as [number, number, number, number],
      visible: tau < JET,
      wrap: 1 - smooth(tau / 1),
      flail: 1 - smooth(tau / 2),
      bundle: smooth(tau / 1.5),
    },
  };
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
