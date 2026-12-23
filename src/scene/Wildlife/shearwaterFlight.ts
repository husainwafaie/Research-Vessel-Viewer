import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

/**
 * shearwaterFlight — a raft of shearwaters resting on the sea takes flight.
 *
 * Shearwaters gather in rafts on the water between bouts of feeding. Here
 * one sits off to one side of the view, a loose oval of birds riding the
 * swell, wings folded, all facing into the wind. Then it lifts: the birds
 * at the head of the raft go first and the rest follow back through it,
 * each pattering across the surface into the wind, wings beating hard,
 * until it is fast enough to lift off. Clear of the water, they stream
 * away in a long, loose line low over the waves, "shearing": banking hard
 * from one wingtip to the other, dipping low at each turn, a few stiff
 * flaps as they level between.
 *
 * Every bird flies the same manoeuvre from its own place in the raft, its
 * own moment later, so the flock follows its leaders' tracks rather than
 * crossing them: those ahead start earlier and are already faster, so the
 * gaps open as they go. Pure and deterministic in time; ShearwaterRaft
 * draws it, heights relative to the sea surface.
 */

export type Vec3 = [number, number, number];

export const COUNT = { high: 64, low: 32 } as const;
/** Distance of the raft from the camera, and its bearing off the view. */
export const NEAR = 50;
export const FAR = 80;
const OFF_MIN = 0.18;
const OFF_MAX = 0.42;
/** The raft's half-length (along the wind) and half-width. */
export const RAFT_LENGTH = 8;
export const RAFT_WIDTH = 5;
/** Closest two birds sit to one another on the water. */
export const SPACING = 0.9;

/** Seconds resting before the first bird goes, and over which they all do. */
export const REST = 16;
export const TAKEOFF_SPREAD = 4.5;
/** The run across the water, seconds. */
export const RUN = 1.4;
/** Cruising speed in flight, and the time constant of reaching it. */
export const CRUISE = 11;
const ACCEL_T = 1.25;
/** The climb off the water, and the mean flying height above the sea. */
const CLIMB = 2.2;
export const ALTITUDE = 2.4;
/** Shearing: side-to-side swing (m), its period (s), and the dip at each turn. */
const WEAVE = 2.8;
const WEAVE_PERIOD = 3.2;
const DIP = 1.1;
/** Seconds of flight each bird is drawn for: long gone into the haze. */
export const FLY = 34;
export const DURATION = REST + TAKEOFF_SPREAD + FLY;

export const FIRST_DELAY = 50;
const GAP_MIN = 200;
const GAP_MAX = 320;

/** Height of a resting bird's body axis above the sea: it floats high,
 *  only its belly in the water. */
const FLOAT = 0.045;
const G = 9.8;
const TABLE_DT = 0.05;

export interface Shearwater {
  /** Place on the water. */
  x: number;
  z: number;
  /** Plan time it starts its run. */
  takeoff: number;
  /** Its own heading wobble while resting, and seed for its beats. */
  jitter: number;
  seed: number;
}

export interface RaftPlan {
  centre: [number, number];
  /** Wind (and take-off) heading: yaw about +Y, 0 facing −Z. */
  heading: number;
  /** Which way the flock curves off once in the air (+1 / −1). */
  curve: number;
  birds: Shearwater[];
  /** The shared manoeuvre from a take-off point: offsets every TABLE_DT. */
  path: Float32Array;
}

const fwd = (h: number): [number, number] => [-Math.sin(h), -Math.cos(h)];

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Clear of the hull, grown by a margin for the raft and its first run. */
function clearOfHull(x: number, z: number, margin: number): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  return Math.pow(Math.abs(x) / (A + margin), P) + Math.pow(Math.abs(z) / (B + margin), P) >= 1;
}

/** Speed along the path τ seconds into a bird's run. */
function speedAt(tau: number): number {
  return CRUISE * (1 - Math.exp(-tau / ACCEL_T));
}

/** Rate of the flock's curve (rad/s), once well clear of the water. */
const CURVE_RATE = 0.035;

/**
 * The manoeuvre every bird flies from its own take-off point: its run
 * along the wind, then a slow curve away, integrated once into a table of
 * (x, z, heading) offsets.
 */
function buildPath(heading: number, curve: number): Float32Array {
  const n = Math.ceil(FLY / TABLE_DT) + 2;
  const out = new Float32Array(n * 3);
  let x = 0;
  let z = 0;
  for (let k = 0; k < n; k++) {
    const tau = k * TABLE_DT;
    const h = heading + curve * CURVE_RATE * Math.max(0, tau - 5) * smooth(5, 9, tau);
    out.set([x, z, h], k * 3);
    const [dx, dz] = fwd(h);
    const v = speedAt(tau + TABLE_DT / 2);
    x += dx * v * TABLE_DT;
    z += dz * v * TABLE_DT;
  }
  return out;
}

function pathAt(path: Float32Array, tau: number): [number, number, number] {
  const n = path.length / 3 - 1;
  const f = Math.min(n - 1e-6, Math.max(0, tau / TABLE_DT));
  const i = Math.floor(f);
  const u = f - i;
  const a = i * 3;
  const b = (i + 1) * 3;
  return [
    path[a] + (path[b] - path[a]) * u,
    path[a + 1] + (path[b + 1] - path[a + 1]) * u,
    path[a + 2] + (path[b + 2] - path[a + 2]) * u,
  ];
}

export function planRaft(camera: Vec3, forward: Vec3, count: number, rand: () => number): RaftPlan {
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
  const side = rand() < 0.5 ? -1 : 1;
  const bearing = side * (OFF_MIN + rand() * (OFF_MAX - OFF_MIN));
  const bx = fx * Math.cos(bearing) - fz * Math.sin(bearing);
  const bz = fx * Math.sin(bearing) + fz * Math.cos(bearing);
  let d = NEAR + rand() * (FAR - NEAR);
  let cx = camera[0] + bx * d;
  let cz = camera[2] + bz * d;
  while (!clearOfHull(cx, cz, RAFT_LENGTH + 30) && d < FAR * 4) {
    d += 10;
    cx = camera[0] + bx * d;
    cz = camera[2] + bz * d;
  }
  // Into a wind blowing across the line of sight, so the flock streams
  // across the view and out toward the side it sits on, then curves on
  // away from the camera
  const ax = -bz * side;
  const az = bx * side;
  const heading = Math.atan2(-ax, -az) + (rand() - 0.5) * 0.4;
  const [wx, wz] = fwd(heading);
  // Turn so as to bend further from the camera
  const away = -(wx * bz - wz * bx) > 0 ? -1 : 1;

  // Birds scattered over the oval at a minimum spacing
  const birds: Shearwater[] = [];
  const along: number[] = [];
  let tries = 0;
  while (birds.length < count && tries < count * 400) {
    tries++;
    const u = rand() * 2 - 1;
    const v = rand() * 2 - 1;
    if (u * u + v * v > 1) continue;
    // Along the wind and across it
    const x = cx + wx * u * RAFT_LENGTH + -wz * v * RAFT_WIDTH;
    const z = cz + wz * u * RAFT_LENGTH + wx * v * RAFT_WIDTH;
    if (birds.some((b) => Math.hypot(b.x - x, b.z - z) < SPACING)) continue;
    birds.push({ x, z, takeoff: 0, jitter: (rand() - 0.5) * 0.7, seed: rand() * 100 });
    along.push(u);
  }
  // The head of the raft (furthest upwind) goes first, the rest following
  // back through it, a little ragged
  birds.forEach((b, i) => {
    const order = (1 - along[i]) / 2;
    b.takeoff = REST + Math.min(TAKEOFF_SPREAD, Math.max(0, order * (TAKEOFF_SPREAD - 0.6) + rand() * 0.6));
  });
  return { centre: [cx, cz], heading, curve: away, birds, path: buildPath(heading, away) };
}

export interface BirdState {
  /** y relative to the local sea surface. */
  position: Vec3;
  heading: number;
  pitch: number;
  bank: number;
  /** Wingbeat strength (0 glide … 1 hard), and wing fold (1 folded). */
  flap: number;
  fold: number;
  /** On the water: resting, or running across it to take off. */
  phase: 'rest' | 'run' | 'fly';
}

/** Side-to-side swing at τ into the flight, and its phase. */
function weave(tau: number): { lateral: number; phase: number } {
  const phase = ((tau - RUN) / WEAVE_PERIOD) * Math.PI * 2;
  return { lateral: WEAVE * smooth(RUN + 2, RUN + 6, tau) * Math.sin(phase), phase };
}

/** Where a bird is at plan time t, y relative to the sea. */
export function shearwaterAt(plan: RaftPlan, b: Shearwater, t: number): Vec3 {
  const tau = t - b.takeoff;
  if (tau <= 0) return [b.x, FLOAT, b.z];
  const [px, pz, h] = pathAt(plan.path, tau);
  const { lateral, phase } = weave(tau);
  const nx = Math.cos(h);
  const nz = -Math.sin(h);
  const climb = smooth(RUN, RUN + CLIMB, tau);
  // Dips low at each turn (where the swing is widest), rises between
  const alt = FLOAT + climb * (ALTITUDE + DIP * Math.cos(2 * phase) * smooth(RUN + 2, RUN + 6, tau));
  return [b.x + px + nx * lateral, alt, b.z + pz + nz * lateral];
}

export function shearwaterState(plan: RaftPlan, b: Shearwater, t: number): BirdState {
  const tau = t - b.takeoff;
  if (tau <= 0) {
    return {
      position: [b.x, FLOAT, b.z],
      heading: plan.heading + b.jitter + 0.08 * Math.sin(t * 0.4 + b.seed),
      pitch: 0,
      bank: 0,
      flap: 0,
      fold: 1,
      phase: 'rest',
    };
  }
  const hdt = 0.05;
  const p = shearwaterAt(plan, b, t);
  const a = shearwaterAt(plan, b, t - hdt);
  const c = shearwaterAt(plan, b, t + hdt);
  const vx = (c[0] - a[0]) / (2 * hdt);
  const vz = (c[2] - a[2]) / (2 * hdt);
  const vy = (c[1] - a[1]) / (2 * hdt);
  const speed = Math.max(Math.hypot(vx, vz), 0.1);
  // Facing into the wind as it starts its run, then along its velocity
  const along = Math.atan2(-vx, -vz);
  const start = plan.heading + b.jitter * (1 - smooth(0, 0.5, tau));
  const heading = tau < 0.5 ? start + Math.atan2(Math.sin(along - start), Math.cos(along - start)) * smooth(0, 0.5, tau) : along;
  // Bank to the sideways acceleration
  const ax = (c[0] - 2 * p[0] + a[0]) / (hdt * hdt);
  const az = (c[2] - 2 * p[2] + a[2]) / (hdt * hdt);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);
  const lateralAcc = ax * rx + az * rz;
  const bank = Math.max(-1.15, Math.min(1.15, -Math.atan(lateralAcc / G)));
  const running = tau < RUN;
  const pitch = running ? 0.28 : Math.max(-0.4, Math.min(0.5, Math.atan2(vy, speed)));
  // Beating hard on the run and the climb, then a few stiff flaps as it
  // levels between turns, gliding banked through them
  const { phase } = weave(tau);
  const level = 1 - Math.abs(Math.sin(phase));
  const cruise = 0.15 + 0.75 * smooth(0.55, 0.9, level);
  const flap = tau < RUN + CLIMB ? 1 : cruise + (1 - cruise) * (1 - smooth(RUN + CLIMB, RUN + CLIMB + 2, tau));
  return {
    position: p,
    heading,
    pitch,
    bank,
    flap,
    fold: 1 - smooth(0, 0.25, tau),
    phase: running ? 'run' : 'fly',
  };
}

export function nextGap(rand: () => number): number {
  return DURATION + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}

/** Seeded plan, for tests. */
export function testRaft(seed: number, camera: Vec3 = [20, 12, 50], forward: Vec3 = [-0.3, -0.2, -0.95]): RaftPlan {
  return planRaft(camera, forward, COUNT.high, mulberry32(seed));
}
