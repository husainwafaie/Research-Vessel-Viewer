import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  APPROACH,
  CRUISE_SPEED,
  DIVE_HEIGHT,
  DURATION,
  flightAt,
  flightClear,
  PLUNGE,
  planDive,
  pelicanPoseAt,
  type PelicanDive,
} from './pelicanDive';

const dive: PelicanDive = { x: 60, z: 20, dx: 0, dz: -1 };

describe('flightAt', () => {
  it('runs every phase, in order', () => {
    const order: string[] = [];
    for (let t = 0; t <= DURATION + 1; t += 0.01) {
      const p = flightAt(t).phase;
      if (order[order.length - 1] !== p) order.push(p);
    }
    expect(order).toEqual(['approach', 'plunge', 'under', 'float', 'takeoff', 'climb', 'done']);
  });

  it('moves continuously — no jumps between phases', () => {
    const dt = 0.002;
    let prev = flightAt(0);
    for (let t = dt; t < DURATION; t += dt) {
      const cur = flightAt(t);
      expect(Math.abs(cur.s - prev.s)).toBeLessThan(dt * 20);
      expect(Math.abs(cur.y - prev.y)).toBeLessThan(dt * 20);
      prev = cur;
    }
  });

  it('hits the water at the dive point, at plunge speed', () => {
    const hit = flightAt(APPROACH + PLUNGE - 1e-6);
    expect(hit.s).toBeCloseTo(0, 3);
    expect(hit.y).toBeCloseTo(0, 3);
    // Free fall from DIVE_HEIGHT: √(2gh) ≈ 16.6 m/s, ~60 km/h
    expect(-hit.vy).toBeCloseTo(Math.sqrt(2 * 9.8 * DIVE_HEIGHT), 1);
  });

  it('is under water only in the "under" phase, and airborne in the air phases', () => {
    for (let t = 0; t < DURATION; t += 0.05) {
      const f = flightAt(t);
      if (f.phase === 'under') expect(f.y).toBeLessThanOrEqual(0);
      else expect(f.y).toBeGreaterThanOrEqual(-1e-9);
      if (f.phase === 'approach' || f.phase === 'climb') expect(f.y).toBeGreaterThan(2.9);
    }
  });

  it('matches its own climb rate in the air', () => {
    const dt = 1e-4;
    for (let t = 0.3; t < DURATION; t += 0.29) {
      const a = flightAt(t);
      const b = flightAt(t + dt);
      if (a.phase !== b.phase || !['plunge', 'takeoff', 'climb'].includes(a.phase)) continue;
      expect((b.y - a.y) / dt).toBeCloseTo(a.vy, 1);
      expect((b.s - a.s) / dt).toBeCloseTo(a.vs, 1);
    }
  });

  it('leaves at cruise height and speed', () => {
    const end = flightAt(DURATION - 1e-6);
    expect(end.y).toBeCloseTo(DIVE_HEIGHT, 2);
    expect(end.vs).toBeCloseTo(CRUISE_SPEED, 6);
  });
});

describe('pelicanPoseAt', () => {
  it('folds its wings through the plunge and spreads them to take off', () => {
    expect(pelicanPoseAt(dive, APPROACH - 0.1).fold).toBe(0);
    expect(pelicanPoseAt(dive, APPROACH + PLUNGE - 0.01).fold).toBeCloseTo(1, 6);
    const takeoff = pelicanPoseAt(dive, APPROACH + PLUNGE + 1.2 + 5 + 1);
    expect(takeoff.phase).toBe('takeoff');
    expect(takeoff.fold).toBe(0);
    expect(takeoff.flap).toBe(1);
  });

  it('points nose-down into the water', () => {
    expect(pelicanPoseAt(dive, APPROACH + PLUNGE - 0.01).pitch).toBeLessThan(-1);
  });
});

describe('planDive', () => {
  it('is deterministic for a seed', () => {
    expect(planDive([140, 30, 100], [-1, -0.3, -0.7], mulberry32(3))).toEqual(
      planDive([140, 30, 100], [-1, -0.3, -0.7], mulberry32(3)),
    );
  });

  it('only ever plans flights that stay clear of the ship', () => {
    const rand = mulberry32(8);
    let planned = 0;
    for (let k = 0; k < 80; k++) {
      const a = (k / 80) * Math.PI * 2;
      const cam: [number, number, number] = [Math.cos(a) * 150, 30, Math.sin(a) * 150];
      const d = planDive(cam, [-cam[0], -30, -cam[2]], rand);
      if (!d) continue;
      planned++;
      expect(flightClear(d)).toBe(true);
    }
    // From the default orbit, a clear line is nearly always found
    expect(planned).toBeGreaterThan(70);
  });

  it('dives on sea in front of the camera', () => {
    const rand = mulberry32(1);
    for (let k = 0; k < 30; k++) {
      const d = planDive([0, 30, 150], [0, -0.3, -1], rand);
      if (!d) continue;
      expect(d.z).toBeLessThan(150 - 25); // ahead (−Z)
    }
  });
});
