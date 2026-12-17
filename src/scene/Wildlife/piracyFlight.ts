import * as THREE from 'three';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

/**
 * piracyFlight — frigatebirds robbing a booby of its catch.
 *
 * Frigatebirds can barely get wet: much of their food they steal in the
 * air. Off to one side of the view, a brown booby flies home low over the
 * sea with a fish in its bill while two frigatebirds hang high overhead.
 *
 *   arrive   the booby flies in out of the distance; the frigatebirds
 *            circle high over its line, all but motionless on their
 *            long wings
 *   stoop    one, then the other, peels off its circle, folds and drops
 *            in from behind the booby
 *   chase    they ride its tail, close behind and above, as it jinks and
 *            weaves to shake them
 *   drop     the booby gives up the fish, which tumbles toward the sea;
 *            the lead frigatebird swoops and snatches it from the air
 *   leave    it climbs away with its prize, its partner peels off, and
 *            the booby flies on, empty-billed
 *
 * The booby's path is analytic (a line with jinks). The frigatebirds are
 * C¹ cubic Hermite segments with explicit tangents between analytic legs
 * (their circle, a slot behind the booby), so every hand-off is smooth.
 * Pure and deterministic in time; FrigatePiracy draws it.
 */

export type Vec3 = [number, number, number];

export const BOOBY_LENGTH = 0.8;
export const FRIGATE_LENGTH = 1.0;
/** Bill tip in the bird's own frame (head −Z), as a fraction of length. */
export const BILL_TIP = 0.75;

/** Where it happens: the middle of the chase from the camera, and bearing. */
export const NEAR = 55;
export const FAR = 100;
const OFF_MIN = 0.15;
const OFF_MAX = 0.45;

const BOOBY_SPEED = 10;
const BOOBY_ALT = 15;
const CIRCLE_ALT = 44;
const CIRCLE_R = 14;
const CIRCLE_W = 0.42;

/** Timeline (s). */
export const CHASE_AT = [17, 19.5];
export const DROP_AT = 27;
export const CATCH_AT = DROP_AT + 1.05;
export const DURATION = 52;
/** The booby is over the planned spot at this time (the middle of it
 *  all), and under the frigatebirds' circle at CIRCLE_OVER. */
const MID = 18;
const CIRCLE_OVER = 11.5;

export const FIRST_DELAY = 60;
const GAP_MIN = 170;
const GAP_MAX = 280;

const G = 9.81;

interface Key {
  t: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
}

/** C¹ cubic Hermite through keys with explicit velocities. */
function hermite(keys: Key[], t: number, vel?: THREE.Vector3): THREE.Vector3 {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t < t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const h = b.t - a.t;
  const u = Math.min(1, Math.max(0, (t - a.t) / h));
  const u2 = u * u;
  const u3 = u2 * u;
  if (vel) {
    vel
      .copy(a.p)
      .multiplyScalar((6 * u2 - 6 * u) / h)
      .addScaledVector(a.v, 3 * u2 - 4 * u + 1)
      .addScaledVector(b.p, (-6 * u2 + 6 * u) / h)
      .addScaledVector(b.v, 3 * u2 - 2 * u);
  }
  return a.p
    .clone()
    .multiplyScalar(2 * u3 - 3 * u2 + 1)
    .addScaledVector(a.v, (u3 - 2 * u2 + u) * h)
    .addScaledVector(b.p, -2 * u3 + 3 * u2)
    .addScaledVector(b.v, (u3 - u2) * h);
}

export interface PiracyPlan {
  /** The middle of it all (x, z), the booby's line (unit), and across it;
   *  and the middle of the frigatebirds' circle, up its line. */
  centre: [number, number];
  circle: [number, number];
  dir: [number, number];
  side: [number, number];
  /** Which way the frigatebirds circle, their phases, and when each
   *  leaves the circle to stoop. */
  spin: number;
  phase0: number[];
  diveAt: number[];
  jinkPhase: number;
  /** The fish's release point and velocity. */
  dropP: Vec3;
  dropV: Vec3;
  /** Frigatebirds' keyed legs: stoop, and (lead) the grab and climb. */
  stoop: Key[][];
  grab: Key[];
  peel: Key[];
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

// ── The booby ──

/** Jink strength: none on the way in, full through the chase. */
function jink(t: number): number {
  return smooth(CHASE_AT[0] - 2, CHASE_AT[0] + 1.5, t) * (1 - smooth(DROP_AT, DROP_AT + 3, t));
}

export function boobyAt(plan: PiracyPlan, t: number): THREE.Vector3 {
  const [cx, cz] = plan.centre;
  const [dx, dz] = plan.dir;
  const [sx, sz] = plan.side;
  const along = BOOBY_SPEED * (t - MID);
  const j = jink(t);
  const lateral = j * (3.2 * Math.sin(2.6 * (t - CHASE_AT[0]) + plan.jinkPhase) + 1.2 * Math.sin(1.1 * t));
  // Lower once it has lost its fish
  const y = BOOBY_ALT + j * 1.6 * Math.sin(1.7 * t + plan.jinkPhase) - 5 * smooth(DROP_AT + 1, DROP_AT + 12, t);
  return new THREE.Vector3(cx + dx * along + sx * lateral, y, cz + dz * along + sz * lateral);
}

function boobyVel(plan: PiracyPlan, t: number): THREE.Vector3 {
  const e = 0.01;
  return boobyAt(plan, t + e).sub(boobyAt(plan, t - e)).divideScalar(2 * e);
}

// ── The frigatebirds ──

function circleAt(plan: PiracyPlan, i: number, t: number, vel?: THREE.Vector3): THREE.Vector3 {
  const [cx, cz] = plan.circle;
  const a = plan.phase0[i] + plan.spin * CIRCLE_W * t;
  vel?.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(plan.spin * CIRCLE_W * CIRCLE_R);
  const r = CIRCLE_R + i * 5;
  return new THREE.Vector3(cx + Math.cos(a) * r, CIRCLE_ALT + i * 3 + Math.sin(t * 0.3 + i) * 1.5, cz + Math.sin(a) * r);
}

/** Its slot riding the booby's tail: behind and above, weaving. */
function slotAt(plan: PiracyPlan, i: number, t: number): THREE.Vector3 {
  // Along the booby's line, not its every jink: the chaser follows those
  // through the lag below
  const b = boobyAt(plan, t);
  const v = new THREE.Vector3(plan.dir[0], 0, plan.dir[1]);
  const s = new THREE.Vector3(plan.side[0], 0, plan.side[1]);
  const behind = i === 0 ? 2.6 : 6;
  const up = i === 0 ? 1.1 : 2.6;
  const weave = (i === 0 ? 1 : -1) * (1.2 + 0.9 * Math.sin(1.9 * t + i));
  // It lags the booby's jinks a little, as a chaser does
  const lag = boobyAt(plan, t - 0.35).sub(b);
  return b
    .addScaledVector(v, -behind)
    .addScaledVector(s, weave)
    .add(new THREE.Vector3(0, up, 0))
    .addScaledVector(lag, 0.5);
}

function slotVel(plan: PiracyPlan, i: number, t: number): THREE.Vector3 {
  const e = 0.01;
  return slotAt(plan, i, t + e).sub(slotAt(plan, i, t - e)).divideScalar(2 * e);
}

export function frigateAt(plan: PiracyPlan, i: number, t: number, vel?: THREE.Vector3): THREE.Vector3 {
  if (t < plan.diveAt[i]) return circleAt(plan, i, t, vel);
  if (t < CHASE_AT[i]) return hermite(plan.stoop[i], t, vel);
  if (t < DROP_AT) {
    vel?.copy(slotVel(plan, i, t));
    return slotAt(plan, i, t);
  }
  return hermite(i === 0 ? plan.grab : plan.peel, t, vel);
}

/** Where the fish is, and whether it is in a bill and whose. */
export interface FishState {
  position: Vec3;
  holder: 'booby' | 'frigate' | 'air';
}

export function planPiracy(camera: Vec3, forward: Vec3, rand: () => number): PiracyPlan {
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
  while (!clearOfShip(cx, cz) && d < FAR * 3) {
    d += 10;
    cx = camera[0] + bx * d;
    cz = camera[2] + bz * d;
  }
  // The booby crosses the view: its line square to the line of sight,
  // give or take, one way or the other
  const across = (rand() < 0.5 ? -1 : 1) * (Math.PI / 2) + (rand() - 0.5) * 0.6;
  const dx = bx * Math.cos(across) - bz * Math.sin(across);
  const dz = bx * Math.sin(across) + bz * Math.cos(across);

  const plan: PiracyPlan = {
    centre: [cx, cz],
    circle: [cx + dx * BOOBY_SPEED * (CIRCLE_OVER - MID), cz + dz * BOOBY_SPEED * (CIRCLE_OVER - MID)],
    dir: [dx, dz],
    side: [-dz, dx],
    spin: rand() < 0.5 ? -1 : 1,
    phase0: [rand() * Math.PI * 2, 0],
    diveAt: [0, 0],
    jinkPhase: rand() * Math.PI * 2,
    dropP: [0, 0, 0],
    dropV: [0, 0, 0],
    stoop: [],
    grab: [],
    peel: [],
  };
  plan.phase0[1] = plan.phase0[0] + Math.PI;

  // Stoops: from the circle, folded and dropping steeply in from behind
  // and above the booby, overhauling it into the slot
  for (let i = 0; i < 2; i++) {
    const p1 = slotAt(plan, i, CHASE_AT[i]);
    const v1 = slotVel(plan, i, CHASE_AT[i]);
    const bv = boobyVel(plan, CHASE_AT[i] - 2);
    const back = bv.clone().setY(0).normalize();
    const tm = CHASE_AT[i] - 2;
    const mid = p1
      .clone()
      .addScaledVector(back, -(14 + i * 4))
      .add(new THREE.Vector3(0, 6 + i * 3, 0));
    const vm = back.clone().multiplyScalar(BOOBY_SPEED * 1.6).add(new THREE.Vector3(0, -5, 0));
    // Peel off the circle when heading for the stoop's mark, with time
    // to reach it at a stooping pace, so it never turns back as it drops
    let dive = tm - 6;
    let best = -Infinity;
    for (let d = tm - 10; d <= tm - 3.5; d += 0.1) {
      const v = new THREE.Vector3();
      const p = circleAt(plan, i, d, v);
      const to = mid.clone().sub(p);
      const pace = to.length() / (tm - d);
      const score = v.normalize().dot(to.setY(0).normalize()) - Math.abs(pace - 14) / 14;
      if (score > best) {
        best = score;
        dive = d;
      }
    }
    plan.diveAt[i] = dive;
    const v0 = new THREE.Vector3();
    const p0 = circleAt(plan, i, dive, v0);
    plan.stoop.push([
      { t: dive, p: p0, v: v0 },
      { t: tm, p: mid, v: vm },
      { t: CHASE_AT[i], p: p1, v: v1 },
    ]);
  }

  // The drop: from the booby's bill, as it flies, tossed a little up
  const bp = boobyAt(plan, DROP_AT);
  const bv = boobyVel(plan, DROP_AT);
  const bill = bp.clone().addScaledVector(bv.clone().normalize(), BOOBY_LENGTH * BILL_TIP);
  plan.dropP = [bill.x, bill.y, bill.z];
  plan.dropV = [bv.x * 0.8, 1.2, bv.z * 0.8];

  // The grab: its bill meets the fish at CATCH_AT, swooping through
  const fish = fishFree(plan, CATCH_AT);
  const fishV = new THREE.Vector3(plan.dropV[0], plan.dropV[1] - G * (CATCH_AT - DROP_AT), plan.dropV[2]);
  const sweep = new THREE.Vector3(fishV.x, 0, fishV.z).normalize();
  const grabV = sweep.clone().multiplyScalar(11).add(new THREE.Vector3(0, -1.5, 0));
  const head = fish.clone().addScaledVector(grabV.clone().normalize(), -FRIGATE_LENGTH * BILL_TIP);
  const s0 = slotAt(plan, 0, DROP_AT);
  const sv0 = slotVel(plan, 0, DROP_AT);
  const climbDir = sweep.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5 * plan.spin);
  plan.grab = [
    { t: DROP_AT, p: s0, v: sv0 },
    { t: CATCH_AT, p: head, v: grabV },
    {
      t: CATCH_AT + 3,
      p: head.clone().addScaledVector(sweep, 26).add(new THREE.Vector3(0, 6, 0)),
      v: sweep.clone().multiplyScalar(8).add(new THREE.Vector3(0, 3.5, 0)),
    },
    {
      t: DURATION,
      p: head.clone().addScaledVector(sweep, 40).addScaledVector(climbDir, 120).add(new THREE.Vector3(0, 45, 0)),
      v: climbDir.clone().multiplyScalar(6).add(new THREE.Vector3(0, 2, 0)),
    },
  ];
  // The partner peels up and off the other way
  const p1 = slotAt(plan, 1, DROP_AT);
  const pv1 = slotVel(plan, 1, DROP_AT);
  const away = new THREE.Vector3(pv1.x, 0, pv1.z).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.9 * plan.spin);
  plan.peel = [
    { t: DROP_AT, p: p1, v: pv1 },
    {
      t: DROP_AT + 5,
      p: p1.clone().addScaledVector(away, 32).add(new THREE.Vector3(0, 10, 0)),
      v: away.clone().multiplyScalar(7).add(new THREE.Vector3(0, 2.5, 0)),
    },
    {
      t: DURATION,
      p: p1.clone().addScaledVector(away, 160).add(new THREE.Vector3(0, 50, 0)),
      v: away.clone().multiplyScalar(6).add(new THREE.Vector3(0, 1.5, 0)),
    },
  ];
  return plan;
}

function fishFree(plan: PiracyPlan, t: number): THREE.Vector3 {
  const s = t - DROP_AT;
  const [x, y, z] = plan.dropP;
  const [vx, vy, vz] = plan.dropV;
  return new THREE.Vector3(x + vx * s, y + vy * s - 0.5 * G * s * s, z + vz * s);
}

export interface BirdState {
  position: Vec3;
  /** Yaw about +Y (0 faces −Z), pitch (nose up +), bank, as birdFlight. */
  heading: number;
  pitch: number;
  bank: number;
  /** 0 gliding … 1 flapping hard; and folded (stooping). */
  flap: number;
  fold: number;
}

const _v = new THREE.Vector3();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();

/** Bank from the turn rate, taken across this window so a change of leg
 *  rolls it over smoothly. */
const BANK_WINDOW = 0.8;

function attitude(p: THREE.Vector3, v: THREE.Vector3, va: THREE.Vector3, vb: THREE.Vector3): Omit<BirdState, 'flap' | 'fold'> {
  const heading = Math.atan2(-v.x, -v.z);
  const ha = Math.atan2(-va.x, -va.z);
  const hb = Math.atan2(-vb.x, -vb.z);
  const turn = Math.atan2(Math.sin(hb - ha), Math.cos(hb - ha)) / BANK_WINDOW;
  const speed = Math.hypot(v.x, v.z);
  const bank = Math.max(-0.85, Math.min(0.85, 0.8 * Math.atan((speed * turn) / G)));
  const pitch = Math.max(-1.2, Math.min(1.0, Math.atan2(v.y, Math.max(speed, 0.1))));
  return { position: [p.x, p.y, p.z], heading, pitch, bank };
}

export function boobyState(plan: PiracyPlan, t: number): BirdState {
  const p = boobyAt(plan, t);
  const v = boobyVel(plan, t);
  const va = boobyVel(plan, t - BANK_WINDOW / 2);
  const vb = boobyVel(plan, t + BANK_WINDOW / 2);
  const j = jink(t);
  return { ...attitude(p, v, va, vb), flap: 0.55 + 0.4 * j, fold: 0 };
}

export function frigateState(plan: PiracyPlan, i: number, t: number): BirdState {
  const p = frigateAt(plan, i, t, _v);
  frigateAt(plan, i, t - BANK_WINDOW / 2, _va);
  frigateAt(plan, i, t + BANK_WINDOW / 2, _vb);
  const stoop = smooth(plan.diveAt[i], plan.diveAt[i] + 1, t) * (1 - smooth(CHASE_AT[i] - 1.5, CHASE_AT[i], t));
  // Mostly gliding; beating hard through the chase's twists and the grab
  const chase = smooth(CHASE_AT[i], CHASE_AT[i] + 1, t) * (1 - smooth(DROP_AT + 3, DROP_AT + 6, t));
  return { ...attitude(p, _v, _va, _vb), flap: 0.1 + 0.55 * chase, fold: 0.85 * stoop };
}

/** Bill tip in the world for a bird state. */
export function billOf(state: BirdState, length: number): Vec3 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(state.pitch, state.heading, state.bank, 'YXZ'));
  const tip = new THREE.Vector3(0, 0, -length * BILL_TIP).applyQuaternion(q);
  return [state.position[0] + tip.x, state.position[1] + tip.y, state.position[2] + tip.z];
}

export function fishAt(plan: PiracyPlan, t: number): FishState {
  if (t < DROP_AT) return { position: billOf(boobyState(plan, t), BOOBY_LENGTH), holder: 'booby' };
  if (t < CATCH_AT) {
    const f = fishFree(plan, t);
    return { position: [f.x, f.y, f.z], holder: 'air' };
  }
  return { position: billOf(frigateState(plan, 0, t), FRIGATE_LENGTH), holder: 'frigate' };
}

/** Clear of the ship: the chase stays well off the hull and the mast. */
function clearOfShip(x: number, z: number): boolean {
  const { halfBeam, halfLength } = HULL_WATERPLANE;
  const m = 25 + BOOBY_SPEED * 6;
  return Math.abs(x) > halfBeam + m || Math.abs(z) > halfLength + m;
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
