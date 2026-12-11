import { MAX_WAVE_HEIGHT } from './oceanWaves';

/**
 * seaState — the user-facing sea-state control, mapped onto the wave model.
 *
 * A slider level in [0, 1] maps to a multiple of the reference (moderate)
 * sea's heights. The mapping is geometric — a tenfold range from glassy to
 * rough — so equal slider steps feel like equal changes, and the reference
 * sea lands near the middle.
 */
const CALM_AMPLITUDE = 0.3;
const ROUGH_AMPLITUDE = 3;

export function seaAmplitudeAt(level: number): number {
  const l = Math.min(1, Math.max(0, level));
  return CALM_AMPLITUDE * Math.pow(ROUGH_AMPLITUDE / CALM_AMPLITUDE, l);
}

export function seaLevelFor(amplitude: number): number {
  return Math.log(amplitude / CALM_AMPLITUDE) / Math.log(ROUGH_AMPLITUDE / CALM_AMPLITUDE);
}

/** Slider position of the reference sea (amplitude 1). */
export const DEFAULT_SEA_LEVEL = seaLevelFor(1);

/** Highest crest to deepest trough, metres. */
export function maxWaveRange(amplitude: number): number {
  return 2 * MAX_WAVE_HEIGHT * amplitude;
}

/** Loosely after the WMO sea-state descriptions. */
export function seaStateLabel(amplitude: number): string {
  if (amplitude < 0.5) return 'Calm';
  if (amplitude < 0.8) return 'Slight';
  if (amplitude < 1.4) return 'Moderate';
  if (amplitude < 2.2) return 'Rough';
  return 'Very rough';
}
