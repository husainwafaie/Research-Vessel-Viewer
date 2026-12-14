import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  BUILD,
  DECAY,
  DRIFT_SPEED,
  FAR,
  GAP_MIN,
  LIFE,
  MATURE,
  NEAR,
  nextGap,
  OFF_CENTRE_MAX,
  OFF_CENTRE_MIN,
  planSquall,
  squallAt,
} from './squallLife';

describe('planSquall', () => {
  it('sits well out, off to one side of the view centre', () => {
    const rand = mulberry32(4);
    for (let k = 0; k < 200; k++) {
      const a = (k / 200) * Math.PI * 2;
      const cam: [number, number, number] = [30, 12, -20];
      const fwd: [number, number, number] = [Math.cos(a), -0.2, Math.sin(a)];
      const s = planSquall(cam, fwd, rand);
      const dx = s.x - cam[0];
      const dz = s.z - cam[2];
      const d = Math.hypot(dx, dz);
      expect(d).toBeGreaterThanOrEqual(NEAR - 1e-9);
      expect(d).toBeLessThanOrEqual(FAR + 1e-9);
      const off = Math.acos((dx * Math.cos(a) + dz * Math.sin(a)) / d);
      expect(off).toBeGreaterThan(OFF_CENTRE_MIN - 1e-6);
      expect(off).toBeLessThan(OFF_CENTRE_MAX + 1e-6);
    }
  });

  it('drifts across the line of sight and away from the view centre', () => {
    const rand = mulberry32(9);
    for (let k = 0; k < 100; k++) {
      const s = planSquall([0, 10, 0], [0, 0, -1], rand);
      const toward = Math.hypot(s.x, s.z);
      // Perpendicular to the line of sight
      expect(Math.abs(s.dx * s.x + s.dz * s.z) / toward).toBeLessThan(1e-9);
      // Moving further off-centre (the view looks down −Z)
      expect(Math.sign(s.dx)).toBe(Math.sign(s.x));
    }
  });
});

describe('squallAt', () => {
  const s = planSquall([0, 10, 0], [0, 0, -1], mulberry32(2));

  it('builds the cloud before any rain falls', () => {
    const early = squallAt(s, BUILD * 0.3);
    expect(early.cloud).toBeGreaterThan(0.4);
    expect(early.rain).toBe(0);
    expect(early.reach).toBe(0);
  });

  it('rains all the way to the sea while mature', () => {
    const m = squallAt(s, BUILD + MATURE / 2);
    expect(m.phase).toBe('mature');
    expect([m.cloud, m.reach, m.rain]).toEqual([1, 1, 1]);
  });

  it('stops raining before the cloud fades, and is gone at the end', () => {
    const d = squallAt(s, BUILD + MATURE + DECAY * 0.55);
    expect(d.rain).toBeLessThan(0.2);
    expect(d.cloud).toBeGreaterThan(0.6);
    const end = squallAt(s, LIFE);
    expect(end.phase).toBe('gone');
    expect(end.cloud).toBe(0);
    expect(end.rain).toBe(0);
  });

  it('never pops: everything changes smoothly', () => {
    let last = squallAt(s, 0);
    expect(last.cloud).toBe(0);
    for (let t = 0.05; t <= LIFE; t += 0.05) {
      const now = squallAt(s, t);
      for (const k of ['cloud', 'reach', 'rain'] as const) {
        expect(Math.abs(now[k] - last[k])).toBeLessThan(0.02);
      }
      last = now;
    }
  });

  it('drifts at a steady speed along its course', () => {
    const a = squallAt(s, 10).centre;
    const b = squallAt(s, 20).centre;
    expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeCloseTo(DRIFT_SPEED * 10, 6);
  });
});

describe('nextGap', () => {
  it('waits for this squall to end and a pause after', () => {
    const rand = mulberry32(1);
    for (let k = 0; k < 50; k++) expect(nextGap(rand)).toBeGreaterThanOrEqual(LIFE + GAP_MIN);
  });
});
