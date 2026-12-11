import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  CLOSEST_MAX,
  CLOSEST_MIN,
  CRUISE_SPEED,
  GAP_MAX,
  GAP_MIN,
  SWIM_BOTTOM,
  SWIM_TOP,
  nextGap,
  planPass,
  whalePoseAt,
  type Vec3,
} from './whalePass';

/** Closest horizontal distance from a point to the pass line segment. */
function closestApproach(cam: Vec3, start: Vec3, end: Vec3): { dist: number; u: number } {
  const dx = end[0] - start[0];
  const dz = end[2] - start[2];
  const u = ((cam[0] - start[0]) * dx + (cam[2] - start[2]) * dz) / (dx * dx + dz * dz);
  const px = start[0] + dx * u;
  const pz = start[2] + dz * u;
  return { dist: Math.hypot(cam[0] - px, cam[2] - pz), u };
}

const cases: [Vec3, Vec3][] = [
  [[20, -30, 40], [-0.5, -0.2, -0.8]],
  [[-40, -45, 0], [1, 0.1, 0]],
  [[0, -16, 0], [0, 1, 0]], // looking straight up at Snell's window
  [[5, -3, 60], [0.2, -0.9, -0.3]],
];

describe('planPass', () => {
  it('crosses in front of the camera, mid-run, at a visible distance', () => {
    const rand = mulberry32(7);
    for (const [cam, fwd] of cases) {
      for (let k = 0; k < 20; k++) {
        const pass = planPass(cam, fwd, rand);
        const { dist, u } = closestApproach(cam, pass.start, pass.end);
        expect(dist).toBeGreaterThanOrEqual(CLOSEST_MIN - 1e-9);
        expect(dist).toBeLessThanOrEqual(CLOSEST_MAX + 1e-9);
        expect(u).toBeCloseTo(0.5);
        // In front: the closest point lies along the view, not behind it
        const fl = Math.hypot(fwd[0], fwd[2]);
        if (fl > 1e-3) {
          const px = (pass.start[0] + pass.end[0]) / 2 - cam[0];
          const pz = (pass.start[2] + pass.end[2]) / 2 - cam[2];
          expect(px * fwd[0] + pz * fwd[2]).toBeGreaterThan(0);
        }
      }
    }
  });

  it('swims level in mid-water, under the keel and over the garden', () => {
    const rand = mulberry32(3);
    for (const [cam, fwd] of cases) {
      const pass = planPass(cam, fwd, rand);
      expect(pass.start[1]).toBe(pass.end[1]);
      expect(pass.start[1]).toBeLessThanOrEqual(SWIM_TOP);
      expect(pass.start[1]).toBeGreaterThanOrEqual(SWIM_BOTTOM);
    }
  });

  it('cruises at a steady speed', () => {
    const pass = planPass([0, -30, 0], [0, 0, -1], mulberry32(1));
    const length = Math.hypot(pass.end[0] - pass.start[0], pass.end[2] - pass.start[2]);
    expect(length / pass.duration).toBeCloseTo(CRUISE_SPEED);
  });
});

describe('whalePoseAt', () => {
  const pass = planPass([0, -30, 0], [0, 0, -1], mulberry32(2));

  it('runs from start to end, facing along the line', () => {
    const a = whalePoseAt(pass, 0).position;
    const b = whalePoseAt(pass, pass.duration).position;
    expect(a[0]).toBeCloseTo(pass.start[0]);
    expect(a[2]).toBeCloseTo(pass.start[2]);
    expect(b[0]).toBeCloseTo(pass.end[0]);
    expect(b[2]).toBeCloseTo(pass.end[2]);
    const h = whalePoseAt(pass, 1).heading;
    const dx = pass.end[0] - pass.start[0];
    const dz = pass.end[2] - pass.start[2];
    // Heading's forward (−sin h, −cos h) points along the travel
    expect(-Math.sin(h) * dx + -Math.cos(h) * dz).toBeGreaterThan(0);
  });

  it('only bobs gently off the line', () => {
    for (let t = 0; t < pass.duration; t += 0.5) {
      expect(Math.abs(whalePoseAt(pass, t).position[1] - pass.start[1])).toBeLessThanOrEqual(0.6);
    }
  });
});

describe('nextGap', () => {
  it('spaces passes out to keep them an event', () => {
    const rand = mulberry32(9);
    for (let i = 0; i < 50; i++) {
      const g = nextGap(rand);
      expect(g).toBeGreaterThanOrEqual(GAP_MIN);
      expect(g).toBeLessThanOrEqual(GAP_MAX);
    }
  });
});
