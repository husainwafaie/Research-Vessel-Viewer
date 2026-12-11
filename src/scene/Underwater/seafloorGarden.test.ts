import { describe, expect, it } from 'vitest';
import { PATCH_COUNT, ROV_CLEARANCE, layoutGarden, swellReach } from './seafloorGarden';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import { SURVEY_ALTITUDE_Y } from './rovDive';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

const garden = layoutGarden();

describe('layoutGarden', () => {
  it('is deterministic for a seed', () => {
    expect(layoutGarden()).toEqual(garden);
    expect(layoutGarden(1)).not.toEqual(garden);
  });

  it('grows a few hundred plants of both species', () => {
    expect(garden.length).toBeGreaterThan(PATCH_COUNT * 30);
    expect(garden.some((p) => p.species === 'whip')).toBe(true);
    expect(garden.some((p) => p.species === 'pen')).toBe(true);
  });

  it('roots every plant on the terrain', () => {
    for (const p of garden) expect(p.y).toBeCloseTo(FLOOR_Y + terrainHeight(p.x, p.z), 9);
  });

  it('keeps every tip clear of the ROV’s bottom run', () => {
    for (const p of garden) expect(p.y + p.height).toBeLessThanOrEqual(SURVEY_ALTITUDE_Y - ROV_CLEARANCE + 1e-9);
  });

  it('keeps whips taller than pens on average', () => {
    const mean = (s: string) => {
      const hs = garden.filter((p) => p.species === s).map((p) => p.height);
      return hs.reduce((a, b) => a + b, 0) / hs.length;
    };
    expect(mean('whip')).toBeGreaterThan(mean('pen') * 1.8);
  });

  it('leaves the water under the hull open', () => {
    for (const p of garden) expect(Math.hypot(p.x, p.z)).toBeGreaterThan(HULL_WATERPLANE.halfBeam);
  });
});

describe('swellReach', () => {
  it('is whole at the surface and decays with depth', () => {
    expect(swellReach(0)).toBe(1);
    expect(swellReach(-3)).toBe(1);
    expect(swellReach(20)).toBeLessThan(swellReach(10));
  });

  it('leaves the deep floor almost untouched by the swell', () => {
    // At the garden (~50 units down) the swell's orbit is a few percent of
    // the surface's: the current, not the waves, moves the coral
    const atFloor = swellReach(-FLOOR_Y - 5);
    expect(atFloor).toBeLessThan(0.05);
    expect(atFloor).toBeGreaterThan(0);
  });
});
