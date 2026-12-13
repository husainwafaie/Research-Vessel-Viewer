import { vesselMotionAt } from './seaKeeping';

/**
 * droneMission — the ship's survey drone, flying an aerial photo survey.
 *
 * A repeating mission, the same every cycle except that it alternates
 * between surveying off the starboard and the port side:
 *
 *   parked    on the helideck, rotors still
 *   spin-up   rotors winding up
 *   takeoff   straight up, clear of the mast
 *   transit   out to the survey box, turning to face each leg first
 *   survey    a lawnmower pattern of parallel legs over the sea
 *   return    back over the helideck
 *   landing   straight down onto the deck
 *   spin-down
 *
 * Moves are straight lines with eased speed, stopping at each waypoint;
 * the drone hovers to turn before setting off, as survey drones do. On the
 * deck it rides the ship's heave, pitch and roll; that blends out through
 * the takeoff climb and back in through the landing descent, so there is
 * no jump either way.
 *
 * Pure and deterministic in time, so testable; SurveyDrone draws it.
 */

export type Vec3 = [number, number, number];

/** The helideck's centre, in the ship's frame (midship at the waterline):
 *  the deck surface, as measured by a ray cast down onto the model. */
export const DECK: Vec3 = [0, 10.0, -23.88];
/** Model scale: a heavy-lift survey drone, ~2.2 m across the rotors. */
export const DRONE_SCALE = 1.8;
/** The skids stand this far below the drone's centre. */
export const SKID_HEIGHT = 0.325 * DRONE_SCALE;
/** Flying height: clear of the mast top (25.2), below the gulls (31+). */
export const CRUISE_Y = 28;

export const TRANSIT_SPEED = 10;
export const SURVEY_SPEED = 7;
export const CLIMB_SPEED = 3;
export const TURN_RATE = 1.6; // rad/s while hovering

/** The survey box: legs along Z, stepping outward from the ship. */
export const BOX_NEAR = 45;
export const LEGS = 4;
export const LEG_SPACING = 16;
export const LEG_Z: [number, number] = [-55, 45];

export const PARKED = 25;
export const SPIN_UP = 2.5;
export const SPIN_DOWN = 3;

export type Phase =
  | 'parked'
  | 'spin-up'
  | 'takeoff'
  | 'transit'
  | 'survey'
  | 'return'
  | 'landing'
  | 'spin-down';

interface Segment {
  phase: Phase;
  duration: number;
  from: Vec3;
  to: Vec3;
  /** Heading at the start and end (0 faces −Z). */
  yawFrom: number;
  yawTo: number;
  /** Ship-following weight at the start and end. */
  shipFrom: number;
  shipTo: number;
  /** Rotor speed at the start and end, 0 … 1. */
  rotorFrom: number;
  rotorTo: number;
}

const restOnDeck = (): Vec3 => [DECK[0], DECK[1] + SKID_HEIGHT, DECK[2]];

/** Yaw that faces from a toward b. */
function headingTo(a: Vec3, b: Vec3): number {
  return Math.atan2(-(b[0] - a[0]), -(b[2] - a[2]));
}

/** Shortest signed angle from a to b. */
function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** An eased straight move: peak speed 1.5× average (smoothstep). */
function moveTime(a: Vec3, b: Vec3, speed: number): number {
  return Math.max(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / speed, 0.5);
}

/** The waypoints of one mission, off the side `side` (+1 starboard, −1 port). */
export function surveyWaypoints(side: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < LEGS; i++) {
    const x = side * (BOX_NEAR + i * LEG_SPACING);
    const [z0, z1] = i % 2 === 0 ? LEG_Z : [LEG_Z[1], LEG_Z[0]];
    pts.push([x, CRUISE_Y, z0], [x, CRUISE_Y, z1]);
  }
  return pts;
}

/** Build one mission's segments. */
export function buildMission(side: number): Segment[] {
  const segs: Segment[] = [];
  const deck = restOnDeck();
  const above: Vec3 = [deck[0], CRUISE_Y, deck[2]];
  let yaw = 0;
  let at = deck;

  const push = (s: Omit<Segment, 'from' | 'yawFrom'> & { from?: Vec3; yawFrom?: number }) => {
    const seg = { ...s, from: s.from ?? at, yawFrom: s.yawFrom ?? yaw } as Segment;
    segs.push(seg);
    at = seg.to;
    yaw = seg.yawTo;
  };
  const turnTo = (target: number, phase: Phase) => {
    const d = angleDelta(yaw, target);
    if (Math.abs(d) < 1e-3) return;
    push({
      phase,
      duration: Math.abs(d) / TURN_RATE + 0.4,
      to: at,
      yawTo: yaw + d,
      shipFrom: 0,
      shipTo: 0,
      rotorFrom: 1,
      rotorTo: 1,
    });
  };
  const fly = (to: Vec3, speed: number, phase: Phase) => {
    turnTo(headingTo(at, to), phase);
    push({
      phase,
      duration: moveTime(at, to, speed),
      to,
      yawTo: yaw,
      shipFrom: 0,
      shipTo: 0,
      rotorFrom: 1,
      rotorTo: 1,
    });
  };

  push({ phase: 'parked', duration: PARKED, to: deck, yawTo: 0, shipFrom: 1, shipTo: 1, rotorFrom: 0, rotorTo: 0 });
  push({ phase: 'spin-up', duration: SPIN_UP, to: deck, yawTo: 0, shipFrom: 1, shipTo: 1, rotorFrom: 0, rotorTo: 1 });
  push({
    phase: 'takeoff',
    duration: moveTime(deck, above, CLIMB_SPEED),
    to: above,
    yawTo: 0,
    shipFrom: 1,
    shipTo: 0,
    rotorFrom: 1,
    rotorTo: 1,
  });
  const legs = surveyWaypoints(side);
  fly(legs[0], TRANSIT_SPEED, 'transit');
  for (let i = 1; i < legs.length; i++) fly(legs[i], SURVEY_SPEED, 'survey');
  fly(above, TRANSIT_SPEED, 'return');
  turnTo(0, 'return'); // square to the deck before setting down
  push({
    phase: 'landing',
    duration: moveTime(above, deck, CLIMB_SPEED * 0.8),
    to: deck,
    yawTo: yaw,
    shipFrom: 0,
    shipTo: 1,
    rotorFrom: 1,
    rotorTo: 1,
  });
  push({ phase: 'spin-down', duration: SPIN_DOWN, to: deck, yawTo: yaw, shipFrom: 1, shipTo: 1, rotorFrom: 1, rotorTo: 0 });
  return segs;
}

const MISSIONS = [buildMission(1), buildMission(-1)];
const durationOf = (m: Segment[]) => m.reduce((s, g) => s + g.duration, 0);
/** One full mission's length, seconds (both sides are mirror images). */
export const MISSION_TIME = durationOf(MISSIONS[0]);

const smooth = (u: number) => u * u * (3 - 2 * u);

/** Ship's frame → world, with the ship's pose at time t. */
export function shipToWorld(p: Vec3, t: number): Vec3 {
  const { heave, pitch, roll } = vesselMotionAt(t);
  // As VesselMotion: rotation.x = pitch, rotation.z = roll, Euler 'XYZ'
  // (applied to a point: Rz first, then Rx), then the heave
  const cz = Math.cos(roll);
  const sz = Math.sin(roll);
  const x1 = p[0] * cz - p[1] * sz;
  const y1 = p[0] * sz + p[1] * cz;
  const z1 = p[2];
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  return [x1, y1 * cx - z1 * sx + heave, y1 * sx + z1 * cx];
}

export interface DronePose {
  phase: Phase;
  position: Vec3;
  yaw: number;
  /** 0 = rotors stopped, 1 = flying speed. */
  rotor: number;
  /** How much the drone is riding the ship (1 = sitting on deck). */
  onShip: number;
}

export function droneAt(t: number): DronePose {
  const k = Math.floor(t / MISSION_TIME);
  const mission = MISSIONS[((k % 2) + 2) % 2];
  let c = t - k * MISSION_TIME;
  let seg = mission[mission.length - 1];
  for (const s of mission) {
    if (c < s.duration) {
      seg = s;
      break;
    }
    c -= s.duration;
  }
  const u = Math.min(Math.max(c / seg.duration, 0), 1);
  const e = smooth(u);
  const p: Vec3 = [
    seg.from[0] + (seg.to[0] - seg.from[0]) * e,
    seg.from[1] + (seg.to[1] - seg.from[1]) * e,
    seg.from[2] + (seg.to[2] - seg.from[2]) * e,
  ];
  const ship = seg.shipFrom + (seg.shipTo - seg.shipFrom) * e;
  let position = p;
  if (ship > 0) {
    // Ride the ship: the same point in the ship's frame, blended in
    const s = shipToWorld(p, t);
    position = [p[0] + (s[0] - p[0]) * ship, p[1] + (s[1] - p[1]) * ship, p[2] + (s[2] - p[2]) * ship];
  }
  return {
    phase: seg.phase,
    position,
    yaw: seg.yawFrom + (seg.yawTo - seg.yawFrom) * e,
    rotor: seg.rotorFrom + (seg.rotorTo - seg.rotorFrom) * u,
    onShip: ship,
  };
}
