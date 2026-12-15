import { describe, it, expect } from 'vitest';
import { DURATION, MIN_GAP, SPEED, TUNA_LENGTH, planRun, tunaAt, type TunaRun } from './tunaRun';
import { FLOOR_CLAMP_Y } from './seafloorHeight';
import { mulberry32 } from '@lib/random';

const cams: [number, number, number][] = [[16, -16, 40], [30, -34, 45], [22, -42, 42], [-10, -28, 20]];
const fwd: [number, number, number] = [-0.4, -0.1, -0.9];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const plan = (seed: number, count = 40): [TunaRun, number[]] => {
  const cam = cams[seed % cams.length];
  return [planRun(cam, fwd, count, mulberry32(seed)), cam];
};

describe('tuna run', () => {
  it('packs the whole school in, no two fish too close', () => {
    const [run] = plan(1);
    expect(run.offsets.length).toBe(40);
    for (let t = 0; t < DURATION; t += 1) {
      const p = run.offsets.map((_, i) => tunaAt(run, i, t).position);
      for (let a = 0; a < p.length; a++) {
        for (let b = a + 1; b < p.length; b++) expect(dist(p[a], p[b])).toBeGreaterThan(MIN_GAP * 0.8);
      }
    }
  });

  it('tears along at tuna speed, smoothly, banking into the swerve', () => {
    const [run] = plan(2);
    let maxBank = 0;
    for (let i = 0; i < run.offsets.length; i += 7) {
      let prev = tunaAt(run, i, 0);
      for (let t = 0.05; t < DURATION; t += 0.05) {
        const q = tunaAt(run, i, t);
        const v = dist(q.position, prev.position) / 0.05;
        expect(v).toBeGreaterThan(SPEED * 0.85);
        expect(v).toBeLessThan(SPEED * 1.25);
        expect(Math.abs(q.heading - prev.heading)).toBeLessThan(0.05);
        expect(Math.abs(q.bank - prev.bank)).toBeLessThan(0.05);
        maxBank = Math.max(maxBank, Math.abs(q.bank));
        prev = q;
      }
    }
    expect(maxBank).toBeGreaterThan(0.15);
  });

  it('comes out of the fog, passes close in front, and goes back into it', () => {
    for (let seed = 1; seed < 20; seed++) {
      const [run, cam] = plan(seed, 10);
      let closest = Infinity;
      for (let t = 0; t <= DURATION; t += 0.25) closest = Math.min(closest, dist(tunaAt(run, 0, t).position, cam));
      expect(closest).toBeLessThan(36);
      expect(closest).toBeGreaterThan(8);
      expect(dist(tunaAt(run, 0, 0).position, cam)).toBeGreaterThan(90);
      expect(dist(tunaAt(run, 0, DURATION).position, cam)).toBeGreaterThan(90);
    }
  });

  it('stays in mid-water, under the keel and over the floor', () => {
    for (let seed = 1; seed < 20; seed++) {
      const [run] = plan(seed, 20);
      for (let t = 0; t < DURATION; t += 0.5) {
        for (let i = 0; i < run.offsets.length; i++) {
          const y = tunaAt(run, i, t).position[1];
          expect(y).toBeLessThan(-10);
          expect(y).toBeGreaterThan(FLOOR_CLAMP_Y + TUNA_LENGTH);
        }
      }
    }
  });
});
