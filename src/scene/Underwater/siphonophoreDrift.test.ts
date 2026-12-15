import { describe, it, expect } from 'vitest';
import {
  stemAt, headAt, forwardAt, glowAt, LENGTH, SPEED, GLOW_EVERY, GLOW_SPEED,
} from './siphonophoreDrift';
import { HOME as ANGLER } from './anglerHunt';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('siphonophore', () => {
  it('is as long as it should be, its stem evenly strung', () => {
    for (const t of [0, 300, 1000]) {
      let total = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        total += dist(stemAt((i * LENGTH) / n, t), stemAt(((i + 1) * LENGTH) / n, t));
      }
      expect(total / LENGTH).toBeGreaterThan(0.97);
      expect(total / LENGTH).toBeLessThan(1.05);
    }
  });

  it('follows its head: the tail passes where the head was', () => {
    const t = 500;
    expect(dist(stemAt(0, t), headAt(t))).toBeLessThan(1e-9);
    const s = 8;
    // Sway aside, the stem s back is the head s / SPEED ago
    expect(dist(stemAt(s, t), headAt(t - s / SPEED))).toBeLessThan(0.6);
  });

  it('points its bells along the way it travels', () => {
    const t = 200;
    const f = forwardAt(0, t);
    const a = headAt(t);
    const b = headAt(t + 1);
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const dot = (f[0] * v[0] + f[1] * v[1] + f[2] * v[2]) / Math.hypot(v[0], v[1], v[2]);
    expect(dot).toBeGreaterThan(0.98);
  });

  it('glows in waves that run from the bells to the tail', () => {
    // A wave released at t = GLOW_EVERY is at the bells first, then 6 m back
    const t0 = GLOW_EVERY * 3;
    expect(glowAt(0, t0)).toBeGreaterThan(0.9);
    expect(glowAt(6, t0)).toBeLessThan(0.2);
    expect(glowAt(6, t0 + 6 / GLOW_SPEED)).toBeGreaterThan(0.6);
    // Between waves the stem goes dark
    expect(glowAt(2, t0 + GLOW_EVERY / 2 + 2 / GLOW_SPEED - 2)).toBeLessThan(0.1);
  });

  // It passes under the ship's footprint, but 25 m and more below the keel
  it('stays in the twilight zone, clear of the floor and the anglerfish', () => {
    for (let t = 0; t < 6000; t += 17) {
      for (let s = 0; s <= LENGTH; s += 1) {
        const p = stemAt(s, t);
        expect(p[1]).toBeLessThan(-30);
        expect(p[1]).toBeGreaterThan(FLOOR_CLAMP_Y + 4);
        expect(dist(p, ANGLER)).toBeGreaterThan(10);
      }
    }
  });
});
