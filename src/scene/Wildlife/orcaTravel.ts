import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

/**
 * orcaTravel — a pod of killer whales travelling past the ship.
 *
 * Planned from wherever the camera is looking: a line across the view,
 * out past the ship. The pod (a bull with his tall dorsal fin, two
 * females, a juvenile and a calf at its mother's side) travels it at a
 * steady 3.2 m/s, just under the surface, rolling up to breathe nearly in
 * step, as a resting or travelling pod does: back and dorsal fin out, a
 * blow, back under.
 *
 * Partway along, one female spy-hops: slows, rises vertical with her head
 * clear of the water to look about, sinks back and swims on (the pod
 * having drawn ahead). Later the juvenile lobtails: head down, flukes up,
 * slapping the water.
 *
 * Heights are relative to the local sea surface. Pure and deterministic
 * in time; OrcaPod draws the pod and throws the blows and splashes.
 */

export type Vec3 = [number, number, number];

/** Model length, from which the members are scaled. */
export const ORCA_LENGTH = 6.5;
export const SPEED = 3.2;

/** Anatomy, as fractions of length (snout at s = 0, tail at s = 1): the
 *  back's height over the body axis where the fin stands, the fin's
 *  height (a female's; scaled per member), the blowhole. */
export const FIN_AT = 0.42;
export const BACK_AT_FIN = 0.1;
export const FIN_HEIGHT = 0.14;
export const BLOWHOLE_AT = 0.17;
export const BACK_AT_BLOWHOLE = 0.085;
/** Model-frame points (model length ORCA_LENGTH, head toward −Z). */
const zAt = (s: number) => (s - 0.5) * ORCA_LENGTH;
export const SNOUT: [number, number, number] = [0, 0, zAt(0)];
export const FLUKE_TIP: [number, number, number] = [0, 0, zAt(1) + 0.02 * ORCA_LENGTH];
export const BLOWHOLE: [number, number, number] = [0, BACK_AT_BLOWHOLE * ORCA_LENGTH, zAt(BLOWHOLE_AT)];
/** The fin tip of a member with fin multiplier `fin`. */
export function finTip(fin: number): [number, number, number] {
  return [0, (BACK_AT_FIN + FIN_HEIGHT * fin) * ORCA_LENGTH, zAt(FIN_AT + 0.05)];
}
/** Each end of the run is this far either side of the middle. */
export const HALF_RUN = 130;
export const DURATION = (2 * HALF_RUN) / SPEED;

/** Body centre cruising depth, as a fraction of length below the surface. */
export const CRUISE_DEPTH = 0.42;
/** At the top of a roll the centre sits this far below (back out). */
export const ROLL_DEPTH = 0.09;
/** A roll lasts this long; one per breathing cycle. */
export const ROLL = 3.2;
/** The blow comes this far into the roll. */
export const BLOW_AT = 0.38;

export const NEAR = 60;
export const FAR = 130;
export const OFF_CENTRE_MIN = 0.15;
export const OFF_CENTRE_MAX = 0.4;

export const FIRST_DELAY = 40;
export const GAP_MIN = 150;
export const GAP_MAX = 240;

export interface Member {
  name: 'bull' | 'female' | 'juvenile' | 'calf';
  length: number;
  /** Dorsal fin height multiplier (the bull's is nearly twice as tall). */
  fin: number;
  /** Offset in the pod: ahead along the line, and across it. */
  along: number;
  across: number;
  /** Breathing cycle period and its offset. */
  period: number;
  offset: number;
}

export interface Pod {
  /** Middle of the run (x, z), and the unit direction of travel. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  members: Member[];
}

/** The pod's make-up and formation. */
const FORMATION: Omit<Member, 'period' | 'offset'>[] = [
  { name: 'bull', length: 8, fin: 1.9, along: 8, across: -5 },
  { name: 'female', length: 6.6, fin: 1, along: 0, across: 2 },
  { name: 'calf', length: 3, fin: 0.9, along: -1.5, across: 5.2 },
  { name: 'female', length: 6.3, fin: 1, along: -10, across: -2 },
  { name: 'juvenile', length: 5, fin: 1.1, along: -6, across: 9 },
];
/** Which member spy-hops, which lobtails, and when (fractions of the run). */
export const SPY = { member: 3, at: 0.42 };
export const SLAP = { member: 4, at: 0.66 };

export function planPod(camera: Vec3, forward: Vec3, rand: () => number): Pod {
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
  const dx = -fz * side;
  const dz = fx * side;
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;
  let distance = NEAR + rand() * (FAR - NEAR);
  let x = camera[0] + bx * distance;
  let z = camera[2] + bz * distance;
  while (!clearOfHull(x, z, dx, dz) && distance < FAR * 3) {
    distance += 15;
    x = camera[0] + bx * distance;
    z = camera[2] + bz * distance;
  }
  // Breathing nearly in step: a shared rhythm, each a little off it
  const beat = 8 + rand() * 2;
  const members = FORMATION.map((m) => ({
    ...m,
    period: beat * (0.97 + rand() * 0.06),
    offset: rand() * 1.6,
  }));
  return { x, z, dx, dz, members };
}

function clearOfHull(x: number, z: number, dx: number, dz: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  const R = 30;
  for (let s = -HALF_RUN - 20; s <= HALF_RUN + 20; s += 5) {
    const px = x + dx * s;
    const pz = z + dz * s;
    if (Math.pow(Math.abs(px) / (A + R), P) + Math.pow(Math.abs(pz) / (B + R), P) < 1) return false;
  }
  return true;
}

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/** A smooth trapezoid: 0 → 1 over `rise`, held, 1 → 0 over `rise`. */
function plateau(t: number, start: number, rise: number, hold: number): number {
  return smooth((t - start) / rise) * (1 - smooth((t - start - rise - hold) / rise));
}

/** Spy-hop timing: it slows first, then rises, holds and sinks. */
const SPY_SLOW = 2;
const SPY_RISE = 2.5;
const SPY_HOLD = 3.5;
const SPY_PITCH = 1.45;
/** Lobtail timing and the slaps. */
const SLAP_TIP = 2;
const SLAP_HOLD = 5;
const SLAP_PITCH = -0.95;
export const SLAP_RATE = 0.5;

export interface OrcaPose {
  position: Vec3;
  heading: number;
  pitch: number;
  /** Fluke-stroke strength, 0 … 1. */
  stroke: number;
  /** 0 … 1 through the current breathing roll, or −1 between rolls. */
  roll: number;
  spy: number;
  slap: number;
}

function spyWeight(t: number): number {
  const s = SPY.at * DURATION;
  return plateau(t, s + SPY_SLOW, SPY_RISE, SPY_HOLD);
}
function slapWeight(t: number): number {
  const s = SLAP.at * DURATION;
  return plateau(t, s, SLAP_TIP, SLAP_HOLD);
}
/** How far behind the pod the spy-hopper has fallen by time t. */
function spyLag(t: number): number {
  const s = SPY.at * DURATION;
  const span = SPY_SLOW * 2 + SPY_RISE * 2 + SPY_HOLD;
  const a = Math.min(Math.max(t - s, 0), span);
  // ∫ of the speed dip, numerically: it slows to a stop and back
  const N = 48;
  let lag = 0;
  for (let i = 0; i < N; i++) {
    const tau = s + ((i + 0.5) / N) * a;
    lag += plateau(tau, s, SPY_SLOW, SPY_RISE * 2 + SPY_HOLD) * (a / N);
  }
  return lag * SPEED;
}

/** Pose of member `i`, `t` seconds into the pass. */
export function orcaPoseAt(pod: Pod, i: number, t: number): OrcaPose {
  const m = pod.members[i];
  const L = m.length;
  const heading = Math.atan2(-pod.dx, -pod.dz);
  let along = SPEED * (t - DURATION / 2) + m.along;
  if (i === SPY.member) along -= spyLag(t);
  // The pod weaves together; each member wanders a little on its own
  const across = m.across + Math.sin(t * 0.07) * 1.5 + Math.sin(t * 0.11 + i * 1.7) * 0.4;

  // Breathing roll: a sin² hump, C1 at both ends
  const c = (((t - m.offset) % m.period) + m.period) % m.period;
  const u = c / ROLL;
  const inRoll = u < 1;
  const hump = inRoll ? Math.sin(Math.PI * u) ** 2 : 0;
  const dHump = inRoll ? (Math.PI / ROLL) * Math.sin(2 * Math.PI * u) : 0;
  let y = -L * (CRUISE_DEPTH - (CRUISE_DEPTH - ROLL_DEPTH) * hump);
  const vy = L * (CRUISE_DEPTH - ROLL_DEPTH) * dHump;
  // The body arches over the roll rather than pointing along its path:
  // half the path's climb angle
  let pitch = 0.5 * Math.atan2(vy, SPEED);
  let stroke = 1;

  let spy = 0;
  if (i === SPY.member) {
    spy = spyWeight(t);
    // Upright, head out by a third of its length
    const upY = L / 3 - (L / 2) * Math.sin(SPY_PITCH);
    y += (upY - y) * spy;
    pitch += (SPY_PITCH - pitch) * spy;
    stroke *= 1 - 0.7 * spy;
  }
  let slap = 0;
  if (i === SLAP.member) {
    slap = slapWeight(t);
    // Head down, tail stock up and slapping
    const s0 = SLAP.at * DURATION;
    const beat = Math.sin((t - s0) * Math.PI * 2 * SLAP_RATE);
    // Each beat swings the flukes up clear and down onto the water
    const p = SLAP_PITCH - 0.45 * beat;
    const downY = -L * 0.27;
    y += (downY - y) * slap;
    pitch += (p - pitch) * slap;
    stroke *= 1 - slap;
  }

  return {
    position: [pod.x + pod.dx * along - pod.dz * across, y, pod.z + pod.dz * along + pod.dx * across],
    heading,
    pitch,
    stroke,
    roll: inRoll && spy < 0.05 && slap < 0.05 ? u : -1,
    spy,
    slap,
  };
}

/**
 * A point in the animal's own frame (head toward −Z, units of the model
 * length ORCA_LENGTH, scaled to the member), placed by `pose`.
 */
export function orcaPoint(pod: Pod, i: number, pose: OrcaPose, local: Vec3): Vec3 {
  const k = pod.members[i].length / ORCA_LENGTH;
  const [lx, ly, lz] = [local[0] * k, local[1] * k, local[2] * k];
  const cp = Math.cos(pose.pitch);
  const sp = Math.sin(pose.pitch);
  const y1 = ly * cp - lz * sp;
  const z1 = ly * sp + lz * cp;
  const ch = Math.cos(pose.heading);
  const sh = Math.sin(pose.heading);
  return [
    pose.position[0] + lx * ch + z1 * sh,
    pose.position[1] + y1,
    pose.position[2] - lx * sh + z1 * ch,
  ];
}

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
