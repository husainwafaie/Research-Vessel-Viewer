import { describe, expect, it } from 'vitest';
import { shipToWorld, type Vec3 } from './droneMission';
import {
  ASCENT,
  BALLOON_D,
  BOX,
  climbed,
  CLOSED,
  CYCLE,
  drifted,
  INFLATE,
  LAUNCHER,
  launchAt,
  LINE,
  OPENING,
  RELEASE,
  SHUT_AFTER,
  SHUTTING,
  UNWIND,
  WIND_DECK,
  windAt,
  WIND_DIR,
} from './balloonLaunch';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const k = 3; // a later cycle, so the ship's motion is not at its t = 0 pose
const at = (c: number) => launchAt(k * CYCLE + c);

describe('ascent and drift', () => {
  it('climbs from rest, speeding up to the steady ascent rate', () => {
    expect(climbed(0)).toBe(0);
    const v = (tau: number) => (climbed(tau + 1e-3) - climbed(tau)) / 1e-3;
    expect(v(0)).toBeLessThan(0.01);
    expect(v(30)).toBeCloseTo(ASCENT, 2);
    for (let tau = 0; tau < 60; tau += 1) expect(v(tau + 1)).toBeGreaterThan(v(tau));
  });

  it('drifts with the wind, faster as it climbs', () => {
    expect(drifted(0)).toBe(0);
    const v = (tau: number) => (drifted(tau + 1e-3) - drifted(tau)) / 1e-3;
    // Sheltered by the ship at first, then into the wind
    expect(v(0)).toBeLessThan(0.05);
    expect(v(20)).toBeGreaterThan(WIND_DECK);
    expect(v(60)).toBeGreaterThan(v(20));
  });

  it('matches the wind integrated numerically', () => {
    let x = 0;
    const dt = 1e-3;
    for (let tau = 0; tau < 40; tau += dt) x += windAt(climbed(tau + dt / 2)) * dt;
    expect(drifted(40)).toBeCloseTo(x, 1);
  });
});

describe('a launch', () => {
  it('opens, fills, and lets go in order', () => {
    expect(at(1).phase).toBe('closed');
    expect(at(1).hatch).toBe(0);
    expect(at(1).diameter).toBe(0);
    expect(at(CLOSED + 1).phase).toBe('opening');
    expect(at(CLOSED + OPENING + 1).phase).toBe('inflate');
    expect(at(CLOSED + OPENING).hatch).toBe(1);
    expect(at(RELEASE + 1).phase).toBe('flight');
  });

  it('fills the balloon up to full size before release', () => {
    let prev = 0;
    for (let c = CLOSED + OPENING + 0.01; c < RELEASE; c += 0.5) {
      const d = at(c).diameter;
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    expect(at(RELEASE - 1e-6).diameter).toBeCloseTo(BALLOON_D, 3);
  });

  it('rides the ship until release, in the open hatch above the launcher', () => {
    for (let c = CLOSED + OPENING + 1; c < RELEASE; c += 1) {
      const t = k * CYCLE + c;
      const top = shipToWorld([LAUNCHER[0], LAUNCHER[1] + BOX[1], LAUNCHER[2]], t);
      const { balloon, diameter } = launchAt(t);
      expect(Math.hypot(balloon[0] - top[0], balloon[2] - top[2])).toBeLessThan(0.3);
      expect(balloon[1] - top[1]).toBeGreaterThan(0);
      expect(balloon[1] - top[1]).toBeLessThan(diameter);
    }
  });

  it('moves without a jump through release, balloon and sonde', () => {
    const dt = 1 / 120;
    let prev = at(RELEASE - 1);
    for (let c = RELEASE - 1 + dt; c < RELEASE + 2; c += dt) {
      const s = at(c);
      expect(dist(s.balloon, prev.balloon)).toBeLessThan(0.1);
      expect(dist(s.sonde, prev.sonde)).toBeLessThan(0.15);
      prev = s;
    }
  });

  it('climbs away downwind', () => {
    const s = at(RELEASE + 60);
    const s0 = at(RELEASE);
    expect(s.balloon[1] - s0.balloon[1]).toBeCloseTo(climbed(60), 6);
    const dx = s.balloon[0] - s0.balloon[0];
    const dz = s.balloon[2] - s0.balloon[2];
    expect((dx * WIND_DIR[0] + dz * WIND_DIR[2]) / Math.hypot(dx, dz)).toBeCloseTo(1, 6);
  });

  it('pays out the line, and the sonde hangs below on it', () => {
    const early = at(RELEASE + 0.5);
    const late = at(RELEASE + UNWIND + 30);
    expect(dist(early.balloon, early.sonde)).toBeLessThan(3);
    expect(dist(late.balloon, late.sonde)).toBeCloseTo(
      LINE + BALLOON_D * 0.42 + BOX[1] * 0.15,
      6,
    );
    expect(late.sonde[1]).toBeLessThan(late.balloon[1]);
  });

  it('lifts the sonde out of the launcher, never dropping it', () => {
    const start = at(RELEASE).sonde[1];
    for (let c = RELEASE; c < RELEASE + 20; c += 0.05) {
      const s = at(c);
      expect(s.sonde[1]).toBeGreaterThan(start - 0.05);
      // Clear of the cabinet's walls while it is still beside them
      if (s.sonde[1] < start + 1) {
        const dx = s.sonde[0] - at(RELEASE).sonde[0];
        const dz = s.sonde[2] - at(RELEASE).sonde[2];
        expect(Math.hypot(dx, dz)).toBeLessThan(BOX[0] / 2 - 0.3);
      }
    }
  });

  it('swings the sonde, the swing dying away', () => {
    const lean = (c: number) => {
      const s = at(c);
      const dx = s.sonde[0] - s.balloon[0];
      const dz = s.sonde[2] - s.balloon[2];
      return Math.atan2(dx * WIND_DIR[0] + dz * WIND_DIR[2], s.balloon[1] - s.sonde[1]);
    };
    let early = 0;
    let late = 0;
    for (let c = RELEASE + 1; c < RELEASE + 12; c += 0.1)
      early = Math.max(early, Math.abs(lean(c)));
    for (let c = RELEASE + 40; c < RELEASE + 52; c += 0.1)
      late = Math.max(late, Math.abs(lean(c)));
    expect(early).toBeGreaterThan(0.15);
    expect(late).toBeLessThan(early / 5);
  });

  it('shuts the hatch behind it', () => {
    expect(at(RELEASE + SHUT_AFTER - 0.1).hatch).toBe(1);
    expect(at(RELEASE + SHUT_AFTER + SHUTTING).hatch).toBe(0);
  });

  it('is long gone, high up, before the next launch', () => {
    const s = at(CYCLE - 0.01);
    expect(s.balloon[1]).toBeGreaterThan(400);
    expect(at(CYCLE + 0.01).phase).toBe('closed');
  });

  it('fills on schedule', () => {
    expect(at(CLOSED + OPENING + INFLATE / 2).diameter).toBeGreaterThan(BALLOON_D / 2);
  });
});
