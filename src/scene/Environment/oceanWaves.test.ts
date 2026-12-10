import { describe, it, expect } from 'vitest';
import {
  DERIVED_WAVES,
  GRAVITY,
  MAX_WAVE_HEIGHT,
  WAVES,
  WAVES_GLSL,
  waveHeight,
} from './oceanWaves';

describe('wave physics', () => {
  it('uses deep-water dispersion: period T = √(2πλ / g)', () => {
    WAVES.forEach((spec, i) => {
      const period = (2 * Math.PI) / DERIVED_WAVES[i].omega;
      expect(period).toBeCloseTo(Math.sqrt((2 * Math.PI * spec.wavelength) / GRAVITY), 6);
    });
  });

  it('keeps total steepness below the fold-over limit (Σ q·k·a ≤ 1)', () => {
    const total = DERIVED_WAVES.reduce((s, w) => s + w.q * w.k * w.a, 0);
    expect(total).toBeLessThanOrEqual(1);
  });

  it('normalises travel directions', () => {
    for (const w of DERIVED_WAVES) expect(Math.hypot(w.dx, w.dz)).toBeCloseTo(1, 9);
  });
});

describe('waveHeight', () => {
  it('stays within ±MAX_WAVE_HEIGHT everywhere and always', () => {
    for (let t = 0; t < 120; t += 3.7) {
      for (let x = -200; x <= 200; x += 23) {
        for (let z = -200; z <= 200; z += 29) {
          expect(Math.abs(waveHeight(x, z, t))).toBeLessThanOrEqual(MAX_WAVE_HEIGHT + 1e-9);
        }
      }
    }
  });

  it('actually moves — the surface changes over time at a fixed point', () => {
    const samples = [0, 1, 2, 3, 4].map((t) => waveHeight(10, 20, t));
    expect(new Set(samples.map((h) => h.toFixed(4))).size).toBeGreaterThan(3);
  });

  it('is smooth in space (no jumps between nearby points)', () => {
    for (let x = -50; x < 50; x += 0.5) {
      expect(Math.abs(waveHeight(x + 0.5, 3, 7) - waveHeight(x, 3, 7))).toBeLessThan(0.1);
    }
  });
});

describe('WAVES_GLSL', () => {
  it('embeds every wave constant the JS mirror uses', () => {
    for (const w of DERIVED_WAVES) {
      expect(WAVES_GLSL).toContain(w.k.toFixed(6));
      expect(WAVES_GLSL).toContain(w.omega.toFixed(6));
      expect(WAVES_GLSL).toContain(w.a.toFixed(6));
    }
  });

  it('defines the function the ocean shader calls', () => {
    expect(WAVES_GLSL).toContain('vec3 gerstnerDisplace(vec2 xz, float t, out vec3 normal)');
  });
});
