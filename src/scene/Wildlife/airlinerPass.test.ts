import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  aircraftAt,
  ELEV_MAX,
  ELEV_MIN,
  engineOffset,
  FAR,
  GAP,
  MAX_AGE,
  NEAR,
  nextGap,
  OFF_CENTRE,
  PASS,
  planFlight,
  SPEED,
  trailAlpha,
  trailPoint,
  trailWidth,
  type Vec3,
} from './airlinerPass';

const cam: Vec3 = [80, 30, 120];
const fwd: Vec3 = [-0.55, -0.25, -0.8];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('planning a flight', () => {
  const rand = mulberry32(2);
  const flights = Array.from({ length: 200 }, () => planFlight(cam, fwd, rand));
  const fl = Math.hypot(fwd[0], fwd[2]);

  it('passes a few kilometres out, ahead and a little above the horizon', () => {
    for (const f of flights) {
      const dx = f.origin[0] - cam[0];
      const dz = f.origin[2] - cam[2];
      const d = Math.hypot(dx, dz);
      expect(d).toBeGreaterThanOrEqual(NEAR - 1e-6);
      expect(d).toBeLessThanOrEqual(FAR + 1e-6);
      const bearing = Math.acos((dx * fwd[0] + dz * fwd[2]) / (d * fl));
      expect(bearing).toBeLessThanOrEqual(OFF_CENTRE + 1e-6);
      const elev = Math.atan2(f.origin[1] - cam[1], d);
      expect(elev).toBeGreaterThanOrEqual(ELEV_MIN - 1e-6);
      expect(elev).toBeLessThanOrEqual(ELEV_MAX + 1e-6);
    }
  });

  it('flies level, across the line of sight, both ways', () => {
    let left = 0;
    for (const f of flights) {
      const dx = f.origin[0] - cam[0];
      const dz = f.origin[2] - cam[2];
      expect(Math.abs(f.dir[0] * dx + f.dir[2] * dz) / Math.hypot(dx, dz)).toBeLessThan(
        1e-9,
      );
      expect(f.dir[1]).toBe(0);
      expect(Math.hypot(...f.dir)).toBeCloseTo(1, 9);
      if (f.dir[0] * fwd[2] - f.dir[2] * fwd[0] > 0) left++;
    }
    expect(left).toBeGreaterThan(50);
    expect(left).toBeLessThan(150);
  });

  it('copes with a camera looking straight down', () => {
    const f = planFlight(cam, [0, -1, 0], mulberry32(1));
    expect(f.origin.every(Number.isFinite)).toBe(true);
  });
});

describe('the aircraft and its trail', () => {
  const f = planFlight(cam, fwd, mulberry32(4));

  it('flies at its speed through its closest point mid-pass', () => {
    expect(aircraftAt(f, PASS / 2)).toEqual(f.origin);
    expect(dist(aircraftAt(f, 10), aircraftAt(f, 11))).toBeCloseTo(SPEED, 6);
  });

  it('starts the trail a short way behind the aircraft', () => {
    const tau = 30;
    const plane = aircraftAt(f, tau);
    const first = trailPoint(f, tau, GAP, 0);
    expect(dist(plane, first)).toBeGreaterThan(SPEED * GAP * 0.9);
    expect(dist(plane, first)).toBeLessThan(SPEED * GAP * 1.2);
    expect(trailAlpha(GAP * 0.5, tau)).toBe(0);
    expect(trailAlpha(GAP + 2, tau)).toBeGreaterThan(0.9);
  });

  it('drifts downwind and sinks as it ages, staying where it was laid', () => {
    // The same bit of trail, seen 20 s later, has moved only with the wind
    const a = trailPoint(f, 30, 5, 0);
    const b = trailPoint(f, 50, 25, 0);
    expect(b[0] - a[0]).toBeCloseTo(6 * 20, 6);
    expect(b[2] - a[2]).toBeCloseTo(3 * 20, 6);
    expect(b[1] - a[1]).toBeCloseTo(-0.5 * 20, 6);
  });

  it('lays two trails that merge as they spread', () => {
    const tau = 70;
    const apart = (age: number) =>
      dist(trailPoint(f, tau, age, -1), trailPoint(f, tau, age, 1));
    expect(apart(GAP)).toBeGreaterThan(15);
    expect(apart(30)).toBeLessThan(trailWidth(30) / 4);
    expect(engineOffset(40)).toBeLessThan(engineOffset(1));
    expect(trailWidth(50)).toBeGreaterThan(trailWidth(1) * 10);
  });

  it('fades away with age, and is never longer than the flight so far', () => {
    expect(trailAlpha(MAX_AGE, 200)).toBe(0);
    expect(trailAlpha(MAX_AGE * 0.9, 200)).toBeLessThan(0.05);
    expect(trailAlpha(20, 10)).toBe(0);
    let prev = 1;
    for (let age = GAP + 1.5; age < MAX_AGE; age += 1) {
      const a = trailAlpha(age, 200);
      expect(a).toBeLessThanOrEqual(prev);
      prev = a;
    }
  });

  it('lays no trail after the aircraft has left', () => {
    expect(trailAlpha(10, PASS + 5)).toBeGreaterThan(0);
    expect(trailAlpha(3, PASS + 5)).toBe(0);
  });

  it('leaves time between flights for the last trail to thin', () => {
    const r = mulberry32(8);
    for (let i = 0; i < 50; i++) expect(nextGap(r)).toBeGreaterThan(PASS);
  });
});
