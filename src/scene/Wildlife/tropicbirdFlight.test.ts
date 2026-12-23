import { describe, expect, it } from 'vitest';
import { MAST_TOP } from './birdFlight';
import {
  ABOVE,
  DURATION,
  RADIUS,
  displayAt,
  testPair,
  tropicbirdAt,
  tropicbirdState,
} from './tropicbirdFlight';

const seeds = [1, 2, 3, 4, 5, 6];

describe('tropicbird courtship', () => {
  it('comes in from afar, circles the ship above the mast, and leaves', () => {
    for (const seed of seeds) {
      const plan = testPair(seed);
      const r = (t: number) => {
        const p = tropicbirdAt(plan, 0, t);
        return Math.hypot(p[0], p[2]);
      };
      expect(r(0)).toBeGreaterThan(120);
      expect(r(DURATION)).toBeGreaterThan(120);
      expect(Math.abs(r(DURATION / 2) - RADIUS)).toBeLessThan(4);
      for (let t = 0; t < DURATION; t += 0.5)
        for (const k of [0, 1] as const) expect(tropicbirdAt(plan, k, t)[1]).toBeGreaterThan(MAST_TOP + 3);
    }
  });

  it('flies in tandem: the upper bird just above and behind the lower', () => {
    for (const seed of seeds) {
      const plan = testPair(seed);
      for (let t = 2; t < DURATION - 2; t += 0.25) {
        const lo = tropicbirdAt(plan, 0, t);
        const hi = tropicbirdAt(plan, 1, t);
        const dy = hi[1] - lo[1];
        const d = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]);
        expect(dy).toBeGreaterThan(ABOVE * 0.6);
        expect(dy).toBeLessThan(ABOVE * 1.6);
        expect(d).toBeLessThan(3);
        expect(d).toBeGreaterThan(0.5);
      }
    }
  });

  it('alternates display glides with bursts of flapping, wings held opposite', () => {
    const plan = testPair(2);
    let glide = 0;
    let flap = 0;
    for (let t = 0; t < DURATION; t += 0.1) {
      const d = displayAt(plan, t);
      if (d > 0.99) glide++;
      if (d < 0.01) flap++;
    }
    expect(glide).toBeGreaterThan(DURATION * 2);
    expect(flap).toBeGreaterThan(DURATION * 2);
    expect(tropicbirdState(plan, 1, 1).hold).toBeLessThan(0);
    expect(tropicbirdState(plan, 0, 1).hold).toBeGreaterThan(0);
  });

  it('moves smoothly with finite, sensible poses', () => {
    for (const seed of seeds) {
      const plan = testPair(seed);
      for (const k of [0, 1] as const) {
        let prev = tropicbirdAt(plan, k, 0);
        let finite = true;
        let bank = 0;
        let step = 0;
        for (let t = 0.05; t < DURATION; t += 0.05) {
          const s = tropicbirdState(plan, k, t);
          finite &&= [...s.position, s.heading, s.pitch, s.bank, s.flap].every(Number.isFinite);
          bank = Math.max(bank, Math.abs(s.bank));
          const p = s.position;
          step = Math.max(step, Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
          prev = p;
        }
        expect(finite).toBe(true);
        expect(bank).toBeLessThanOrEqual(0.9);
        expect(step).toBeLessThan(0.8);
      }
    }
  });
});
