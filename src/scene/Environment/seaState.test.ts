import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SEA_LEVEL,
  maxWaveRange,
  seaAmplitudeAt,
  seaLevelFor,
  seaStateLabel,
} from './seaState';
import { MAX_WAVE_HEIGHT } from './oceanWaves';

describe('sea state control', () => {
  it('spans calm to rough, increasing monotonically', () => {
    expect(seaAmplitudeAt(0)).toBeCloseTo(0.3, 12);
    expect(seaAmplitudeAt(1)).toBeCloseTo(3, 12);
    for (let l = 0.05; l <= 1; l += 0.05) {
      expect(seaAmplitudeAt(l)).toBeGreaterThan(seaAmplitudeAt(l - 0.05));
    }
  });

  it('clamps levels outside the slider range', () => {
    expect(seaAmplitudeAt(-1)).toBe(seaAmplitudeAt(0));
    expect(seaAmplitudeAt(2)).toBe(seaAmplitudeAt(1));
  });

  it('inverts cleanly, with the reference sea mid-slider', () => {
    for (const a of [0.3, 0.7, 1, 2.2, 3]) expect(seaAmplitudeAt(seaLevelFor(a))).toBeCloseTo(a, 12);
    expect(seaAmplitudeAt(DEFAULT_SEA_LEVEL)).toBeCloseTo(1, 12);
    expect(DEFAULT_SEA_LEVEL).toBeGreaterThan(0.4);
    expect(DEFAULT_SEA_LEVEL).toBeLessThan(0.6);
  });

  it('describes the reference sea as moderate', () => {
    expect(seaStateLabel(1)).toBe('Moderate');
    expect(seaStateLabel(seaAmplitudeAt(0))).toBe('Calm');
    expect(seaStateLabel(seaAmplitudeAt(1))).toBe('Very rough');
    expect(maxWaveRange(1)).toBeCloseTo(2 * MAX_WAVE_HEIGHT, 12);
  });
});
