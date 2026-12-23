import { describe, expect, it } from 'vitest';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  DURATION,
  REST,
  RUN,
  SPACING,
  TAKEOFF_SPREAD,
  shearwaterAt,
  shearwaterState,
  testRaft,
} from './shearwaterFlight';

const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

describe('shearwater raft', () => {
  it('rests as a loose raft clear of the hull, birds never on top of one another', () => {
    for (const seed of seeds) {
      const plan = testRaft(seed);
      expect(plan.birds.length).toBeGreaterThan(40);
      const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
      for (const b of plan.birds) {
        expect(Math.pow(Math.abs(b.x) / (A + 10), P) + Math.pow(Math.abs(b.z) / (B + 10), P)).toBeGreaterThan(1);
        const p = shearwaterState(plan, b, REST - 1);
        expect(p.phase).toBe('rest');
        expect(p.fold).toBe(1);
      }
      let nearest = Infinity;
      for (let i = 0; i < plan.birds.length; i++)
        for (let j = i + 1; j < plan.birds.length; j++) {
          const a = plan.birds[i];
          const c = plan.birds[j];
          nearest = Math.min(nearest, Math.hypot(a.x - c.x, a.z - c.z));
        }
      expect(nearest).toBeGreaterThanOrEqual(SPACING - 1e-6);
    }
  });

  it('lifts off head first, each bird running into the wind then flying low over the sea', () => {
    for (const seed of seeds) {
      const plan = testRaft(seed);
      const into: [number, number] = [-Math.sin(plan.heading), -Math.cos(plan.heading)];
      const upwind = (b: { x: number; z: number }) => b.x * into[0] + b.z * into[1];
      // The most upwind birds go before the most downwind
      const sorted = [...plan.birds].sort((a, b) => upwind(b) - upwind(a));
      const head = sorted.slice(0, 8).reduce((s, b) => s + b.takeoff, 0) / 8;
      const tail = sorted.slice(-8).reduce((s, b) => s + b.takeoff, 0) / 8;
      expect(head).toBeLessThan(tail - 1.5);
      for (const b of plan.birds) {
        expect(b.takeoff).toBeGreaterThanOrEqual(REST);
        expect(b.takeoff).toBeLessThanOrEqual(REST + TAKEOFF_SPREAD);
        const run = shearwaterState(plan, b, b.takeoff + RUN * 0.5);
        expect(run.phase).toBe('run');
        expect(run.position[1]).toBeLessThan(0.3);
        // Moving into the wind on its run
        const p0 = shearwaterAt(plan, b, b.takeoff + 0.3);
        const p1 = shearwaterAt(plan, b, b.takeoff + 1.0);
        expect((p1[0] - p0[0]) * into[0] + (p1[2] - p0[2]) * into[1]).toBeGreaterThan(1);
        // Then low over the waves: never above 5 m, never into the sea
        let lo = Infinity;
        let hi = -Infinity;
        for (let t = b.takeoff + RUN + 3; t < DURATION; t += 0.5) {
          const y = shearwaterAt(plan, b, t)[1];
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        expect(lo).toBeGreaterThan(0.4);
        expect(hi).toBeLessThan(5);
      }
    }
  });

  it('shears: banks hard from one side to the other, and moves smoothly throughout', () => {
    const plan = testRaft(3);
    const b = plan.birds[0];
    let left = 0;
    let right = 0;
    let prev = shearwaterAt(plan, b, 0);
    let finite = true;
    let step = 0;
    for (let t = 0.02; t < DURATION; t += 0.02) {
      const s = shearwaterState(plan, b, t);
      if (s.bank > 0.6) left++;
      if (s.bank < -0.6) right++;
      finite &&= [...s.position, s.heading, s.bank, s.pitch, s.flap].every(Number.isFinite);
      const p = s.position;
      step = Math.max(step, Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
      prev = p;
    }
    expect(finite).toBe(true);
    expect(step).toBeLessThan(0.5);
    expect(left).toBeGreaterThan(20);
    expect(right).toBeGreaterThan(20);
  });

  it('flocks rather than crowds: birds keep clear of one another in flight', () => {
    for (const seed of seeds) {
      const plan = testRaft(seed);
      let close = 0;
      let pairs = 0;
      for (let t = REST + TAKEOFF_SPREAD + 3; t < DURATION; t += 2) {
        const ps = plan.birds.map((b) => shearwaterAt(plan, b, t));
        for (let i = 0; i < ps.length; i++)
          for (let j = i + 1; j < ps.length; j++) {
            pairs++;
            if (Math.hypot(ps[i][0] - ps[j][0], ps[i][1] - ps[j][1], ps[i][2] - ps[j][2]) < 0.6) close++;
          }
      }
      expect(close / pairs).toBeLessThan(0.002);
    }
  });
});
