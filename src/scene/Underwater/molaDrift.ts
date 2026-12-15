/**
 * molaDrift — an ocean sunfish (Mola mola) drifting round the ship.
 *
 * It wanders a wide loop outside the turtles', and runs through a routine:
 * cruising upright a few metres down; rising until its tall dorsal fin
 * breaks the surface and flops from side to side (the "shark fin" people
 * mistake it for); rolling onto its side to bask flat at the surface,
 * barely moving, as sunfish do to warm up after deep dives; then righting
 * itself and going back down.
 *
 * Each stage eases height and roll with a smoothstep, and its speed ramps
 * linearly from the last stage's, so position, height, roll and speed are
 * all continuous; distance along the loop is the exact integral of that
 * speed. Heights are relative to the sea surface (the caller blends in the
 * swell near the top). Pure and deterministic in time; Sunfish draws it.
 */

export type Vec3 = [number, number, number];

/** Snout to the clavus (the truncated tail); fins add height, not length. */
export const MOLA_LENGTH = 2.2;
/** Dorsal fin tip above the body centre, and the half-thickness lying
 *  on its side (ratios of the model). */
export const FIN_TOP = MOLA_LENGTH * 0.95;
export const HALF_THICKNESS = MOLA_LENGTH * 0.16;

/** The loop: outside the turtles' ellipses and well clear of the hull. */
export const RX = 32;
export const RZ = 56;

/** Body-centre heights relative to the surface. */
export const DEEP_Y = -5.5;
/** Just low enough that the dorsal's top third stands clear of the water. */
export const FIN_Y = FIN_TOP * -0.68;
/** Lying on its side, the upper flank awash. */
export const BASK_Y = -HALF_THICKNESS * 0.45;
/** Roll lying on its side (nearly flat). */
export const BASK_ROLL = 1.38;

export const MAX_PITCH = 0.35;

export const CRUISE_SPEED = 0.6;
export const FIN_SPEED = 0.45;
export const BASK_SPEED = 0.1;

export type Stage = 'deep' | 'rise' | 'finning' | 'roll' | 'bask' | 'right' | 'descend';

interface StageDef {
  stage: Stage;
  duration: number;
  y: [number, number];
  roll: [number, number];
  speed: [number, number];
  /** How hard the fins scull, 0..1, at the stage's end. */
  scull: number;
}

export const STAGES: StageDef[] = [
  { stage: 'deep', duration: 30, y: [DEEP_Y, DEEP_Y], roll: [0, 0], speed: [CRUISE_SPEED, CRUISE_SPEED], scull: 0.8 },
  { stage: 'rise', duration: 9, y: [DEEP_Y, FIN_Y], roll: [0, 0], speed: [CRUISE_SPEED, FIN_SPEED], scull: 0.9 },
  { stage: 'finning', duration: 20, y: [FIN_Y, FIN_Y], roll: [0, 0], speed: [FIN_SPEED, FIN_SPEED], scull: 1 },
  { stage: 'roll', duration: 5, y: [FIN_Y, BASK_Y], roll: [0, BASK_ROLL], speed: [FIN_SPEED, BASK_SPEED], scull: 0.2 },
  { stage: 'bask', duration: 18, y: [BASK_Y, BASK_Y], roll: [BASK_ROLL, BASK_ROLL], speed: [BASK_SPEED, BASK_SPEED], scull: 0.15 },
  { stage: 'right', duration: 5, y: [BASK_Y, FIN_Y], roll: [BASK_ROLL, 0], speed: [BASK_SPEED, FIN_SPEED], scull: 0.7 },
  { stage: 'descend', duration: 9, y: [FIN_Y, DEEP_Y], roll: [0, 0], speed: [FIN_SPEED, CRUISE_SPEED], scull: 0.9 },
];

export const CYCLE = STAGES.reduce((s, d) => s + d.duration, 0);
const CYCLE_DISTANCE = STAGES.reduce((s, d) => s + (d.duration * (d.speed[0] + d.speed[1])) / 2, 0);

/** Offset so the first rise comes ~15 s after the page loads. */
const START = 15;

const smooth = (u: number) => u * u * (3 - 2 * u);
const dsmooth = (u: number) => 6 * u * (1 - u);

export interface MolaState {
  stage: Stage;
  /** Height relative to the surface, and its rate. */
  y: number;
  vy: number;
  roll: number;
  speed: number;
  /** Distance travelled along the loop. */
  distance: number;
  /** Fin sculling effort, 0..1. */
  scull: number;
}

export function molaStateAt(t: number): MolaState {
  const shifted = t - START + STAGES[0].duration;
  const cycles = Math.floor(shifted / CYCLE);
  let c = shifted - cycles * CYCLE;
  let distance = cycles * CYCLE_DISTANCE;
  let prevScull = STAGES[STAGES.length - 1].scull;
  for (const d of STAGES) {
    if (c < d.duration) {
      const u = c / d.duration;
      const s = smooth(u);
      const [v0, v1] = d.speed;
      return {
        stage: d.stage,
        y: d.y[0] + (d.y[1] - d.y[0]) * s,
        vy: ((d.y[1] - d.y[0]) * dsmooth(u)) / d.duration,
        roll: d.roll[0] + (d.roll[1] - d.roll[0]) * s,
        speed: v0 + (v1 - v0) * u,
        distance: distance + d.duration * (v0 * u + ((v1 - v0) * u * u) / 2),
        scull: prevScull + (d.scull - prevScull) * s,
      };
    }
    c -= d.duration;
    distance += (d.duration * (d.speed[0] + d.speed[1])) / 2;
    prevScull = d.scull;
  }
  // Floating-point edge at the very end of a cycle
  return molaStateAt(t + 1e-6);
}

/** Ramanujan's perimeter, for an angle that moves at constant speed. */
const PERIMETER = Math.PI * (3 * (RX + RZ) - Math.sqrt((3 * RX + RZ) * (RX + 3 * RZ)));
const PHASE = 0.9;

export interface MolaPose {
  /** y relative to the sea surface. */
  position: Vec3;
  /** Yaw about +Y; 0 faces −Z. Euler order YXZ. */
  yaw: number;
  pitch: number;
  roll: number;
  stage: Stage;
  speed: number;
  scull: number;
}

export function molaPoseAt(t: number): MolaPose {
  const st = molaStateAt(t);
  const th = PHASE + (st.distance / PERIMETER) * Math.PI * 2;
  const x = RX * Math.cos(th);
  const z = RZ * Math.sin(th);
  const vx = -RX * Math.sin(th);
  const vz = RZ * Math.cos(th);
  return {
    position: [x, st.y, z],
    yaw: Math.atan2(-vx, -vz),
    // Nose up a little to climb, never steeply: at basking speed the climb
    // rate over speed would stand it on its tail while it rolls
    pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(st.vy, Math.max(st.speed, CRUISE_SPEED)))),
    roll: st.roll,
    stage: st.stage,
    speed: st.speed,
    scull: st.scull,
  };
}
