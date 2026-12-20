import { FLOOR_Y, terrainHeight } from './seafloorHeight';

/**
 * cuttleDisplay — a cuttlefish hovering over the sand in view of the dive
 * tour's seafloor stop.
 *
 * It patrols a slow figure-of-eight a few metres across, a little above
 * the floor, rippling its fin skirt, always facing where it goes. Now and
 * then it puts on "passing clouds", dark bands rolling forward over its
 * back, the display real cuttlefish use to startle prey into moving.
 *
 * If the camera comes close it flares: blanches, flashes a pair of dark
 * eye-spots on its mantle, raises its arms, and backs away from the lens,
 * fins rippling hard, until it is a safe distance off (never leaving its
 * patch or the sand). Then the alarm fades and it drifts back to its loop.
 *
 * The loop and the display schedule are pure in time; the retreat is a
 * tested step function the component integrates.
 */

export type Vec3 = [number, number, number];

export const MANTLE_LENGTH = 0.5;
/** Centre of its patch, and how high it hovers over the sand: high enough
 *  that the camera, which stops a few metres above the floor, can get
 *  close enough to alarm it. */
export const HOME: [number, number] = [8, 24];
export const HOVER = 2.6;
/** Figure-of-eight half-sizes, and seconds round it. */
const LOOP_X = 2.6;
const LOOP_Z = 1.6;
const LOOP_PERIOD = 70;

/** Passing clouds: one episode of this long every this many seconds. */
export const CLOUDS_EVERY = 24;
export const CLOUDS_FOR = 9;

/** Flares at this distance from the camera, backs off to SAFE. */
export const SPOOK = 4.5;
export const SAFE = 7;
export const BACK_SPEED = 0.9;
/** Never strays further than this from the patch centre. */
export const LEASH = 6;
/** Alarm rises and fades at these rates (per second). */
export const ALARM_UP = 3;
export const ALARM_DOWN = 0.18;
/** Retreat offset relaxes back toward zero at this rate when safe. */
const RETURN = 0.05;

export function floorAt(x: number, z: number): number {
  return FLOOR_Y + terrainHeight(x, z);
}

export interface CuttlePose {
  position: Vec3;
  heading: number;
}

/** Where it is on its loop at time t (no retreat). */
export function loopAt(t: number): CuttlePose {
  const w = (Math.PI * 2 * t) / LOOP_PERIOD;
  const x = HOME[0] + LOOP_X * Math.sin(w);
  const z = HOME[1] + LOOP_Z * Math.sin(2 * w);
  const vx = LOOP_X * Math.cos(w);
  const vz = 2 * LOOP_Z * Math.cos(2 * w);
  const y = floorAt(x, z) + HOVER + 0.15 * Math.sin(w * 3);
  // Head toward −Z in its own frame: heading as in the other animals
  return { position: [x, y, z], heading: Math.atan2(-vx, -vz) };
}

/** 0…1 strength of the passing-clouds display at time t, eased in/out. */
export function cloudsAt(t: number): number {
  const u = (((t % CLOUDS_EVERY) + CLOUDS_EVERY) % CLOUDS_EVERY) / CLOUDS_FOR;
  if (u >= 1) return 0;
  return Math.sin(Math.PI * u) ** 2;
}

/**
 * One step of the retreat: `offset` is how far it has been pushed off its
 * loop. While the camera is within SAFE it backs straight away from it at
 * BACK_SPEED; once clear, the offset relaxes so it drifts home. The result
 * is clamped to the leash and kept above the sand.
 */
export function retreatStep(offset: Vec3, t: number, camera: Vec3, alarm: number, dt: number): Vec3 {
  const base = loopAt(t).position;
  const p: Vec3 = [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
  const dx = p[0] - camera[0];
  const dy = p[1] - camera[1];
  const dz = p[2] - camera[2];
  const d = Math.hypot(dx, dy, dz);
  const o: Vec3 = [...offset];
  if (alarm > 0.05 && d < SAFE && d > 1e-3) {
    const k = (BACK_SPEED * dt) / Math.hypot(dx, dz, dy * 0.3);
    o[0] += dx * k;
    o[1] += dy * 0.3 * k;
    o[2] += dz * k;
  } else {
    const f = 1 - Math.exp(-RETURN * dt);
    o[0] -= o[0] * f;
    o[1] -= o[1] * f;
    o[2] -= o[2] * f;
  }
  // On its patch
  const px = base[0] + o[0] - HOME[0];
  const pz = base[2] + o[2] - HOME[1];
  const r = Math.hypot(px, pz);
  if (r > LEASH) {
    o[0] -= px * (1 - LEASH / r);
    o[2] -= pz * (1 - LEASH / r);
  }
  // Over the sand, under 3 m up
  const floor = floorAt(base[0] + o[0], base[2] + o[2]);
  const y = base[1] + o[1];
  if (y < floor + 0.6) o[1] += floor + 0.6 - y;
  if (y > floor + HOVER + 1.6) o[1] -= y - (floor + HOVER + 1.6);
  return o;
}

/** Alarm level after dt with the camera at distance d. */
export function alarmStep(alarm: number, d: number, dt: number): number {
  if (d < SPOOK) return Math.min(1, alarm + ALARM_UP * dt);
  if (d < SAFE) return alarm;
  return Math.max(0, alarm - ALARM_DOWN * dt);
}
