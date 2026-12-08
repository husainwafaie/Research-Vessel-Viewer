/**
 * seaKeeping — gentle sea-keeping motion for a 90 m vessel on station.
 *
 * Heave, pitch, and roll are each the sum of two sines at incommensurate
 * frequencies, so the motion never visibly repeats. Periods follow the
 * vessel's real response: a ship this size rolls slowly (~10 s), pitches
 * faster (~7 s), and heaves with the swell (~9 s). Amplitudes are kept small
 * — a dynamically-positioned research ship in moderate seas, not a storm.
 *
 * Pure function of time: no state, deterministic, and unit-testable.
 */

export interface VesselPose {
  /** Vertical displacement, world units (metres). */
  heave: number;
  /** Rotation about the transverse (X) axis, radians — bow up/down. */
  pitch: number;
  /** Rotation about the longitudinal (Z) axis, radians — side to side. */
  roll: number;
}

const DEG = Math.PI / 180;

/** Peak magnitudes — each channel's two-sine sum stays within these. */
export const MAX_HEAVE = 0.3;
export const MAX_PITCH = 0.6 * DEG;
export const MAX_ROLL = 1.6 * DEG;

/** Two-sine sum normalised so |result| ≤ amplitude. */
function swell(t: number, amplitude: number, w1: number, w2: number, phase: number): number {
  return (amplitude * (Math.sin(t * w1 + phase) + 0.5 * Math.sin(t * w2 + phase * 1.7))) / 1.5;
}

export function vesselMotionAt(t: number): VesselPose {
  return {
    heave: swell(t, MAX_HEAVE, (2 * Math.PI) / 9.1, (2 * Math.PI) / 5.3, 0.4),
    pitch: swell(t, MAX_PITCH, (2 * Math.PI) / 7.2, (2 * Math.PI) / 4.1, 1.9),
    roll: swell(t, MAX_ROLL, (2 * Math.PI) / 10.4, (2 * Math.PI) / 6.7, 3.1),
  };
}
