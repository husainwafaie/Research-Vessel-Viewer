import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  anchorFor,
  crawlAt,
  floorAt,
  FLEE_RADIUS,
  HOME,
  HOME_RANGE,
  JET_LIFT,
  JET_MAX,
  JET_MIN,
  jetAt,
  planJet,
  spooked,
  WANDER_X,
  WANDER_Z,
} from './octopusLife';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

describe('crawlAt', () => {
  it('creeps round its anchor on the floor, slowly', () => {
    for (let t = 0; t < 600; t += 1.7) {
      const p = crawlAt(HOME, t);
      expect(Math.abs(p.position[0] - HOME[0])).toBeLessThanOrEqual(WANDER_X + 1e-9);
      expect(Math.abs(p.position[2] - HOME[1])).toBeLessThanOrEqual(WANDER_Z + 1e-9);
      expect(p.position[1]).toBeCloseTo(floorAt(p.position[0], p.position[2]), 9);
      expect(p.speed).toBeLessThan(0.2);
    }
  });

  it('heads the way it crawls', () => {
    for (let t = 0; t < 300; t += 7.3) {
      const a = crawlAt(HOME, t);
      const b = crawlAt(HOME, t + 0.1);
      const dx = b.position[0] - a.position[0];
      const dz = b.position[2] - a.position[2];
      if (Math.hypot(dx, dz) < 1e-4) continue;
      const dot = (-Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz) / Math.hypot(dx, dz);
      expect(dot).toBeGreaterThan(0.99);
    }
  });

  it('picks up crawling from wherever it lands, without a jump', () => {
    const t = 123.4;
    const landed: [number, number] = [10, 20];
    const p = crawlAt(anchorFor(landed, t), t);
    expect(p.position[0]).toBeCloseTo(10, 9);
    expect(p.position[2]).toBeCloseTo(20, 9);
  });
});

describe('spooked', () => {
  it('reacts only inside the flee radius', () => {
    const octopus: [number, number, number] = [0, -53, 0];
    expect(spooked(octopus, [FLEE_RADIUS - 0.1, FLOOR_CLAMP_Y, 0])).toBe(true);
    expect(spooked(octopus, [FLEE_RADIUS + 0.1, FLOOR_CLAMP_Y, 0])).toBe(false);
    expect(spooked(octopus, [0, FLOOR_CLAMP_Y + FLEE_RADIUS - 0.1, 0])).toBe(true);
    expect(spooked(octopus, [0, FLOOR_CLAMP_Y + FLEE_RADIUS + 0.1, 0])).toBe(false);
  });

  it('can be reached by a camera held up by the floor clamp', () => {
    const octopus: [number, number, number] = [HOME[0], floorAt(HOME[0], HOME[1]), HOME[1]];
    const beside: [number, number, number] = [HOME[0] + 4, FLOOR_CLAMP_Y, HOME[1]];
    expect(beside[1] - octopus[1]).toBeGreaterThan(4);
    expect(spooked(octopus, beside)).toBe(true);
  });
});

describe('planJet', () => {
  it('flees away from the camera, a jet-length away', () => {
    const rand = mulberry32(3);
    for (let k = 0; k < 50; k++) {
      const a = (k / 50) * Math.PI * 2;
      const from: [number, number] = [HOME[0], HOME[1]];
      const cam: [number, number, number] = [
        from[0] + Math.cos(a) * 4,
        -48,
        from[1] + Math.sin(a) * 4,
      ];
      const jet = planJet(from, cam, rand);
      const dx = jet.to[0] - from[0];
      const dz = jet.to[1] - from[1];
      // Away from the camera
      expect(dx * Math.cos(a) + dz * Math.sin(a)).toBeLessThan(0);
      const d = Math.hypot(dx, dz);
      expect(d).toBeGreaterThanOrEqual(JET_MIN - 1e-9);
      expect(d).toBeLessThanOrEqual(JET_MAX + 1e-9);
    }
  });

  it('never strays far from home, however it is chased', () => {
    const rand = mulberry32(8);
    let at: [number, number] = [HOME[0], HOME[1]];
    for (let k = 0; k < 200; k++) {
      // A camera always coming from the same side drives it one way
      const jet = planJet(at, [at[0] - 3, -48, at[1] - 3], rand);
      at = jet.to;
      expect(Math.hypot(at[0] - HOME[0], at[1] - HOME[1])).toBeLessThanOrEqual(
        HOME_RANGE + 1e-6,
      );
    }
  });
});

describe('jetAt', () => {
  const jet = { from: [0, 0] as [number, number], to: [8, 3] as [number, number] };

  it('leaves from the start and settles on the floor at the end', () => {
    const a = jetAt(jet, 0);
    const b = jetAt(jet, 1);
    expect(a.position[0]).toBeCloseTo(0, 9);
    expect(a.position[1]).toBeCloseTo(floorAt(0, 0), 9);
    expect(b.position[0]).toBeCloseTo(8, 9);
    expect(b.position[1]).toBeCloseTo(floorAt(8, 3), 9);
    expect(b.done).toBe(true);
    expect(b.streamline).toBeCloseTo(0, 9);
  });

  it('lifts off the bottom, never through it, and moves smoothly', () => {
    let prev = jetAt(jet, 0);
    for (let u = 0.005; u <= 1; u += 0.005) {
      const p = jetAt(jet, u);
      const floor = floorAt(p.position[0], p.position[2]);
      expect(p.position[1]).toBeGreaterThanOrEqual(floor - 1e-9);
      expect(p.position[1] - floor).toBeLessThanOrEqual(JET_LIFT + 1e-9);
      expect(
        Math.hypot(
          p.position[0] - prev.position[0],
          p.position[1] - prev.position[1],
          p.position[2] - prev.position[2],
        ),
      ).toBeLessThan(0.2);
      prev = p;
    }
  });

  it('streamlines for the burst and spreads its arms to land', () => {
    expect(jetAt(jet, 0.3).streamline).toBe(1);
    expect(jetAt(jet, 0.95).streamline).toBeLessThan(0.1);
  });
});
