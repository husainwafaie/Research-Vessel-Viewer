import { describe, expect, it } from 'vitest';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  BAND_BOTTOM,
  BAND_TOP,
  CONTRACT,
  KEEP_CLEAR_JELLY,
  distanceToSurveySight,
  bobAt,
  contractionAt,
  jellyPositionAt,
  layoutJellies,
} from './jellySwim';

describe('contractionAt', () => {
  it('snaps shut, then reopens slowly', () => {
    expect(contractionAt(0)).toBeCloseTo(0);
    expect(contractionAt(CONTRACT)).toBeCloseTo(1);
    expect(contractionAt(0.999)).toBeCloseTo(0, 3);
    // Closing takes less of the cycle than reopening
    expect(contractionAt(CONTRACT / 2)).toBeGreaterThan(0.5);
    expect(contractionAt(CONTRACT + (1 - CONTRACT) / 2)).toBeLessThan(0.5);
  });

  it('repeats every cycle', () => {
    for (const u of [0.1, 0.4, 0.8])
      expect(contractionAt(u + 3)).toBeCloseTo(contractionAt(u));
  });
});

describe('bobAt', () => {
  const period = 3;
  const radius = 0.6;

  it('is continuous across the cycle boundary', () => {
    expect(bobAt(0.99999, period, radius)).toBeCloseTo(bobAt(0, period, radius), 3);
  });

  it('averages to zero, so a jelly holds its depth', () => {
    let sum = 0;
    const N = 10000;
    for (let i = 0; i < N; i++) sum += bobAt(i / N, period, radius);
    expect(sum / N).toBeCloseTo(0, 4);
  });

  it('rises while the bell contracts and sinks while it reopens', () => {
    expect(bobAt(CONTRACT, period, radius)).toBeGreaterThan(bobAt(0, period, radius));
    expect(bobAt(0.95, period, radius)).toBeLessThan(bobAt(CONTRACT, period, radius));
  });

  it('moves less than a body length or two per stroke', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 200; i++) {
      const y = bobAt(i / 200, period, radius);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    expect(hi - lo).toBeGreaterThan(radius * 0.5);
    expect(hi - lo).toBeLessThan(radius * 4);
  });
});

describe('layoutJellies', () => {
  const jellies = layoutJellies();

  it('is deterministic and fills several blooms', () => {
    expect(layoutJellies()).toEqual(jellies);
    expect(jellies.length).toBeGreaterThan(40);
  });

  it("keeps every jelly out of the survey camera's line of sight", () => {
    for (const j of jellies) {
      for (const t of [0, 5, 60]) {
        const [x, y, z] = jellyPositionAt(j, t);
        // Wander moves a jelly at most ~2 units off its rest position
        expect(distanceToSurveySight(x, y, z)).toBeGreaterThan(KEEP_CLEAR_JELLY - 2.5);
      }
    }
  });

  it('keeps every jelly in mid-water and clear of the hull, at any time', () => {
    for (const j of jellies) {
      for (const t of [0, 1.3, 7.7, 42, 300]) {
        const [x, y, z] = jellyPositionAt(j, t);
        expect(y).toBeLessThan(BAND_TOP);
        expect(y).toBeGreaterThan(BAND_BOTTOM);
        const clearOfHull =
          Math.abs(x) > HULL_WATERPLANE.halfBeam ||
          Math.abs(z) > HULL_WATERPLANE.halfLength;
        expect(clearOfHull).toBe(true);
      }
    }
  });
});
