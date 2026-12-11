import { afterEach, describe, it, expect } from 'vitest';
import {
  createWaveUniforms,
  DERIVED_WAVES,
  getSeaScales,
  REFERENCE_STEEPNESS,
  seaScalesFor,
  setSeaAmplitude,
  writeWaveUniforms,
  GRAVITY,
  MAX_WAVE_CURVATURE,
  MAX_WAVE_HEIGHT,
  WAVES,
  WAVES_GLSL,
  waveCurvature,
  waveHeight,
  waveJacobian,
  WHITECAP_ONSET,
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

describe('waveCurvature', () => {
  it('is the Laplacian of waveHeight (finite-difference check)', () => {
    const e = 0.05;
    for (const [x, z, t] of [[3, 7, 1], [-40, 12, 9], [25, -60, 33]]) {
      const lap =
        (waveHeight(x + e, z, t) + waveHeight(x - e, z, t) +
          waveHeight(x, z + e, t) + waveHeight(x, z - e, t) -
          4 * waveHeight(x, z, t)) / (e * e);
      expect(waveCurvature(x, z, t)).toBeCloseTo(lap, 3);
    }
  });

  it('is bounded by MAX_WAVE_CURVATURE', () => {
    for (let t = 0; t < 60; t += 2.3) {
      for (let x = -100; x <= 100; x += 17) {
        expect(Math.abs(waveCurvature(x, 11, t))).toBeLessThanOrEqual(MAX_WAVE_CURVATURE + 1e-12);
      }
    }
  });
});

describe('waveJacobian', () => {
  const samples: number[] = [];
  for (let t = 0; t < 200; t += 7.3) {
    for (let x = -300; x < 300; x += 6.1) {
      for (let z = -300; z < 300; z += 7.3) samples.push(waveJacobian(x, z, t));
    }
  }

  it('never folds the surface (J > 0 everywhere)', () => {
    expect(samples.reduce((m, j) => Math.min(m, j), Infinity)).toBeGreaterThan(0);
  });

  it('is 1 on average — the surface stretches as much as it pinches', () => {
    const mean = samples.reduce((s, j) => s + j, 0) / samples.length;
    expect(mean).toBeCloseTo(1, 1);
  });

  it('puts a moderate-sea share of the surface past the whitecap onset (0.5–5%)', () => {
    const share = samples.filter((j) => j < WHITECAP_ONSET).length / samples.length;
    expect(share).toBeGreaterThan(0.005);
    expect(share).toBeLessThan(0.05);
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
    expect(WAVES_GLSL).toContain('float gerstnerJacobian(vec2 xz, float t)');
    expect(WAVES_GLSL).toContain('float gerstnerCurvature(vec2 xz, float t)');
    for (const w of DERIVED_WAVES) expect(WAVES_GLSL).toContain((w.k * w.k * w.a).toFixed(6));
  });
});

describe('sea state scaling', () => {
  afterEach(() => setSeaAmplitude(1));

  const jacobians = () => {
    const out: number[] = [];
    for (let t = 0; t < 120; t += 7.3) {
      for (let x = -200; x < 200; x += 6.1) {
        for (let z = -200; z < 200; z += 7.3) out.push(waveJacobian(x, z, t));
      }
    }
    return out;
  };
  const capShare = (js: number[]) => js.filter((j) => j < WHITECAP_ONSET).length / js.length;

  it('scales heights and curvature linearly with amplitude', () => {
    const h = waveHeight(12, -40, 3.3);
    const c = waveCurvature(12, -40, 3.3);
    setSeaAmplitude(2.5);
    expect(waveHeight(12, -40, 3.3)).toBeCloseTo(2.5 * h, 12);
    expect(waveCurvature(12, -40, 3.3)).toBeCloseTo(2.5 * c, 12);
  });

  it('caps chop below the folding limit however rough the sea', () => {
    for (const amplitude of [0.3, 1, 1.5, 3, 10]) {
      const { chop } = seaScalesFor(amplitude);
      expect(chop).toBeLessThanOrEqual(amplitude);
      expect(chop * REFERENCE_STEEPNESS).toBeLessThan(1);
    }
  });

  it('never folds the surface in the roughest sea', () => {
    setSeaAmplitude(3);
    expect(jacobians().reduce((m, j) => Math.min(m, j), Infinity)).toBeGreaterThan(0);
  });

  it('has no whitecaps when calm and many more when rough', () => {
    setSeaAmplitude(0.3);
    expect(capShare(jacobians())).toBe(0);
    setSeaAmplitude(1);
    const moderate = capShare(jacobians());
    setSeaAmplitude(3);
    expect(capShare(jacobians())).toBeGreaterThan(3 * moderate);
  });

  it('mirrors the live state into shader uniforms', () => {
    setSeaAmplitude(2);
    const u = createWaveUniforms();
    writeWaveUniforms(u);
    expect(u.uWaveAmp.value).toBe(2);
    expect(u.uWaveChop.value).toBe(getSeaScales().chop);
  });

  it('feeds the live state into the GLSL', () => {
    expect(WAVES_GLSL).toContain('uniform float uWaveAmp;');
    expect(WAVES_GLSL).toContain('uniform float uWaveChop;');
  });
});
