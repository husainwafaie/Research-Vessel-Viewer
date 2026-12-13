import { waveHeight } from '../Environment/oceanWaves';
import { vesselMotionAt, type VesselPose } from './seaKeeping';

/**
 * hullWaterplane — where the hull meets the sea, shared by the foam band
 * (ocean shader) and the bow spray (particles).
 *
 * The waterplane outline is a superellipse |x/A|^P + |z/B|^P = 1: boxy
 * amidships, tapering toward bow (−Z) and stern — a closer fit to a ship
 * than an ellipse.
 */
export const HULL_WATERPLANE = {
  halfBeam: 7.8,
  halfLength: 31,
  exponent: 2.6,
} as const;

export interface OutlinePoint {
  x: number;
  z: number;
  /** Outward unit normal in XZ. */
  nx: number;
  nz: number;
}

/** Superellipse value of a point against the waterplane: 1 on the
 *  waterline, below 1 inside the hull, above 1 outside it. */
export function hullValue(x: number, z: number): number {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  return Math.pow(Math.abs(x / A), P) + Math.pow(Math.abs(z / B), P);
}

/** `count` points evenly spaced in parameter around the waterplane outline. */
export function hullOutline(count: number): OutlinePoint[] {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  const points: OutlinePoint[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = A * Math.sign(c) * Math.pow(Math.abs(c), 2 / P);
    const z = B * Math.sign(s) * Math.pow(Math.abs(s), 2 / P);
    // Gradient of the implicit function |x/A|^P + |z/B|^P
    const gx = (Math.sign(x) * Math.pow(Math.abs(x / A), P - 1)) / A;
    const gz = (Math.sign(z) * Math.pow(Math.abs(z / B), P - 1)) / B;
    const len = Math.hypot(gx, gz) || 1;
    points.push({ x, z, nx: gx / len, nz: gz / len });
  }
  return points;
}

/**
 * Height of the hull's static waterline at (x, z) for a given pose — the
 * small-angle form of the rotation VesselMotion applies (pitch lifts −Z,
 * roll lifts +X).
 */
export function hullWaterlineY(x: number, z: number, pose: VesselPose): number {
  return pose.heave - z * Math.sin(pose.pitch) + x * Math.sin(pose.roll);
}

/** Central-difference step for rise rates, seconds. */
export const RISE_DT = 1 / 30;

/**
 * Rate at which the sea climbs the hull at (x, z), m/s: positive while the
 * water rises against the plating faster than the hull rises with it —
 * when a swell slams into the side, which is when spray flies.
 *
 * `before`/`after` are the vessel poses at t ∓ RISE_DT, so callers sampling
 * many points per frame compute them once.
 */
export function riseSpeedBetween(
  x: number,
  z: number,
  t: number,
  before: VesselPose,
  after: VesselPose,
): number {
  const gapAfter = waveHeight(x, z, t + RISE_DT) - hullWaterlineY(x, z, after);
  const gapBefore = waveHeight(x, z, t - RISE_DT) - hullWaterlineY(x, z, before);
  return (gapAfter - gapBefore) / (2 * RISE_DT);
}

export function relativeRiseSpeed(x: number, z: number, t: number): number {
  return riseSpeedBetween(x, z, t, vesselMotionAt(t - RISE_DT), vesselMotionAt(t + RISE_DT));
}

/** GLSL constants for the outline, so shaders use the same hull. */
export const HULL_WATERPLANE_GLSL = /* glsl */ `
  const float HULL_A = ${HULL_WATERPLANE.halfBeam.toFixed(2)};
  const float HULL_B = ${HULL_WATERPLANE.halfLength.toFixed(2)};
  const float HULL_P = ${HULL_WATERPLANE.exponent.toFixed(2)};
`;
