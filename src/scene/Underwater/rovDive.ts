import { FLOOR_CLAMP_Y } from './seafloorHeight';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { DEPTH_SCALE } from './depthScale';

/**
 * rovDive — the scripted dive of the vessel's work-class ROV: lowered over
 * the port side by the launch-and-recovery system (LARS) beside the ROV
 * hangar, flown down to the bottom, run along the seafloor with its lamps
 * on, then flown back up and recovered.
 *
 * As with the sonar survey, the whole dive is a pure function of seconds
 * since launch, so the vehicle, its tether, its lamps and the camera that
 * follows it agree frame-exactly, and recorded clips repeat.
 */

export type Vec3 = [number, number, number];

/** LARS sheave: over the port rail beside the ROV hangar (world units). */
export const LARS_TIP: Vec3 = [-(HULL_WATERPLANE.halfBeam + 2), 8.5, 13];

/** Cradle position, hanging just under the sheave. */
const DECK: Vec3 = [LARS_TIP[0], LARS_TIP[1] - 1.6, LARS_TIP[2]];
/** Just through the surface, still under the sheave. */
const SPLASH: Vec3 = [LARS_TIP[0], -2.5, LARS_TIP[2]];

/** Flying height on the bottom: above every dune crest, lamps on the sand. */
export const SURVEY_ALTITUDE_Y = FLOOR_CLAMP_Y + 1.5;

/** The bottom run: off the port quarter, out and forward across the dunes. */
const BOTTOM_START: Vec3 = [-26, SURVEY_ALTITUDE_Y, 6];
const BOTTOM_MID: Vec3 = [-44, SURVEY_ALTITUDE_Y, -8];
const BOTTOM_END: Vec3 = [-36, SURVEY_ALTITUDE_Y, -34];

/** Phases, in seconds. */
export const LOWER = 5;
export const DESCEND = 14;
export const BOTTOM = 16;
export const ASCEND = 12;
export const RECOVER = 4;
export const DIVE_DURATION = LOWER + DESCEND + BOTTOM + ASCEND + RECOVER;

export type DivePhase = 'idle' | 'lowering' | 'descending' | 'on bottom' | 'ascending' | 'recovering';

export interface RovPose {
  phase: DivePhase;
  position: Vec3;
  /** Yaw about +Y, radians; 0 faces −Z (the bow's direction). */
  heading: number;
  /** Lamps lit: only once the vehicle is under water. */
  lampsOn: boolean;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** Quadratic Bézier through a control point — a smooth bottom track. */
const bezier3 = (a: Vec3, c: Vec3, b: Vec3, t: number): Vec3 =>
  lerp3(lerp3(a, c, t), lerp3(c, b, t), t);

/** Heading that faces along a horizontal direction (dx, dz). */
export const headingAlong = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

const BOTTOM_HEADING_IN = headingAlong(BOTTOM_MID[0] - BOTTOM_START[0], BOTTOM_MID[2] - BOTTOM_START[2]);
const BOTTOM_HEADING_OUT = headingAlong(BOTTOM_END[0] - BOTTOM_MID[0], BOTTOM_END[2] - BOTTOM_MID[2]);
/** Facing the hull on the way up, as a pilot flies home to the cage. */
const HOME_HEADING = headingAlong(SPLASH[0] - BOTTOM_END[0], SPLASH[2] - BOTTOM_END[2]);

const lerpAngle = (a: number, b: number, t: number): number => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
};

const IDLE: RovPose = { phase: 'idle', position: DECK, heading: 0, lampsOn: false };

export function rovPoseAt(elapsed: number): RovPose {
  if (!(elapsed >= 0) || elapsed >= DIVE_DURATION) return IDLE;
  let t = elapsed;

  if (t < LOWER) {
    // Swung out and paid out on the umbilical, facing outboard
    return { phase: 'lowering', position: lerp3(DECK, SPLASH, smooth(t / LOWER)), heading: Math.PI / 2, lampsOn: false };
  }
  t -= LOWER;

  if (t < DESCEND) {
    const u = smooth(t / DESCEND);
    // Turning from outboard to the bottom run's line on the way down
    const position = lerp3(SPLASH, BOTTOM_START, u);
    return { phase: 'descending', position, heading: lerpAngle(Math.PI / 2, BOTTOM_HEADING_IN, u), lampsOn: true };
  }
  t -= DESCEND;

  if (t < BOTTOM) {
    const u = smooth(t / BOTTOM);
    return {
      phase: 'on bottom',
      position: bezier3(BOTTOM_START, BOTTOM_MID, BOTTOM_END, u),
      heading: lerpAngle(BOTTOM_HEADING_IN, BOTTOM_HEADING_OUT, u),
      lampsOn: true,
    };
  }
  t -= BOTTOM;

  if (t < ASCEND) {
    const u = smooth(t / ASCEND);
    const turn = smooth(Math.min(t / 3, 1));
    return {
      phase: 'ascending',
      position: lerp3(BOTTOM_END, SPLASH, u),
      heading: lerpAngle(BOTTOM_HEADING_OUT, HOME_HEADING, turn),
      lampsOn: true,
    };
  }
  t -= ASCEND;

  return {
    phase: 'recovering',
    position: lerp3(SPLASH, DECK, smooth(t / RECOVER)),
    heading: HOME_HEADING,
    lampsOn: false,
  };
}

/**
 * Points along the umbilical from the LARS sheave to the vehicle: a
 * quadratic curve bellied by the current (toward +x) and sagging with the
 * length paid out, so a long tether trails rather than hanging rigid.
 */
export function tetherPoints(rovTop: Vec3, count: number): Vec3[] {
  const dx = rovTop[0] - LARS_TIP[0];
  const dy = rovTop[1] - LARS_TIP[1];
  const dz = rovTop[2] - LARS_TIP[2];
  const length = Math.hypot(dx, dy, dz);
  const belly = Math.min(length * 0.18, 12);
  const control: Vec3 = [
    LARS_TIP[0] + dx * 0.5 + belly * 0.7,
    LARS_TIP[1] + dy * 0.5 - belly * 0.3,
    LARS_TIP[2] + dz * 0.5,
  ];
  const points: Vec3[] = [];
  for (let i = 0; i < count; i++) points.push(bezier3(LARS_TIP, control, rovTop, i / (count - 1)));
  return points;
}

/** Readout text for the operation chip. */
export function diveStatusAt(elapsed: number): { phase: string; progress: number } {
  const progress = Math.min(Math.max(elapsed / DIVE_DURATION, 0), 1);
  const pose = rovPoseAt(elapsed);
  const depth = `${Math.round(Math.max(0, -pose.position[1]) * DEPTH_SCALE)} m`;
  const labels: Record<DivePhase, string> = {
    idle: 'On deck',
    lowering: 'Launching over the side',
    descending: `Descending · ${depth}`,
    'on bottom': `On bottom · ${depth}`,
    ascending: `Ascending · ${depth}`,
    recovering: 'Recovering to deck',
  };
  return { phase: labels[pose.phase], progress };
}
