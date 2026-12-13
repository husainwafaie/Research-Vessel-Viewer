import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import {
  BELOW_MAX,
  BELOW_MIN,
  burstDuration,
  FAR,
  flightAt,
  flightDuration,
  flightXZ,
  HULL_CLEARANCE,
  NEAR,
  pathClear,
  planBurst,
  RISE,
  RUN_DEPTH,
  SCATTER,
  type FlyingFish,
} from './flyingFishFlight';

const fish: FlyingFish = {
  x: 40,
  z: 0,
  dx: 0,
  dz: 1,
  delay: 0.5,
  speed: 15,
  glides: [
    { duration: 3, height: 1.2 },
    { duration: 2, height: 0.9 },
  ],
};

describe('flightAt', () => {
  it('runs rise → glide → taxi → glide → dive → done, in order', () => {
    const order: string[] = [];
    for (let t = 0; t < 10; t += 0.01) {
      const p = flightAt(fish, t).phase;
      if (order[order.length - 1] !== p) order.push(p);
    }
    expect(order).toEqual(['rise', 'glide', 'taxi', 'glide', 'dive', 'done']);
  });

  it('is in the air only while gliding, and never deeper than the run-up', () => {
    for (let t = 0; t < 10; t += 0.005) {
      const s = flightAt(fish, t);
      if (s.phase === 'glide') expect(s.y).toBeGreaterThanOrEqual(0);
      else if (s.phase !== 'taxi') expect(s.y).toBeLessThanOrEqual(1e-9);
      expect(s.y).toBeGreaterThanOrEqual(-RUN_DEPTH - 1e-9);
    }
  });

  it('peaks at each glide’s height', () => {
    const peaks = [0, 0];
    for (let t = 0; t < 10; t += 0.002) {
      const s = flightAt(fish, t);
      if (s.phase === 'glide') peaks[s.glide] = Math.max(peaks[s.glide], s.y);
    }
    expect(peaks[0]).toBeCloseTo(1.2, 2);
    expect(peaks[1]).toBeCloseTo(0.9, 2);
  });

  it('leaves and re-enters the water smoothly: height and climb continuous', () => {
    const exit = fish.delay + RISE;
    const before = flightAt(fish, exit - 1e-6);
    const after = flightAt(fish, exit + 1e-6);
    expect(after.y - before.y).toBeCloseTo(0, 4);
    expect(after.vy - before.vy).toBeCloseTo(0, 2);
    expect(after.vy).toBeGreaterThan(0);

    const entry = fish.delay + flightDuration(fish) - 0.7; // DIVE
    const a = flightAt(fish, entry - 1e-6);
    const b = flightAt(fish, entry + 1e-6);
    expect(b.y - a.y).toBeCloseTo(0, 4);
    expect(b.vy - a.vy).toBeCloseTo(0, 2);
    expect(b.vy).toBeLessThan(0);
  });

  it('matches its reported climb rate', () => {
    const dt = 1e-4;
    for (let t = 0.6; t < 9; t += 0.137) {
      const s = flightAt(fish, t);
      const n = flightAt(fish, t + dt);
      if (s.phase !== n.phase || s.glide !== n.glide) continue;
      expect((n.y - s.y) / dt).toBeCloseTo(s.vy, 1);
    }
  });

  it('flies forward the whole way, slowing down', () => {
    let prev = flightAt(fish, 0);
    for (let t = 0.05; t < fish.delay + flightDuration(fish); t += 0.05) {
      const s = flightAt(fish, t);
      if (t > fish.delay) expect(s.distance).toBeGreaterThan(prev.distance);
      expect(s.speed).toBeLessThanOrEqual(prev.speed + 1e-9);
      prev = s;
    }
  });

  it('breaks the surface at its own launch point', () => {
    const s = flightAt(fish, fish.delay + RISE);
    const [x, z] = flightXZ(fish, s);
    expect(x).toBeCloseTo(fish.x, 6);
    expect(z).toBeCloseTo(fish.z, 6);
  });
});

describe('planBurst', () => {
  it('is deterministic for a seed', () => {
    const a = planBurst([100, 20, 100], [-1, -0.2, -1], 10, mulberry32(4));
    const b = planBurst([100, 20, 100], [-1, -0.2, -1], 10, mulberry32(4));
    expect(a).toEqual(b);
  });

  it('puts the burst ahead of the camera, within range', () => {
    const rand = mulberry32(9);
    for (let k = 0; k < 40; k++) {
      const cam: [number, number, number] = [150, 25, 0];
      const school = planBurst(cam, [-1, -0.3, 0], 8, rand);
      for (const f of school) {
        const ahead = cam[0] - f.x; // forward is −X
        expect(ahead).toBeGreaterThan(NEAR * Math.cos(0.25) - SCATTER - 1);
        expect(Math.hypot(f.x - cam[0], f.z - cam[2])).toBeLessThan(FAR + SCATTER + 1);
      }
    }
  });

  it('lands the burst on sea the camera can see, below the view centre', () => {
    const rand = mulberry32(3);
    const pitch = 0.2; // looking ~11° down from 30 m up
    const cam: [number, number, number] = [0, 30, 0];
    const fwd: [number, number, number] = [0, -Math.sin(pitch), -Math.cos(pitch)];
    for (let k = 0; k < 40; k++) {
      for (const f of planBurst(cam, fwd, 6, rand)) {
        const d = Math.hypot(f.x, f.z);
        // Between the rays BELOW_MIN and BELOW_MAX under the centre, ± scatter
        expect(d).toBeLessThan(30 / Math.tan(pitch + BELOW_MIN) + SCATTER + 1);
        expect(d).toBeGreaterThan(30 / Math.tan(pitch + BELOW_MAX) - SCATTER - 1);
      }
    }
  });

  it('flies the school across the view, not toward or away from it', () => {
    const rand = mulberry32(2);
    for (let k = 0; k < 40; k++) {
      for (const f of planBurst([150, 25, 0], [-1, 0, 0], 8, rand)) {
        // Forward is −X: travel mostly along ±Z
        expect(Math.abs(f.dx)).toBeLessThan(Math.sin(0.36));
      }
    }
  });

  it('never launches near, or flies into, the ship — even aimed straight at it', () => {
    const rand = mulberry32(17);
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2;
      const cam: [number, number, number] = [Math.cos(a) * 45, 20, Math.sin(a) * 45];
      for (const f of planBurst(cam, [-cam[0], -20, -cam[2]], 10, rand)) {
        expect(hullValue(f.x, f.z)).toBeGreaterThanOrEqual(HULL_CLEARANCE - 1e-6);
        expect(pathClear(f)).toBe(true);
      }
    }
  });

  it('ends the burst once its last fish is under', () => {
    const school = planBurst([0, 20, 120], [0, 0, -1], 10, mulberry32(5));
    const end = burstDuration(school);
    for (const f of school) expect(flightAt(f, end).phase).toBe('done');
  });
});
