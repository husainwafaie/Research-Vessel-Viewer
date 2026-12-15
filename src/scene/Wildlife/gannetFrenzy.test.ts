import { describe, it, expect } from 'vitest';
import {
  ENTRY_SPEED, FRENZY_END, birdPath, entries, gannetPoseAt, planFrenzy, type Frenzy,
} from './gannetFrenzy';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import { mulberry32 } from '@lib/random';

const make = (seed: number, count = 18): Frenzy =>
  planFrenzy([80, 30, 120], [-80, -25, -120], count, mulberry32(seed));

describe('gannet frenzy', () => {
  it('moves every bird continuously, never faster than a plunge', () => {
    const f = make(1);
    for (const b of f.birds) {
      let prev = birdPath(f, b, 0);
      for (let t = 0.05; t < f.duration; t += 0.05) {
        const p = birdPath(f, b, t);
        if (p.phase !== 'hidden' && prev.phase !== 'hidden') {
          const v = Math.hypot(...p.position.map((x, i) => x - prev.position[i])) / 0.05;
          expect(v).toBeLessThan(ENTRY_SPEED * 1.1);
        }
        prev = p;
      }
    }
  });

  it('plunges near vertical, fast, wings folded, into the water', () => {
    const f = make(2);
    let dives = 0;
    for (const b of f.birds) {
      for (const d of b.dives) {
        dives++;
        const p = gannetPoseAt(f, b, d.entry - 0.06);
        expect(p.phase).toBe('plunge');
        expect(p.pitch).toBeLessThan(-1.2);
        expect(p.fold).toBeGreaterThan(0.95);
        expect(p.position[1]).toBeLessThan(3);
        expect(birdPath(f, b, d.entry + 0.01).position[1]).toBeLessThanOrEqual(0);
      }
    }
    expect(dives).toBeGreaterThan(f.birds.length * 2);
  });

  it('keeps a steady rain of plunges rather than all at once', () => {
    const e = entries(make(3));
    for (let i = 0; i + 5 < e.length; i++) {
      // Bursts, as in a real frenzy, but never six birds in within a second
      expect(e[i + 5][0] - e[i][0]).toBeGreaterThan(1);
    }
    // And no new plunge once the shoal is gone
    expect(Math.max(...e.map((x) => x[0]))).toBeLessThan(FRENZY_END + 5);
  });

  it('wheels banked over the shoal, well up', () => {
    const f = make(4);
    for (const b of f.birds) {
      const t = b.arrive + 0.5;
      const p = gannetPoseAt(f, b, t);
      if (p.phase !== 'circle') continue;
      expect(p.position[1]).toBeGreaterThan(15);
      expect(Math.abs(p.bank)).toBeGreaterThan(0.25);
      expect(Math.hypot(p.position[0] - f.x, p.position[2] - f.z)).toBeLessThan(25);
    }
  });

  it('happens well clear of the ship, and the flock leaves at the end', () => {
    for (let seed = 1; seed < 15; seed++) {
      const f = make(seed, 8);
      for (const b of f.birds) {
        for (let t = 0; t < f.duration; t += 0.5) {
          const p = birdPath(f, b, t);
          if (p.phase === 'hidden') continue;
          // Never low near the ship: only flying in or out may pass over
          // it, and then well above the mast (25.5 m)
          if (hullValue(p.position[0], p.position[2]) < 4) {
            expect(['inbound', 'depart']).toContain(p.phase);
            expect(p.position[1]).toBeGreaterThan(30);
          }
        }
        const last = birdPath(f, b, b.leave + 24.9);
        expect(Math.hypot(last.position[0] - f.x, last.position[2] - f.z)).toBeGreaterThan(200);
        expect(birdPath(f, b, f.duration + 0.1).phase).toBe('hidden');
      }
    }
  });
});
