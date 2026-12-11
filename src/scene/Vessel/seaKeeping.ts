/**
 * seaKeeping — the vessel's heave, pitch, and roll on the rendered sea.
 *
 * Samples the shared Gerstner wave field (the same one the ocean shader
 * displaces) at a grid of points across the hull's waterplane and fits a
 * plane through them by least squares: the plane's offset is heave, its
 * slopes are pitch and roll. Averaging over the waterplane is what a real
 * hull does physically — waves much shorter than the ship cancel out across
 * its length, so it rides the long swell and ignores the chop.
 *
 * Quasi-static (no inertia or added mass), which is a fair model for a ship
 * this size in a moderate sea. A pure function of time and the live sea
 * state: deterministic and unit-testable, and in phase with the water by
 * construction.
 */
import { waveHeight } from '../Environment/oceanWaves';

export interface VesselPose {
  /** Vertical displacement, world units (metres). */
  heave: number;
  /** Rotation about the transverse (X) axis, radians — positive lifts the bow (−Z). */
  pitch: number;
  /** Rotation about the longitudinal (Z) axis, radians — positive lifts starboard (+X). */
  roll: number;
}

/** Waterplane half-extents, matching the foam band's hull outline. */
export const HALF_BEAM = 7;
export const HALF_LENGTH = 28;

const BEAM_SAMPLES = 4;
const LENGTH_SAMPLES = 8;

/** Symmetric sample grid over the waterplane, centred on the origin. */
export const HULL_SAMPLES: [number, number][] = (() => {
  const pts: [number, number][] = [];
  for (let i = 0; i < BEAM_SAMPLES; i++) {
    const x = -HALF_BEAM + (2 * HALF_BEAM * i) / (BEAM_SAMPLES - 1);
    for (let j = 0; j < LENGTH_SAMPLES; j++) {
      const z = -HALF_LENGTH + (2 * HALF_LENGTH * j) / (LENGTH_SAMPLES - 1);
      pts.push([x, z]);
    }
  }
  return pts;
})();

// On a symmetric grid the least-squares plane h = c + sx·x + sz·z
// decouples: c = mean(h), sx = Σx·h / Σx², sz = Σz·h / Σz²
const SUM_XX = HULL_SAMPLES.reduce((s, [x]) => s + x * x, 0);
const SUM_ZZ = HULL_SAMPLES.reduce((s, [, z]) => s + z * z, 0);

export function vesselMotionAt(t: number): VesselPose {
  let sum = 0;
  let sumXH = 0;
  let sumZH = 0;
  for (const [x, z] of HULL_SAMPLES) {
    const h = waveHeight(x, z, t);
    sum += h;
    sumXH += x * h;
    sumZH += z * h;
  }
  const slopeX = sumXH / SUM_XX;
  const slopeZ = sumZH / SUM_ZZ;
  return {
    heave: sum / HULL_SAMPLES.length,
    // Water rising toward −Z (dh/dz < 0) lifts the bow
    pitch: Math.atan(-slopeZ),
    roll: Math.atan(slopeX),
  };
}
