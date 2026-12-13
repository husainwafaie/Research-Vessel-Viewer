import { describe, expect, it } from 'vitest';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  createPod,
  exitSpeed,
  GRAVITY,
  leapHeight,
  LOOP_LENGTH,
  loopAt,
  MAX_LATERAL,
  memberTrack,
  porpoiseAt,
  seaLeapFactor,
  SWIM_SPEED,
} from './dolphinSwim';

describe('loopAt', () => {
  it('closes on itself', () => {
    const a = loopAt(0);
    const b = loopAt(LOOP_LENGTH);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
  });

  it('is parametrised by distance, so the pod swims at constant speed', () => {
    for (let s = 0; s < LOOP_LENGTH; s += 7.3) {
      const a = loopAt(s);
      const b = loopAt(s + 0.5);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(0.5, 2);
    }
  });

  it('gives a unit tangent along the direction of travel', () => {
    for (let s = 0; s < LOOP_LENGTH; s += 11) {
      const p = loopAt(s);
      const q = loopAt(s + 0.1);
      expect(Math.hypot(p.dx, p.dz)).toBeCloseTo(1, 6);
      expect((q.x - p.x) * p.dx + (q.z - p.z) * p.dz).toBeGreaterThan(0);
    }
  });
});

describe('pod formation', () => {
  it('is deterministic for a seed', () => {
    expect(createPod(6, 3)).toEqual(createPod(6, 3));
  });

  it('keeps every animal well clear of the hull', () => {
    const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
    for (const m of createPod(8)) {
      expect(Math.abs(m.lateral)).toBeLessThanOrEqual(MAX_LATERAL);
      for (let t = 0; t < LOOP_LENGTH / SWIM_SPEED; t += 0.25) {
        const p = memberTrack(m, t);
        // Superellipse value: 1 on the waterline, > 1 outside it
        const outside = Math.pow(Math.abs(p.x / A), P) + Math.pow(Math.abs(p.z / B), P);
        expect(outside).toBeGreaterThan(4);
      }
    }
  });
});

describe('porpoiseAt', () => {
  const pod = createPod(5);

  it('is continuous in height and climb rate, through every surface crossing', () => {
    const dt = 1 / 120;
    for (const m of pod) {
      let prev = porpoiseAt(m, 0, 1);
      for (let t = dt; t < 30; t += dt) {
        const cur = porpoiseAt(m, t, 1);
        expect(Math.abs(cur.y - prev.y)).toBeLessThan(0.08);
        expect(Math.abs(cur.vy - prev.vy)).toBeLessThan(0.15);
        prev = cur;
      }
    }
  });

  it('is airborne exactly when above the surface', () => {
    for (const m of pod) {
      for (let t = 0; t < 60; t += 0.037) {
        const p = porpoiseAt(m, t, 1);
        if (p.airborne) expect(p.y).toBeGreaterThanOrEqual(-1e-9);
        else expect(p.y).toBeLessThanOrEqual(1e-9);
      }
    }
  });

  it('reaches each leap’s apex height', () => {
    const m = pod[0];
    // Search one cycle finely for its peak
    const cycle = 4;
    const start = cycle * m.period - m.offset;
    let peak = -Infinity;
    for (let t = start; t < start + m.period; t += 1 / 1000) peak = Math.max(peak, porpoiseAt(m, t, 1).y);
    expect(peak).toBeCloseTo(leapHeight(m, cycle, 1), 3);
  });

  it('leaps higher in rougher seas', () => {
    expect(seaLeapFactor(2)).toBeGreaterThan(seaLeapFactor(1));
    expect(seaLeapFactor(1)).toBeGreaterThan(seaLeapFactor(0.2));
    expect(leapHeight(pod[1], 3, seaLeapFactor(2))).toBeGreaterThan(leapHeight(pod[1], 3, seaLeapFactor(1)));
  });

  it('launches at the projectile speed for its apex', () => {
    expect(exitSpeed(1.2) ** 2 / (2 * GRAVITY)).toBeCloseTo(1.2, 9);
  });
});
