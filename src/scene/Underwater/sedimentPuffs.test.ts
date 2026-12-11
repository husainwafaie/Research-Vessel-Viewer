import { describe, expect, it } from 'vitest';
import {
  CURRENT_SPEED,
  PUFF_LIFETIME,
  PUFF_RISE,
  PUFF_SPREAD,
  PuffPool,
  puffDensity,
  puffGrowth,
} from './sedimentPuffs';
import { CURRENT_DIR } from './seafloorGarden';

const flat = () => -50;

describe('puffDensity', () => {
  it('thickens fast, thins slowly, and is gone by the end of its life', () => {
    expect(puffDensity(0)).toBe(0);
    expect(puffDensity(PUFF_RISE)).toBeCloseTo(1);
    expect(puffDensity(PUFF_RISE + 1)).toBeGreaterThan(0.5);
    expect(puffDensity(PUFF_LIFETIME - 1e-6)).toBeLessThan(0.05);
    expect(puffDensity(PUFF_LIFETIME)).toBe(0);
    expect(puffDensity(-1)).toBe(0);
  });
});

describe('puffGrowth', () => {
  it('spreads monotonically toward its limit', () => {
    expect(puffGrowth(0)).toBe(1);
    let last = 1;
    for (let a = 0.5; a < PUFF_LIFETIME; a += 0.5) {
      const g = puffGrowth(a);
      expect(g).toBeGreaterThan(last);
      expect(g).toBeLessThan(PUFF_SPREAD);
      last = g;
    }
  });
});

describe('PuffPool', () => {
  it('recycles the oldest puff when full', () => {
    const pool = new PuffPool(3);
    for (let i = 0; i < 4; i++) pool.spawn(i, -49, 0, 0, 0, 0, 1);
    expect(pool.alive).toBe(3);
    expect(pool.positions[0]).toBe(3); // slot 0 reused by the fourth
  });

  it('is carried off by the bottom current once its throw dies away', () => {
    const pool = new PuffPool(1);
    pool.spawn(0, -45, 0, 0, 0, 0, 1);
    for (let i = 0; i < 60; i++) pool.update(1 / 60, flat);
    const len = Math.hypot(CURRENT_DIR[0], CURRENT_DIR[1]);
    expect(pool.positions[0]).toBeCloseTo((CURRENT_DIR[0] / len) * CURRENT_SPEED, 2);
    expect(pool.positions[2]).toBeCloseTo((CURRENT_DIR[1] / len) * CURRENT_SPEED, 2);
  });

  it('settles, but never through the bed', () => {
    const pool = new PuffPool(1);
    pool.spawn(0, -49, 0, 0, -3, 0, 1); // thrown down hard
    for (let i = 0; i < 600; i++) {
      pool.update(1 / 60, flat);
      expect(pool.positions[1]).toBeGreaterThanOrEqual(-50 + pool.radius[0] * 0.5 - 1e-4); // float32 buffers
    }
    const settled = new PuffPool(1);
    settled.spawn(0, -40, 0, 0, 0, 0, 1);
    for (let i = 0; i < 120; i++) settled.update(1 / 60, flat);
    expect(settled.positions[1]).toBeLessThan(-40);
  });

  it('dies after its lifetime and clears on demand', () => {
    const pool = new PuffPool(2);
    pool.spawn(0, -49, 0, 0, 0, 0, 1);
    pool.update(PUFF_LIFETIME + 0.1, flat);
    pool.update(0.1, flat);
    expect(pool.alive).toBe(0);
    expect(pool.density[0]).toBe(0);
    pool.spawn(0, -49, 0, 0, 0, 0, 1);
    pool.clear();
    expect(pool.alive).toBe(0);
  });
});
