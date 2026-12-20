import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { WHALE_LENGTH as L } from './whaleModel';

/**
 * bubbleNet — humpbacks bubble-net feeding on a shoal of herring.
 *
 * Planned from the camera, its middle 32–44 m ahead (never near the ship):
 *
 *   arrive   three humpbacks come in out of the fog from beyond the net
 *   spiral   the lead whale swims an upward-tightening spiral round the
 *            shoal, blowing a curtain of bubbles from its blowhole that
 *            rises behind it and traps the fish; the other two circle
 *            below, herding the shoal up into the closing net
 *   lunge    all three swing round to the far side, run in under the
 *            shoal toward the camera and pitch up into a vertical lunge
 *            through it side by side, bellies and gaping mouths toward the
 *            camera, bursting out through the surface with their heads
 *   leave    they fall forward, rolling a little, and swim off into the
 *            fog: the herders peel away to their sides, the lead dives
 *            on past the camera
 *
 * Each whale's choreography is laid out at plan time in two parts. Until
 * it peels off for its run in it is steered: it pursues a "carrot" along
 * its arrival and its spiral or herding circle, heading and pitch turned
 * at capped rates, so its path is smooth whatever the geometry, and is
 * stored as samples. From there a C¹ Hermite track with explicit tangents
 * takes it out round a hook, along the bottom of a J toward the camera,
 * up its lunge axis and through the fall and swim off. Its attitude
 * follows its velocity, but up the lunge is held vertical, and in the fall
 * is explicit (it sinks back tail first, so its velocity is no guide),
 * handing back to its velocity as it swims away. Bubbles and fish are pure
 * functions of time too: each bubble's spawn point and time is fixed by
 * the plan (so the GPU can rise them all), each herring's fate likewise.
 */

export type Vec3 = [number, number, number];

/** Distance of the net's middle from the camera, horizontally. */
export const NEAR = 32;
export const FAR = 44;
/** The lead whale's spiral: radius and depth at its start and end. */
const SPIRAL_R0 = 12.5;
const SPIRAL_R1 = 6.5;
const SPIRAL_Y0 = -17;
const SPIRAL_Y1 = -12;
const TURNS = 1.6;
export const SPIRAL = 26;
/** The herders' circle. */
const HERD_R = 6;
const HERD_Y = -25;
const HERD_SPEED = 2.6;
/** Arrival run length, from out of the fog. */
const ARRIVE_RUN = 85;
/** Lunge: from this depth up to a top with the body's middle here. */
const LUNGE_FROM = -28;
const LUNGE_TOP = 0;
const RISE = 7.5;
/** Side-by-side spacing of the lunge axes. */
export const LUNGE_SPACING = 4.6;

const spiralSpeed = (TURNS * Math.PI * 2 * SPIRAL_R0) / SPIRAL;
/** Seconds of the run in, matched to the spiral's starting speed. */
export const ARRIVE = ARRIVE_RUN / spiralSpeed;
export const SPIRAL_END = ARRIVE + SPIRAL;
/** The lunges start (bottom of the rise) here, and top out RISE later. */
export const LUNGE_AT = SPIRAL_END + 16;
export const PEAK_AT = LUNGE_AT + RISE;
export const DURATION = LUNGE_AT + 50;

export const FIRST_DELAY = 70;
const GAP_MIN = 240;
const GAP_MAX = 360;

/** Bubbles: emitted along the lead whale's spiral at RATE a second. */
export const BUBBLE_RATE = 280;
export const BUBBLES_FROM = ARRIVE + 1.5;
export const BUBBLES_TO = SPIRAL_END - 0.5;
export const BUBBLE_COUNT = Math.ceil((BUBBLES_TO - BUBBLES_FROM) * BUBBLE_RATE);

export const HERRING_LENGTH = 0.32;
/** Herring caught within this of a lunge axis. */
export const MOUTH_RADIUS = 2;

/** Steering: sample step, look-ahead, turn rate, speeds, acceleration. */
const DT = 0.05;
const LOOKAHEAD = 1.6;
const TURN_RATE = 0.65;
const MIN_SPEED = 1.2;
const MAX_SPEED = 6;
const ACCEL = 1.6;

interface Key {
  t: number;
  p: THREE.Vector3;
  /** Velocity there; if not given, from the neighbouring keys. */
  m?: THREE.Vector3;
}

/** A C¹ cubic Hermite track through timed keys. */
class Track {
  private readonly m: THREE.Vector3[];
  constructor(private readonly keys: Key[]) {
    const n = keys.length;
    // Three-point derivative, weighted for unevenly spaced keys
    this.m = keys.map((k, i) => {
      if (k.m) return k.m.clone();
      if (i === 0 || i === n - 1) {
        const a = keys[Math.max(0, i - 1)];
        const b = keys[Math.min(n - 1, i + 1)];
        return b.p.clone().sub(a.p).divideScalar(b.t - a.t);
      }
      const a = keys[i - 1];
      const b = keys[i + 1];
      const h0 = k.t - a.t;
      const h1 = b.t - k.t;
      const s0 = k.p.clone().sub(a.p).divideScalar(h0);
      const s1 = b.p.clone().sub(k.p).divideScalar(h1);
      return s0.multiplyScalar(h1).addScaledVector(s1, h0).divideScalar(h0 + h1);
    });
  }
  /** Position (and velocity) at time t, held at the ends' tangents. */
  at(t: number, vel?: THREE.Vector3): THREE.Vector3 {
    const k = this.keys;
    const n = k.length;
    if (t <= k[0].t) {
      vel?.copy(this.m[0]);
      return k[0].p.clone().addScaledVector(this.m[0], t - k[0].t);
    }
    if (t >= k[n - 1].t) {
      vel?.copy(this.m[n - 1]);
      return k[n - 1].p.clone().addScaledVector(this.m[n - 1], t - k[n - 1].t);
    }
    let i = 0;
    while (k[i + 1].t < t) i++;
    const a = k[i];
    const b = k[i + 1];
    const h = b.t - a.t;
    const u = (t - a.t) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    if (vel) {
      vel
        .copy(a.p)
        .multiplyScalar((6 * u2 - 6 * u) / h)
        .addScaledVector(this.m[i], 3 * u2 - 4 * u + 1)
        .addScaledVector(b.p, (-6 * u2 + 6 * u) / h)
        .addScaledVector(this.m[i + 1], 3 * u2 - 2 * u);
    }
    return a.p
      .clone()
      .multiplyScalar(2 * u3 - 3 * u2 + 1)
      .addScaledVector(this.m[i], (u3 - 2 * u2 + u) * h)
      .addScaledVector(b.p, -2 * u3 + 3 * u2)
      .addScaledVector(this.m[i + 1], (u3 - u2) * h);
  }
}

/** A whale's steered path to the top of its lunge, sampled every DT. */
interface Steered {
  pos: Float64Array;
  dir: Float64Array;
  speed: Float64Array;
}

/** Pitch limit while steered (the lunge itself is laid out apart). */
const MAX_PITCH = 0.7;

/**
 * Pursue the carrot with heading and pitch turned separately, each at most
 * TURN_RATE: so a U-turn is made level, never up and over through the
 * vertical (where "back up" is undefined and the roll would flip). Pitch
 * is held within MAX_PITCH.
 */
function steer(carrot: (t: number) => THREE.Vector3, until: number): Steered {
  const n = Math.ceil(until / DT) + 2;
  const pos = new Float64Array(n * 3);
  const dir = new Float64Array(n * 3);
  const speed = new Float64Array(n);
  const p = carrot(0);
  const d0 = carrot(0.5).sub(p);
  let yaw = Math.atan2(d0.z, d0.x);
  let pitch = Math.atan2(d0.y, Math.hypot(d0.x, d0.z));
  let v = p.distanceTo(carrot(LOOKAHEAD)) / LOOKAHEAD;
  const step = TURN_RATE * DT;
  for (let k = 0; k < n; k++) {
    const cp = Math.cos(pitch);
    const dx = cp * Math.cos(yaw);
    const dy = Math.sin(pitch);
    const dz = cp * Math.sin(yaw);
    pos.set([p.x, p.y, p.z], k * 3);
    dir.set([dx, dy, dz], k * 3);
    speed[k] = v;
    const t = k * DT;
    const c = carrot(t + LOOKAHEAD);
    const wx = c.x - p.x;
    const wy = c.y - p.y;
    const wz = c.z - p.z;
    const h = Math.hypot(wx, wz);
    const dist = Math.hypot(h, wy);
    const wantPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(wy, h)));
    pitch += Math.max(-step, Math.min(step, wantPitch - pitch));
    if (h > 1e-6) {
      const dyaw = Math.atan2(Math.sin(Math.atan2(wz, wx) - yaw), Math.cos(Math.atan2(wz, wx) - yaw));
      yaw += Math.max(-step, Math.min(step, dyaw));
    }
    const target = Math.min(MAX_SPEED, Math.max(MIN_SPEED, dist / LOOKAHEAD));
    v += Math.max(-ACCEL * DT, Math.min(ACCEL * DT, target - v));
    p.x += dx * v * DT;
    p.y += dy * v * DT;
    p.z += dz * v * DT;
  }
  return { pos, dir, speed };
}

function sampleSteered(s: Steered, t: number, pos: THREE.Vector3, dir: THREE.Vector3): number {
  const n = s.speed.length;
  const x = Math.min(Math.max(t / DT, 0), n - 1.0001);
  const k = Math.floor(x);
  const u = x - k;
  const a = k * 3;
  const b = a + 3;
  pos.set(
    s.pos[a] + (s.pos[b] - s.pos[a]) * u,
    s.pos[a + 1] + (s.pos[b + 1] - s.pos[a + 1]) * u,
    s.pos[a + 2] + (s.pos[b + 2] - s.pos[a + 2]) * u,
  );
  dir
    .set(
      s.dir[a] + (s.dir[b] - s.dir[a]) * u,
      s.dir[a + 1] + (s.dir[b + 1] - s.dir[a + 1]) * u,
      s.dir[a + 2] + (s.dir[b + 2] - s.dir[a + 2]) * u,
    )
    .normalize();
  return s.speed[k] + (s.speed[k + 1] - s.speed[k]) * u;
}

export interface Herring {
  /** Place in the ball: unit-ish offsets, and its mill phase. */
  off: Vec3;
  phase: number;
  /** Which whale swallows it (−1: none), and the scatter direction. */
  eatenBy: number;
  scatter: Vec3;
}

export interface BubbleNetPlan {
  centre: Vec3;
  /** Horizontal unit vector from the camera toward the net. */
  toward: [number, number];
  steered: Steered[];
  /** When each leaves its steered path, its top of the lunge, and its
   *  run in, lunge, fall and swim off from there. */
  leaveAt: number[];
  peakAt: number[];
  lunges: Track[];
  /** Lunge axis (x, z) of each whale, and the way its belly faces. */
  axes: [number, number][];
  belly: THREE.Vector3[];
  /** Which way each whale rolls as it falls. */
  fallRoll: number[];
  herring: Herring[];
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Clear of the ship's waterplane by a whale's length and more. */
function clearOfShip(x: number, z: number): boolean {
  const { halfBeam, halfLength } = HULL_WATERPLANE;
  const m = L + SPIRAL_R0 + 6;
  return Math.abs(x) > halfBeam + m || Math.abs(z) > halfLength + m;
}

const lerp = (a: THREE.Vector3, b: THREE.Vector3, u: number) => a.clone().lerp(b, Math.min(1, Math.max(0, u)));

export function planBubbleNet(camera: Vec3, forward: Vec3, herringCount: number, rand: () => number): BubbleNetPlan {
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
  // The net goes ahead, a little to one side or the other, but never
  // near the ship: the whales burst out through the surface
  const d0 = NEAR + rand() * (FAR - NEAR);
  const c = new THREE.Vector3();
  const side0 = rand() < 0.5 ? 1 : -1;
  search: for (const extra of [0, 12, 24, 40]) {
    for (const b of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const a = b * side0;
      const dx = fx * Math.cos(a) - fz * Math.sin(a);
      const dz = fx * Math.sin(a) + fz * Math.cos(a);
      c.set(camera[0] + dx * (d0 + extra), 0, camera[2] + dz * (d0 + extra));
      if (clearOfShip(c.x, c.z)) break search;
    }
  }
  // From here on "ahead" is toward the net as placed
  fx = c.x - camera[0];
  fz = c.z - camera[2];
  const cl = Math.hypot(fx, fz);
  fx /= cl;
  fz /= cl;
  const ahead = new THREE.Vector3(fx, 0, fz);
  const across = new THREE.Vector3(-fz, 0, fx);
  const spin = rand() < 0.5 ? 1 : -1;
  const ring = (a: number, r: number, y: number) =>
    new THREE.Vector3(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r);

  const axes: [number, number][] = [
    [c.x, c.z],
    [c.x - across.x * LUNGE_SPACING, c.z - across.z * LUNGE_SPACING],
    [c.x + across.x * LUNGE_SPACING, c.z + across.z * LUNGE_SPACING],
  ];
  // Staggered a little, as real lunges are
  const stagger = [0, 0.5 + rand() * 0.4, -(0.4 + rand() * 0.4)];

  // Lead whale: its spiral ends a little short of the far side of the
  // net, from where it swings round to start its run in. That fixes where
  // the spiral starts; it comes in tangent to it, out of the fog from
  // beyond the net (1.6 turns puts that within about 25° of straight on)
  const aFar = Math.atan2(fz, fx);
  const swing = 0.6 + rand() * 0.8;
  const aEnd = aFar - spin * swing;
  const a0 = aEnd - spin * TURNS * Math.PI * 2;
  // Tangent at a0 the way it swims
  const T0 = new THREE.Vector3(-Math.sin(a0) * spin, 0, Math.cos(a0) * spin);
  const spiralAt = (u: number) =>
    ring(
      a0 + spin * u * TURNS * Math.PI * 2,
      SPIRAL_R0 + (SPIRAL_R1 - SPIRAL_R0) * u,
      SPIRAL_Y0 + (SPIRAL_Y1 - SPIRAL_Y0) * u,
    );
  const S = spiralAt(0);
  const far0 = S.clone().addScaledVector(T0, -ARRIVE_RUN).setY(-21);
  const leadCarrot = (t: number): THREE.Vector3 => {
    if (t < ARRIVE) return lerp(far0, S, t / ARRIVE).setY(-21 + 4 * smooth(0, ARRIVE, t));
    // (and on round past its end, which it leaves on the way)
    return spiralAt((t - ARRIVE) / SPIRAL);
  };

  // Where each whale starts its run in, and the bottom of its J: the lead
  // runs in above the herders, the herders from out to the sides, so
  // their paths never cross
  const preOf = (i: number) => {
    const [x, z] = axes[i];
    const out = i === 0 ? 0 : 4 * (i === 1 ? -1 : 1);
    return new THREE.Vector3(x + fx * 20 + across.x * out, i === 0 ? -19 : -27, z + fz * 20 + across.z * out);
  };
  const footY = [LUNGE_FROM + 4, LUNGE_FROM, LUNGE_FROM];

  // The herders: in from beyond the net onto a circle under the shoal,
  // timed so each peels off where its run in starts easily. The circle
  // runs toward one side across its far point: that side's herder peels
  // off there; the other a quarter circuit before, from its own side,
  // heading away from the camera. So they keep a quarter circuit apart
  const HERD_LEAVE = LUNGE_AT - 15;
  const herd = [1, 2].map((i) => {
    const mySide = i === 1 ? -1 : 1;
    const aLeave = mySide === spin ? aFar : aFar + mySide * (Math.PI / 2);
    const herdAt = (t: number) => ring(aLeave + (spin * HERD_SPEED * (t - HERD_LEAVE)) / HERD_R, HERD_R, HERD_Y);
    // In out of the fog from beyond the net, straight in toward the
    // middle: it joins as its place on the circle comes round to the far
    // side (radial runs to places a quarter circuit apart never cross)
    let join = ARRIVE + 8;
    while (herdAt(join).sub(c).setY(0).normalize().dot(ahead) < 0.8) join -= 0.25;
    const from = herdAt(join).sub(c).setY(0).normalize();
    const far = new THREE.Vector3(c.x + from.x * 95, -30, c.z + from.z * 95);
    const carrot = (t: number): THREE.Vector3 => (t < join ? lerp(far, herdAt(join), t / join) : herdAt(t));
    return { carrot, leave: HERD_LEAVE };
  });

  const leaveAt = [SPIRAL_END, herd[0].leave, herd[1].leave];
  const carrots = [leadCarrot, herd[0].carrot, herd[1].carrot];
  const peakAt = stagger.map((s) => PEAK_AT + s);
  const steered = carrots.map((carrot, i) => steer(carrot, leaveAt[i] + 0.5));

  // Bellies the way they run in and pitch up: toward the camera. They
  // fall forward that way and veer off: the herders to their own sides,
  // the lead diving on past the camera, off to one side
  const toCamera = ahead.clone().negate();
  const belly = axes.map(() => toCamera.clone());
  const veer = (side: THREE.Vector3, beta: number) =>
    ahead.clone().multiplyScalar(-Math.cos(beta)).addScaledVector(side, Math.sin(beta)).normalize();
  const leave = [
    veer(across.clone().multiplyScalar(rand() < 0.5 ? -1 : 1), 0.45 + rand() * 0.25),
    veer(across.clone().negate(), 1.25 + rand() * 0.2),
    veer(across, 1.25 + rand() * 0.2),
  ];
  const fallRoll = [rand() < 0.5 ? -1 : 1, -1, 1];
  // From where each peels off: a hook out and round to run in toward the
  // camera along the bottom of a J, swinging up onto its axis and
  // straight up it, slowing as it bursts out; then the fall and swim off
  const lunges = steered.map((s, i) => {
    const tL = LUNGE_AT + stagger[i];
    const p0 = new THREE.Vector3();
    const d0 = new THREE.Vector3();
    const v0 = sampleSteered(s, leaveAt[i], p0, d0);
    const [x, z] = axes[i];
    const pre = preOf(i);
    // Through the start of the run in turning from its heading toward the
    // camera, the short way round (or, heading straight away, toward the
    // run's side)
    const h = d0.clone().setY(0).normalize();
    let turn = h.clone().add(toCamera);
    if (turn.lengthSq() < 0.05) turn = across.clone().multiplyScalar(Math.sign(pre.clone().sub(p0).dot(across)) || 1);
    turn.normalize().multiplyScalar(4);
    const foot = new THREE.Vector3(x + fx * 2.5, footY[i], z + fz * 2.5);
    const top = new THREE.Vector3(x, LUNGE_TOP, z);
    const out = leave[i];
    const at = (dt: number, dy: number, o: number): Key => ({
      t: peakAt[i] + dt,
      p: new THREE.Vector3(top.x + out.x * o, top.y + dy, top.z + out.z * o),
    });
    return new Track([
      { t: leaveAt[i], p: p0, m: d0.clone().multiplyScalar(v0) },
      { t: tL - 6.5, p: pre, m: turn },
      { t: tL, p: foot, m: toCamera.clone().multiplyScalar(3.5) },
      { t: tL + 2.6, p: new THREE.Vector3(x, footY[i] + 7, z), m: new THREE.Vector3(0, 5.2, 0) },
      { t: peakAt[i], p: top, m: new THREE.Vector3(0, 0.7, 0) },
      at(0.8, -0.05, 0.1),
      at(1.6, -1.6, 0.7),
      at(3.5, -5.2, 3),
      at(6.5, -10, 9),
      at(12.5, -16.5, 22),
      at(DURATION - PEAK_AT + 2, -24, 140),
    ]);
  });

  // Herring: a ball; those close to a lunge axis are swallowed
  const r = mulberry32(Math.floor(rand() * 1e9));
  const herring: Herring[] = [];
  for (let k = 0; k < herringCount; k++) {
    let x = 0;
    let y = 0;
    let z = 0;
    do {
      x = r() * 2 - 1;
      y = r() * 2 - 1;
      z = r() * 2 - 1;
    } while (x * x + y * y + z * z > 1);
    herring.push({ off: [x, y * 0.7, z], phase: r() * Math.PI * 2, eatenBy: -1, scatter: [0, 0, 0] });
  }
  const plan: BubbleNetPlan = {
    centre: [c.x, 0, c.z],
    toward: [fx, fz],
    steered,
    leaveAt,
    peakAt,
    lunges,
    axes,
    belly,
    fallRoll,
    herring,
  };
  for (const f of herring) {
    const p = ballPlace(plan, f, LUNGE_AT + 4);
    let best = -1;
    let bestD = MOUTH_RADIUS;
    axes.forEach(([x, z], i) => {
      const dd = Math.hypot(p[0] - x, p[2] - z);
      if (dd < bestD) {
        bestD = dd;
        best = i;
      }
    });
    f.eatenBy = best;
    const out = Math.atan2(p[2] - c.z, p[0] - c.x) + (r() - 0.5) * 0.8;
    f.scatter = [Math.cos(out), -0.25 - r() * 0.3, Math.sin(out)];
  }
  return plan;
}

/** Ball centre and radius at t: rising and tightening as the net closes. */
export function ballAt(plan: BubbleNetPlan, t: number): { centre: Vec3; radius: number } {
  const u = smooth(ARRIVE, SPIRAL_END + 4, t);
  return {
    centre: [plan.centre[0], -15 + 9 * u, plan.centre[2]],
    radius: 5 - 1.8 * u,
  };
}

function ballPlace(plan: BubbleNetPlan, f: Herring, t: number): Vec3 {
  const { centre, radius } = ballAt(plan, t);
  // Milling: each fish round the ball's vertical axis, all one way
  const a = f.phase + t * 0.35;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const [x, y, z] = f.off;
  return [
    centre[0] + (x * ca - z * sa) * radius,
    centre[1] + y * radius + 0.3 * Math.sin(t * 0.9 + f.phase),
    centre[2] + (x * sa + z * ca) * radius,
  ];
}

export interface HerringPose {
  position: Vec3;
  /** Direction it faces (unit). */
  facing: Vec3;
  visible: boolean;
  fade: number;
}

/** When the scatter starts: the fish sense the whales rising. */
const SCATTER_AT = LUNGE_AT + 3;
const SCATTER_SPEED = 3;

/** `heads`: the whales' heads at t, if the caller already has them. */
export function herringAt(plan: BubbleNetPlan, f: Herring, t: number, heads?: Vec3[]): HerringPose {
  const fade = smooth(0, 4, t) * (1 - smooth(DURATION - 8, DURATION - 1, t));
  const base = ballPlace(plan, f, t);
  const ahead = ballPlace(plan, f, t + 0.1);
  if (f.eatenBy >= 0) {
    const head = heads ? heads[f.eatenBy] : whaleHeadAt(plan, f.eatenBy, t);
    // Swallowed when the mouth comes up past it
    const gone = t > SCATTER_AT && head[1] > base[1] - 0.5;
    return { position: base, facing: dir(base, ahead), visible: !gone && fade > 0, fade };
  }
  const s = Math.max(0, t - SCATTER_AT);
  // Burst away, slowing, then swimming off and down
  const k = SCATTER_SPEED * (s < 3 ? s - (s * s) / 6 : 1.5 + 0.35 * (s - 3));
  const p: Vec3 = [base[0] + f.scatter[0] * k, base[1] + f.scatter[1] * k, base[2] + f.scatter[2] * k];
  if (p[1] > -1) p[1] = -1;
  const mill = dir(base, ahead);
  const flee = smooth(SCATTER_AT, SCATTER_AT + 0.8, t);
  const sc = normalize([...f.scatter] as Vec3);
  const face = normalize([
    sc[0] * flee + mill[0] * (1 - flee),
    sc[1] * flee + mill[1] * (1 - flee),
    sc[2] * flee + mill[2] * (1 - flee),
  ]);
  return { position: p, facing: face, visible: fade > 0, fade };
}

function dir(a: Vec3, b: Vec3): Vec3 {
  return normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
}
function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export interface WhalePose {
  position: Vec3;
  quaternion: [number, number, number, number];
  /** 0 closed … 1 fully agape, throat ballooned. */
  gape: number;
  /** Fluke stroke strength. */
  stroke: number;
}

const _p = new THREE.Vector3();
const _f = new THREE.Vector3();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _x = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

function frame(forward: THREE.Vector3, ref: THREE.Vector3): THREE.Quaternion {
  // Model: head toward −Z, back toward +Y
  const z = forward.clone().normalize().negate();
  _x.crossVectors(ref, z).normalize();
  _up.crossVectors(z, _x).normalize();
  _m.makeBasis(_x, _up, z);
  return new THREE.Quaternion().setFromRotationMatrix(_m);
}

/** Back up, except climbing near vertical (the lunge), where it faces
 *  away from the belly. Climbing only: diving, the two references would
 *  disagree and roll it half over. */
function swimFrame(forward: THREE.Vector3, back: THREE.Vector3): THREE.Quaternion {
  const steep = smooth(0.7, 0.95, forward.y);
  const ref = UP.clone().multiplyScalar(1 - steep).addScaledVector(back, steep).normalize();
  return frame(forward, ref);
}

export function whaleAt(plan: BubbleNetPlan, i: number, t: number): WhalePose {
  const back = plan.belly[i].clone().negate();
  const peak = plan.peakAt[i];
  const tL = peak - RISE;
  let q: THREE.Quaternion;
  let speed: number;
  if (t < plan.leaveAt[i]) {
    speed = sampleSteered(plan.steered[i], t, _p, _f);
    q = swimFrame(_f, back);
  } else {
    _p.copy(plan.lunges[i].at(t, _v));
    speed = _v.length();
    q = swimFrame(_f.copy(_v).normalize(), back);
  }
  if (t >= tL && t < peak) {
    // Up onto the axis along its path, then held exactly vertical
    _f.copy(_v).normalize();
    q = swimFrame(_f, back).slerp(frame(UP, back), smooth(tL + 1.2, tL + 3.4, t));
  } else if (t >= peak) {
    // Falls forward onto its belly, rolling a little to one side, to lie
    // level; then swims off along its path
    const u = smooth(peak, peak + 5, t);
    const th = (Math.PI / 2) * u;
    const belly = plan.belly[i];
    const fwd = UP.clone().multiplyScalar(Math.cos(th)).addScaledVector(belly, Math.sin(th));
    const up = back.clone().multiplyScalar(Math.cos(th)).addScaledVector(UP, Math.sin(th));
    q = frame(fwd, up).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), plan.fallRoll[i] * 0.6 * Math.sin(Math.PI * u)),
    );
    if (_v.lengthSq() > 1e-6) q.slerp(swimFrame(_v.clone().normalize(), back), smooth(peak + 4, peak + 9, t));
  }
  const gape = smooth(tL + 3, tL + 5.6, t) * (1 - smooth(peak + 0.6, peak + 4, t));
  return {
    position: [_p.x, _p.y, _p.z],
    quaternion: [q.x, q.y, q.z, q.w],
    gape,
    stroke: Math.min(1, speed / 4) * (1 - 0.7 * gape),
  };
}

/** A point given in the whale's own frame (head toward −Z), in the world. */
export function whalePoint(pose: WhalePose, local: Vec3): Vec3 {
  const v = new THREE.Vector3(...local).applyQuaternion(new THREE.Quaternion(...pose.quaternion));
  return [pose.position[0] + v.x, pose.position[1] + v.y, pose.position[2] + v.z];
}

export function whaleHeadAt(plan: BubbleNetPlan, i: number, t: number): Vec3 {
  return whalePoint(whaleAt(plan, i, t), [0, 0, -L / 2]);
}

/** The lead whale's blowhole, while it blows its net, else null. */
export function emitterAt(plan: BubbleNetPlan, t: number): Vec3 | null {
  if (t < BUBBLES_FROM || t > BUBBLES_TO) return null;
  return whalePoint(whaleAt(plan, 0, t), [0, L * 0.06, -L * 0.3]);
}

export interface Bubble {
  spawn: Vec3;
  /** Seconds into the plan it is let go. */
  born: number;
  /** Rise speed at release, and its own wobble phase and size. */
  rise: number;
  seed: number;
  size: number;
}

/** Every bubble of the net, fixed by the plan. */
export function netBubbles(plan: BubbleNetPlan, seed = 9): Bubble[] {
  const r = mulberry32(seed);
  const out: Bubble[] = [];
  for (let k = 0; k < BUBBLE_COUNT; k++) {
    const born = BUBBLES_FROM + k / BUBBLE_RATE;
    const e = emitterAt(plan, born);
    if (!e) continue;
    out.push({
      spawn: [e[0] + (r() - 0.5) * 1.8, e[1] + (r() - 0.5) * 0.8, e[2] + (r() - 0.5) * 1.8],
      born,
      rise: 0.4 + r() * 0.65,
      seed: r() * 100,
      // Mostly a mist of fine bubbles, a few big ones wobbling up among them
      size: r() < 0.85 ? 0.015 + r() * 0.03 : 0.06 + r() ** 2 * 0.13,
    });
  }
  return out;
}

/** Rise acceleration as bubbles grow toward the surface (m/s²). */
export const BUBBLE_ACCEL = 0.035;

/** A bubble's position at t (mirrored in the bubbles' vertex shader). */
export function bubbleAt(b: Bubble, t: number): Vec3 | null {
  const age = t - b.born;
  if (age < 0) return null;
  const y = b.spawn[1] + b.rise * age + 0.5 * BUBBLE_ACCEL * age * age;
  if (y > 0) return null;
  return [
    b.spawn[0] + 0.12 * Math.sin(age * 3.1 + b.seed),
    y,
    b.spawn[2] + 0.12 * Math.cos(age * 2.7 + b.seed),
  ];
}

/**
 * When a bubble reaches the surface (seconds into the plan), the root of
 * y(age) = 0 — mirrored in the surface fizz's vertex shader. From above,
 * the ring of the net shows as these arrive: white water boiling up in a
 * circle a few seconds before the whales come up through it.
 */
export function surfacingTime(b: Bubble): number {
  const a = 0.5 * BUBBLE_ACCEL;
  const age = (-b.rise + Math.sqrt(b.rise * b.rise - 4 * a * b.spawn[1])) / (2 * a);
  return b.born + age;
}

/** How long a surfaced bubble's fizz lasts, seconds. */
export const FIZZ_LIFE = 16;

export function nextGap(rand: () => number): number {
  return GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
