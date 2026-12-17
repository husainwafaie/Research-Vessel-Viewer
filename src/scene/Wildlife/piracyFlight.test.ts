import { describe, it, expect } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  BOOBY_LENGTH,
  CATCH_AT,
  CHASE_AT,
  DROP_AT,
  DURATION,
  boobyState,
  fishAt,
  frigateState,
  planPiracy,
  type BirdState,
  type Vec3,
} from './piracyFlight';

const cams: Vec3[] = [
  [0, 18, 60],
  [40, 6, -30],
  [-70, 25, 10],
];
const plan = (seed: number) => planPiracy(cams[seed % cams.length], [0.3, -0.2, -1], mulberry32(seed));
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const birds = (seed: number, t: number): BirdState[] => {
  const p = plan(seed);
  return [boobyState(p, t), frigateState(p, 0, t), frigateState(p, 1, t)];
};

describe('frigatebird piracy', () => {
  it('flies every bird smoothly, above the sea', () => {
    for (let seed = 1; seed < 8; seed++) {
      const p = plan(seed);
      const states = (t: number) => [boobyState(p, t), frigateState(p, 0, t), frigateState(p, 1, t)];
      let prev = states(0);
      for (let t = 0.05; t < DURATION; t += 0.05) {
        const now = states(t);
        now.forEach((b, i) => {
          expect(dist(b.position, prev[i].position) / 0.05).toBeLessThan(26);
          expect(b.position[1]).toBeGreaterThan(3);
          const dh = Math.atan2(Math.sin(b.heading - prev[i].heading), Math.cos(b.heading - prev[i].heading));
          expect(Math.abs(dh)).toBeLessThan(0.3);
          expect(Math.abs(b.bank - prev[i].bank)).toBeLessThan(0.3);
        });
        prev = now;
      }
    }
  }, 30_000);

  it('rides the booby close through the chase, never colliding', () => {
    for (let seed = 1; seed < 8; seed++) {
      for (let t = 0; t < DURATION; t += 0.1) {
        const [b, f0, f1] = birds(seed, t);
        expect(dist(f0.position, f1.position)).toBeGreaterThan(1.5);
        expect(dist(b.position, f1.position)).toBeGreaterThan(1.5);
        if (t < CATCH_AT - 0.4) expect(dist(b.position, f0.position)).toBeGreaterThan(1.2);
        if (t > CHASE_AT[0] + 0.5 && t < DROP_AT) expect(dist(b.position, f0.position)).toBeLessThan(6);
        if (t > CHASE_AT[1] + 0.5 && t < DROP_AT) expect(dist(b.position, f1.position)).toBeLessThan(10);
      }
    }
  });

  it('carries the fish, drops it, and the frigatebird snatches it from the air', () => {
    for (let seed = 1; seed < 8; seed++) {
      const p = plan(seed);
      let prev = fishAt(p, 0);
      expect(prev.holder).toBe('booby');
      for (let t = 0.02; t < DURATION; t += 0.02) {
        const f = fishAt(p, t);
        // Never a jump, through the drop and the catch alike
        expect(dist(f.position, prev.position)).toBeLessThan(0.6);
        if (f.holder !== 'frigate') expect(f.position[1]).toBeGreaterThan(2);
        prev = f;
      }
      expect(fishAt(p, DROP_AT + 0.5).holder).toBe('air');
      expect(fishAt(p, CATCH_AT + 0.01).holder).toBe('frigate');
      // It was falling free: well below the booby by the catch
      expect(boobyState(p, CATCH_AT).position[1] - fishAt(p, CATCH_AT - 0.01).position[1]).toBeGreaterThan(BOOBY_LENGTH);
    }
  });

  it('comes from and goes off into the distance', () => {
    for (let seed = 1; seed < 8; seed++) {
      const cam = cams[seed % cams.length];
      const [b0] = birds(seed, 0);
      const end = birds(seed, DURATION);
      expect(dist(b0.position, cam)).toBeGreaterThan(120);
      end.forEach((b) => expect(dist(b.position, cam)).toBeGreaterThan(110));
    }
  });
});
