import { describe, it, expect } from 'vitest';
import {
  planDive, spermWhalePoseAt, SPEED, CLOSEST_MIN, CLOSEST_MAX, TOP_Y, BOTTOM_Y,
  SPERM_WHALE_LENGTH,
} from './spermWhaleDive';
import { mulberry32 } from '@lib/random';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

const cams: [number, number, number][] = [[16, -16, 40], [35, -12, 70], [30, -34, 45], [22, -42, 42]];
const fwd: [number, number, number] = [-0.4, 0.3, -0.9];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('sperm whale dive', () => {
  it('moves at a steady speed along its curve, continuously', () => {
    const d = planDive(cams[0], fwd, mulberry32(3));
    let prev = spermWhalePoseAt(d, 0);
    for (let t = 0.5; t <= d.duration; t += 0.5) {
      const p = spermWhalePoseAt(d, t);
      const step = dist(p.position, prev.position);
      expect(step).toBeGreaterThan(SPEED * 0.5 * 0.95);
      expect(step).toBeLessThan(SPEED * 0.5 * 1.05);
      // Noses over at no more than ~9° a second: a turn, not a snap
      expect(Math.abs(p.pitch - prev.pitch)).toBeLessThan(0.08);
      prev = p;
    }
  });

  it('dives steeply past the camera at the planned distance', () => {
    for (let seed = 1; seed < 30; seed++) {
      const cam = cams[seed % cams.length];
      const d = planDive(cam, fwd, mulberry32(seed));
      let steepest = 0;
      let closest = Infinity;
      for (let t = 0; t <= d.duration; t += 0.25) {
        const p = spermWhalePoseAt(d, t);
        steepest = Math.min(steepest, p.pitch);
        // Horizontal distance: the dive passes above or below the eye
        closest = Math.min(closest, Math.hypot(p.position[0] - cam[0], p.position[2] - cam[2]));
      }
      expect(steepest).toBeLessThan(-0.6);
      expect(steepest).toBeGreaterThan(-0.75);
      expect(closest).toBeGreaterThan(CLOSEST_MIN * 0.7);
      expect(closest).toBeLessThan(CLOSEST_MAX + 1);
    }
  });

  it('comes out of the fog and goes back into it', () => {
    for (let seed = 1; seed < 20; seed++) {
      const cam = cams[seed % cams.length];
      const d = planDive(cam, fwd, mulberry32(seed));
      expect(dist(spermWhalePoseAt(d, 0).position, cam)).toBeGreaterThan(70);
      expect(dist(spermWhalePoseAt(d, d.duration).position, cam)).toBeGreaterThan(90);
    }
  });

  it('stays under the keel and its whole length above the seafloor', () => {
    const d = planDive(cams[2], fwd, mulberry32(9));
    for (let t = 0; t <= d.duration; t += 0.5) {
      const p = spermWhalePoseAt(d, t);
      expect(p.position[1]).toBeLessThanOrEqual(TOP_Y + 1e-9);
      expect(p.position[1]).toBeGreaterThanOrEqual(BOTTOM_Y - 1e-9);
      // Its tail end, half a body back and up the slope, stays above too
      const tailDrop = (SPERM_WHALE_LENGTH / 2) * Math.sin(p.pitch);
      expect(p.position[1] - Math.abs(tailDrop)).toBeGreaterThan(FLOOR_CLAMP_Y);
    }
  });
});
