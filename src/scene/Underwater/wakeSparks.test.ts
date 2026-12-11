import { describe, expect, it } from 'vitest';
import { FLASH_RISE, SPARK_LIFETIME, SparkPool, flashBrightness } from './wakeSparks';

describe('flashBrightness', () => {
  it('rises fast to a peak of 1, then decays', () => {
    expect(flashBrightness(0)).toBe(0);
    expect(flashBrightness(FLASH_RISE)).toBeCloseTo(1);
    expect(flashBrightness(FLASH_RISE / 2)).toBeCloseTo(0.5);
    let prev = 1;
    for (let t = FLASH_RISE + 0.1; t < SPARK_LIFETIME; t += 0.1) {
      const b = flashBrightness(t);
      expect(b).toBeLessThan(prev);
      prev = b;
    }
  });

  it('is dark outside a spark’s life, and nearly so at its end', () => {
    expect(flashBrightness(-1)).toBe(0);
    expect(flashBrightness(NaN)).toBe(0);
    expect(flashBrightness(SPARK_LIFETIME)).toBe(0);
    expect(flashBrightness(SPARK_LIFETIME - 1e-6)).toBeLessThan(0.05);
  });
});

describe('SparkPool', () => {
  it('starts empty and dark', () => {
    const pool = new SparkPool(8);
    expect(pool.alive).toBe(0);
    pool.update(0.016);
    expect(Math.max(...pool.brightness)).toBe(0);
  });

  it('overwrites the oldest spark once full', () => {
    const pool = new SparkPool(3);
    for (let i = 0; i < 4; i++) {
      pool.spawn(i, 0, 0);
      pool.update(0.01);
    }
    expect(pool.alive).toBe(3);
    // Slot 0 was reused by the fourth spark
    expect(pool.positions[0]).toBeCloseTo(3);
    expect(pool.ages[0]).toBeCloseTo(0.01);
  });

  it('retires sparks after their lifetime', () => {
    const pool = new SparkPool(4);
    pool.spawn(0, 0, 0);
    for (let t = 0; t < SPARK_LIFETIME + 0.1; t += 0.05) pool.update(0.05);
    expect(pool.alive).toBe(0);
    expect(pool.brightness[0]).toBe(0);
  });

  it('drifts sparks and lets the stirred water settle', () => {
    const pool = new SparkPool(1);
    pool.spawn(0, 0, 0, 1, 0, 0);
    pool.update(0.5);
    const first = pool.positions[0];
    pool.update(0.5);
    const second = pool.positions[0] - first;
    expect(first).toBeGreaterThan(0);
    expect(second).toBeLessThan(first);
  });

  it('emits the right average at rates below one per frame', () => {
    const pool = new SparkPool(1);
    let total = 0;
    for (let i = 0; i < 600; i++) total += pool.quota('cam', 12, 1 / 60);
    expect(total).toBe(120); // 12/s for 10 s
    expect(pool.quota('cam', -5, 1)).toBe(0);
  });

  it('keeps each emitter’s fraction separate', () => {
    const pool = new SparkPool(1);
    expect(pool.quota('a', 0.6, 1)).toBe(0);
    expect(pool.quota('b', 0.6, 1)).toBe(0);
    expect(pool.quota('a', 0.6, 1)).toBe(1);
  });
});
