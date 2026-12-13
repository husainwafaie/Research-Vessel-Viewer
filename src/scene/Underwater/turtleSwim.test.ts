import { describe, expect, it } from 'vitest';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import {
  BREATH_Y,
  BREATHE,
  createTurtles,
  CRUISE_Y,
  CYCLE,
  depthAt,
  SHELL_TOP,
  SWIM_SPEED,
  turtlePoseAt,
} from './turtleSwim';

const turtles = createTurtles(3);

describe('depthAt', () => {
  it('cruises, rises, breathes and dives, every cycle', () => {
    const t0 = turtles[0];
    const order: string[] = [];
    for (let t = 0; t < CYCLE * 2; t += 0.05) {
      const p = depthAt(t0, t).phase;
      if (order[order.length - 1] !== p) order.push(p);
    }
    expect(order.filter((p) => p === 'breathe')).toHaveLength(2);
    const i = order.indexOf('breathe');
    expect(order[i - 1]).toBe('rise');
    expect(order[i + 1]).toBe('dive');
  });

  it('changes depth smoothly and matches its own rate', () => {
    const dt = 0.01;
    for (const tt of turtles) {
      let prev = depthAt(tt, 0);
      for (let t = dt; t < CYCLE * 1.5; t += dt) {
        const cur = depthAt(tt, t);
        expect(Math.abs(cur.y - prev.y)).toBeLessThan(dt * 2);
        expect(Math.abs((cur.y - prev.y) / dt - prev.vy)).toBeLessThan(0.02);
        prev = cur;
      }
    }
  });

  it('stays below the surface, but puts its shell out of it to breathe', () => {
    for (const tt of turtles) {
      for (let t = 0; t < CYCLE; t += 0.1) {
        const d = depthAt(tt, t);
        expect(d.y).toBeLessThanOrEqual(BREATH_Y + 1e-9);
        expect(d.y).toBeGreaterThanOrEqual(CRUISE_Y - 1e-9);
        if (d.phase === 'breathe') expect(d.y + SHELL_TOP).toBeGreaterThan(0);
      }
    }
    expect(BREATHE).toBeGreaterThan(3);
  });

  it('staggers the turtles, so they don’t surface together', () => {
    const at = turtles.map((tt) => {
      let t = 0;
      while (depthAt(tt, t).phase !== 'breathe') t += 0.1;
      return t;
    });
    at.sort((a, b) => a - b);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(BREATHE);
  });
});

describe('turtlePoseAt', () => {
  it('swims clear of the hull, at its cruise speed', () => {
    for (const tt of turtles) {
      let prev = turtlePoseAt(tt, 0);
      let dist = 0;
      for (let t = 0.2; t < 200; t += 0.2) {
        const p = turtlePoseAt(tt, t);
        expect(hullValue(p.position[0], p.position[2])).toBeGreaterThan(2);
        dist += Math.hypot(p.position[0] - prev.position[0], p.position[2] - prev.position[2]);
        prev = p;
      }
      expect(dist / 200).toBeCloseTo(SWIM_SPEED, 1);
    }
  });

  it('heads the way it swims', () => {
    for (const tt of turtles) {
      for (let t = 0; t < 100; t += 4.3) {
        const a = turtlePoseAt(tt, t);
        const b = turtlePoseAt(tt, t + 0.05);
        const dx = b.position[0] - a.position[0];
        const dz = b.position[2] - a.position[2];
        // Forward for yaw ψ (0 faces −Z) is (−sin ψ, −cos ψ)
        const dot = (-Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz) / Math.hypot(dx, dz);
        expect(dot).toBeGreaterThan(0.99);
      }
    }
  });

  it('noses up as it climbs and down as it dives', () => {
    const tt = turtles[1];
    for (let t = 0; t < CYCLE; t += 0.25) {
      const p = turtlePoseAt(tt, t);
      if (p.phase === 'rise' && depthAt(tt, t).vy > 0.05) expect(p.pitch).toBeGreaterThan(0);
      if (p.phase === 'dive' && depthAt(tt, t).vy < -0.05) expect(p.pitch).toBeLessThan(0);
    }
  });
});
