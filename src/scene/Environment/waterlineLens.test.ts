import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { computeLens, createLensState, LENS_GLSL, LENS_RADIUS } from './waterlineLens';
import { waveHeight } from './oceanWaves';

describe('computeLens', () => {
  const lens = createLensState();

  it('is inactive high above the water and in full underwater mode', () => {
    expect(computeLens(new THREE.Vector3(10, 30, 10), 5, false, lens).active).toBe(false);
    expect(computeLens(new THREE.Vector3(10, -0.5, 10), 5, true, lens).active).toBe(false);
  });

  it('is active with the camera at the surface', () => {
    expect(computeLens(new THREE.Vector3(10, 0, 10), 5, false, lens).active).toBe(true);
  });

  it('puts the meniscus at the horizon when the camera sits exactly on the water', () => {
    const t = 12;
    const y = waveHeight(20, 30, t);
    computeLens(new THREE.Vector3(20, y, 30), t, false, lens);
    expect(lens.offset).toBeCloseTo(0, 9);
  });

  it('raises the meniscus when a wave rises over the camera', () => {
    const t = 12;
    const y = waveHeight(20, 30, t);
    const low = computeLens(new THREE.Vector3(20, y - 0.5, 30), t, false, lens).offset;
    const high = computeLens(new THREE.Vector3(20, y + 0.5, 30), t, false, lens).offset;
    expect(low).toBeGreaterThan(0); // more of the frame under water
    expect(high).toBeLessThan(0);
    expect(low - high).toBeCloseTo((1 / LENS_RADIUS) * lens.normal.y, 2);
  });

  it('tilts with the sea: the normal is unit length and mostly up', () => {
    for (const t of [1, 9, 33]) {
      computeLens(new THREE.Vector3(5, 0, -12), t, false, lens);
      expect(lens.normal.length()).toBeCloseTo(1, 9);
      expect(lens.normal.y).toBeGreaterThan(0.95);
    }
  });
});

describe('LENS_GLSL', () => {
  it('declares the shared uniforms and meniscus function', () => {
    for (const name of ['uLensActive', 'uLensOffset', 'uLensNormal', 'uLensTime']) {
      expect(LENS_GLSL).toContain(name);
    }
    expect(LENS_GLSL).toContain('float lensWaterSide(vec3 dir)');
  });
});
