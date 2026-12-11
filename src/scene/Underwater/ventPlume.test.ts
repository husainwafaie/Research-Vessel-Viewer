import { describe, expect, it } from 'vitest';
import {
  BUBBLE_LIFE,
  BUBBLE_RISE,
  DRIFT_X,
  DRIFT_Z,
  PLUME_LIFE,
  PLUME_R0,
  VENT_TOP_Y,
  VENT_X,
  VENT_Z,
  bubbleAt,
  bubbleFade,
  cycleAge,
  plumeDensity,
  plumeHeightAt,
  plumeParcelAt,
  plumeRadius,
  plumeRiseSpeed,
} from './ventPlume';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';

describe('plume rise', () => {
  it('starts at the vent and keeps rising, ever more slowly', () => {
    expect(plumeHeightAt(0)).toBe(0);
    let last = 0;
    let lastStep = Infinity;
    for (let a = 1; a <= PLUME_LIFE; a += 1) {
      const z = plumeHeightAt(a);
      expect(z).toBeGreaterThan(last);
      expect(z - last).toBeLessThan(lastStep);
      lastStep = z - last;
      last = z;
    }
  });

  it('integrates the plume-theory rise speed', () => {
    const dt = 1e-4;
    for (const a of [0.5, 3, 9]) {
      const numeric = (plumeHeightAt(a + dt) - plumeHeightAt(a - dt)) / (2 * dt);
      expect(numeric).toBeCloseTo(plumeRiseSpeed(plumeHeightAt(a)), 4);
    }
  });

  it('widens linearly with height', () => {
    expect(plumeRadius(0)).toBe(PLUME_R0);
    expect(plumeRadius(10) - plumeRadius(5)).toBeCloseTo(plumeRadius(5) - plumeRadius(0));
  });

  it('stays within its cross-section and bends downstream', () => {
    const age = 8;
    const z = plumeHeightAt(age);
    for (let k = 0; k < 12; k++) {
      const [x, y, zz] = plumeParcelAt(age, k, 1);
      const cx = VENT_X + DRIFT_X * age;
      const cz = VENT_Z + DRIFT_Z * age;
      expect(Math.hypot(x - cx, zz - cz)).toBeCloseTo(plumeRadius(z));
      expect(y).toBeCloseTo(VENT_TOP_Y + z);
    }
  });

  it('fades in at the vent and is gone when recycled', () => {
    expect(plumeDensity(0)).toBe(0);
    expect(plumeDensity(3)).toBeGreaterThan(0.9);
    expect(plumeDensity(PLUME_LIFE)).toBeCloseTo(0);
  });
});

describe('the vent', () => {
  it('stands on the bed', () => {
    expect(VENT_TOP_Y).toBeGreaterThan(FLOOR_Y + terrainHeight(VENT_X, VENT_Z));
  });
});

describe('cycleAge', () => {
  it('spreads particles evenly and recycles them', () => {
    expect(cycleAge(0, 4, 10, 0)).toBe(0);
    expect(cycleAge(1, 4, 10, 0)).toBeCloseTo(2.5);
    expect(cycleAge(0, 4, 10, 12)).toBeCloseTo(2);
  });
});

describe('bubbles', () => {
  it('rise at terminal speed, wobbling close to their stream', () => {
    const a = bubbleAt(0, 10, 0);
    const b = bubbleAt(0, 20, 0);
    expect(b[1] - a[1]).toBeCloseTo(BUBBLE_RISE * 10);
    expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(2.5);
  });

  it('fade out by the end of their life', () => {
    expect(bubbleFade(0)).toBe(0);
    expect(bubbleFade(1)).toBeGreaterThan(0.9);
    expect(bubbleFade(BUBBLE_LIFE)).toBe(0);
  });
});
