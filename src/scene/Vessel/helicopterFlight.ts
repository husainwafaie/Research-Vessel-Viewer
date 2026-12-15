import { DECK, MISSION_TIME, shipToWorld } from './droneMission';
import { vesselMotionAt } from './seaKeeping';

/**
 * helicopterFlight — a crew-change helicopter visiting the helideck.
 *
 * Every other drone mission (the ones that survey to starboard) a light
 * twin comes in from port while the drone is away over its survey box:
 *
 *   approach  from ~900 m out at 150 m, slowing from ~40 m/s along a
 *             straight descending line, nose swinging square to the ship
 *   hover     alongside the deck, then a slow hover-taxi across onto it
 *   landing   straight down onto the deck, riding the ship from touchdown
 *   on deck   rotors running while crew change over
 *   liftoff   straight up, then a pedal turn back toward port
 *   depart    accelerating away, climbing, back into the haze
 *
 * Its attitude comes from its own acceleration, as a rotor tilts to push
 * the aircraft: nose down to speed up, nose up to flare, banked into
 * sideways pushes. Ship-relative moves are in the ship's frame and ride
 * its heave, pitch and roll near the deck, blended out with height, as
 * the drone's do. Pure and deterministic in time; Helicopter draws it.
 */

export type Vec3 = [number, number, number];

/** One visit per two drone missions, starting with the first. */
export const CYCLE = 2 * MISSION_TIME;

/** Main rotor: radius and height of the disc above the skids. */
export const ROTOR_RADIUS = 5.5;
export const ROTOR_HEIGHT = 3.4;
/** Tail boom reach behind the rotor mast. */
export const TAIL_REACH = 6.6;

const G = 9.81;
const HOVER_CLEAR = 8;

/** Where it touches down: the skids on the deck, ship frame. */
const ON_DECK: Vec3 = [DECK[0], DECK[1], DECK[2]];
/** Over the deck, ready to set down or just lifted. */
const OVER_DECK: Vec3 = [DECK[0], DECK[1] + HOVER_CLEAR, DECK[2]];
/** Hovering alongside, off the port side, at the same height. */
const ALONGSIDE: Vec3 = [DECK[0] - 26, DECK[1] + HOVER_CLEAR, DECK[2]];
/** Where it appears and where it goes. */
const FAR_IN: Vec3 = [-880, 150, -160];
const FAR_OUT: Vec3 = [-860, 190, 260];

/** Phase start times within a cycle (seconds after the drone mission
 *  begins), chosen around the drone's timeline: it lifts off at ~28 s,
 *  is out over its box (40 m+ to starboard) from ~40 s and back over the
 *  deck at ~114 s. */
export const T = {
  appear: 8,
  alongside: 52,
  overDeck: 60,
  touchdown: 66,
  lift: 92,
  lifted: 97,
  turned: 103,
  gone: 135,
} as const;

/** Yaw that faces along +X (starboard), and along −X (port). 0 faces −Z. */
const FACE_STARBOARD = -Math.PI / 2;
const FACE_PORT = Math.PI / 2;

const smooth = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
const headingAlong = (a: Vec3, b: Vec3) => Math.atan2(-(b[0] - a[0]), -(b[2] - a[2]));
const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

export type Phase = 'away' | 'approach' | 'hover' | 'landing' | 'on-deck' | 'liftoff' | 'depart';

interface PathPoint {
  phase: Phase;
  /** Ship frame, before riding the ship. */
  position: Vec3;
  yaw: number;
  /** How much it rides the ship, 0 … 1. */
  onShip: number;
}

/** The path, `c` seconds into the cycle. */
export function pathAt(c: number): PathPoint {
  if (c < T.alongside) {
    // Slowing to a stop: full speed in, zero at the end. Before it
    // appears it is flying in along the same line at full speed, so the
    // path (and the tilt taken from it) has no kink where it shows up
    const u = (c - T.appear) / (T.alongside - T.appear);
    const k = u < 0 ? 2 * u : 1 - (1 - u) * (1 - u);
    const line = headingAlong(FAR_IN, ALONGSIDE);
    return {
      phase: c < T.appear ? 'away' : 'approach',
      position: mix(FAR_IN, ALONGSIDE, k),
      yaw: lerpAngle(line, FACE_STARBOARD, smooth(clamp01((u - 0.6) / 0.4))),
      onShip: 0,
    };
  }
  if (c < T.overDeck) {
    const u = smooth((c - T.alongside) / (T.overDeck - T.alongside));
    return { phase: 'hover', position: mix(ALONGSIDE, OVER_DECK, u), yaw: FACE_STARBOARD, onShip: u * 0.5 };
  }
  if (c < T.touchdown) {
    const u = smooth((c - T.overDeck) / (T.touchdown - T.overDeck));
    return { phase: 'landing', position: mix(OVER_DECK, ON_DECK, u), yaw: FACE_STARBOARD, onShip: 0.5 + 0.5 * u };
  }
  if (c < T.lift) {
    return { phase: 'on-deck', position: ON_DECK, yaw: FACE_STARBOARD, onShip: 1 };
  }
  if (c < T.lifted) {
    const u = smooth((c - T.lift) / (T.lifted - T.lift));
    return { phase: 'liftoff', position: mix(ON_DECK, OVER_DECK, u), yaw: FACE_STARBOARD, onShip: 1 - 0.5 * u };
  }
  if (c < T.turned) {
    // Pedal turn over the deck, to face back out to port: nose round
    // past the bridge, so the tail swings out over the bow, not into it
    const u = smooth((c - T.lifted) / (T.turned - T.lifted));
    return {
      phase: 'liftoff',
      position: OVER_DECK,
      yaw: FACE_STARBOARD - Math.PI * u,
      onShip: 0.5 * (1 - u),
    };
  }
  // Away: from rest, picking up speed, climbing out (and on at that
  // speed once out of sight)
  const u = (c - T.turned) / (T.gone - T.turned);
  const line = headingAlong(OVER_DECK, FAR_OUT);
  return {
    phase: c < T.gone ? 'depart' : 'away',
    position: mix(OVER_DECK, FAR_OUT, u <= 1 ? u * u : 2 * u - 1),
    yaw: lerpAngle(FACE_PORT, line, smooth(clamp01(u / 0.3))),
    onShip: 0,
  };
}

export interface HelicopterPose {
  phase: Phase;
  visible: boolean;
  /** World position of the skids' contact point. */
  position: Vec3;
  /** Aircraft attitude (Euler YXZ): yaw 0 faces −Z, pitch nose-up +. */
  yaw: number;
  pitch: number;
  roll: number;
  /** The ship's tilt it shares, already weighted by how much it rides it. */
  shipPitch: number;
  shipRoll: number;
}

/** Second derivative of the path by central differences. */
function accelAt(c: number): Vec3 {
  const h = 0.25;
  const a = pathAt(c - h).position;
  const b = pathAt(c).position;
  const d = pathAt(c + h).position;
  return [(a[0] - 2 * b[0] + d[0]) / (h * h), (a[1] - 2 * b[1] + d[1]) / (h * h), (a[2] - 2 * b[2] + d[2]) / (h * h)];
}

/** How far the rotor tilts the aircraft per unit of thrust it needs. */
const TILT_GAIN = 1.4;
const MAX_TILT = 0.3;
const TILT_WINDOW = 3;

export function helicopterAt(t: number): HelicopterPose {
  const c = ((t % CYCLE) + CYCLE) % CYCLE;
  const p = pathAt(c);
  if (p.phase === 'away') {
    return { phase: 'away', visible: false, position: p.position, yaw: p.yaw, pitch: 0, roll: 0, shipPitch: 0, shipRoll: 0 };
  }
  // Tilt toward the push: averaged over a few seconds, as the pilot
  // eases the cyclic, so steps in the easing don't jolt it
  let ax = 0;
  let az = 0;
  const N = 13;
  for (let i = 0; i < N; i++) {
    const a = accelAt(c + (i / (N - 1) - 0.5) * TILT_WINDOW);
    ax += a[0] / N;
    az += a[2] / N;
  }
  const fwd = ax * -Math.sin(p.yaw) + az * -Math.cos(p.yaw);
  const right = ax * Math.cos(p.yaw) + az * -Math.sin(p.yaw);
  const tilt = (a: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, Math.atan((a * TILT_GAIN) / G)));

  let position = p.position;
  if (p.onShip > 0) {
    const s = shipToWorld(p.position, t);
    position = mix(p.position, s, p.onShip);
  }
  const { pitch: vp, roll: vr } = vesselMotionAt(t);
  return {
    phase: p.phase,
    visible: true,
    position,
    yaw: p.yaw,
    pitch: -tilt(fwd),
    roll: -tilt(right),
    shipPitch: vp * p.onShip,
    shipRoll: vr * p.onShip,
  };
}
