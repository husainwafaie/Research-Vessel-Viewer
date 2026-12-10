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

const DT = 1 / 30;

/**
 * Rate at which the sea climbs the hull at (x, z), m/s: positive while the
 * water rises against the plating faster than the hull rises with it —
 * when a swell slams into the side, which is when spray flies.
 */
export function relativeRiseSpeed(x: number, z: number, t: number): number {
  const gap = (tt: number) => waveHeight(x, z, tt) - hullWaterlineY(x, z, vesselMotionAt(tt));
  return (gap(t + DT) - gap(t - DT)) / (2 * DT);
}

/** GLSL constants for the outline, so shaders use the same hull. */
export const HULL_WATERPLANE_GLSL = /* glsl */ `
  const float HULL_A = ${HULL_WATERPLANE.halfBeam.toFixed(2)};
  const float HULL_B = ${HULL_WATERPLANE.halfLength.toFixed(2)};
  const float HULL_P = ${HULL_WATERPLANE.exponent.toFixed(2)};
`;
