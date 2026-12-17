import { describe, it, expect } from 'vitest';
import {
  BACK_SPEED,
  HOME,
  HOVER,
  LEASH,
  SAFE,
  alarmStep,
  cloudsAt,
  floorAt,
  loopAt,
  retreatStep,
  type Vec3,
} from './cuttleDisplay';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

describe('cuttlefish', () => {
  it('hovers its loop slowly over the sand, turning smoothly', () => {
    let prev = loopAt(0);
    for (let t = 0.1; t < 140; t += 0.1) {
      const q = loopAt(t);
      const [x, y, z] = q.position;
      expect(Math.hypot(x - HOME[0], z - HOME[1])).toBeLessThan(LEASH);
      const over = y - floorAt(x, z);
      expect(over).toBeGreaterThan(HOVER - 0.3);
      expect(over).toBeLessThan(HOVER + 0.3);
      expect(dist(q.position, prev.position) / 0.1).toBeLessThan(0.5);
      let dh = Math.abs(q.heading - prev.heading);
      dh = Math.min(dh, Math.PI * 2 - dh);
      expect(dh).toBeLessThan(0.05);
      prev = q;
    }
  });

  it('puts on passing clouds now and then, easing in and out', () => {
    let on = 0;
    let prev = cloudsAt(0);
    for (let t = 0; t < 240; t += 0.1) {
      const c = cloudsAt(t);
      if (c > 0.5) on++;
      expect(Math.abs(c - prev)).toBeLessThan(0.05);
      prev = c;
    }
    expect(on / 2400).toBeGreaterThan(0.1);
    expect(on / 2400).toBeLessThan(0.35);
  });

  it('flares and backs away from a close camera, then drifts home', () => {
    const dt = 1 / 30;
    let t = 20;
    let offset: Vec3 = [0, 0, 0];
    let alarm = 0;
    let peak = 0;
    const start = loopAt(t).position;
    const camera: Vec3 = [start[0] + 1.5, start[1] + 0.5, start[2] + 2];
    let prevP = start;
    for (let k = 0; k < 30 * 12; k++) {
      t += dt;
      const p = add(loopAt(t).position, offset);
      alarm = alarmStep(alarm, dist(p, camera), dt);
      peak = Math.max(peak, alarm);
      offset = retreatStep(offset, t, camera, alarm, dt);
      const q = add(loopAt(t).position, offset);
      expect(dist(q, prevP) / dt).toBeLessThan(BACK_SPEED + 0.5);
      expect(q[1]).toBeGreaterThan(floorAt(q[0], q[2]) + 0.5);
      expect(Math.hypot(q[0] - HOME[0], q[2] - HOME[1])).toBeLessThan(LEASH + 1e-6);
      prevP = q;
    }
    expect(peak).toBeGreaterThan(0.9);
    const p = add(loopAt(t).position, offset);
    // Out to a safe distance, or as far as its patch allows
    const atLeash = Math.hypot(p[0] - HOME[0], p[2] - HOME[1]) > LEASH - 0.2;
    expect(dist(p, camera) > SAFE - 0.3 || atLeash).toBe(true);

    // Camera gone: the alarm fades and it returns to its loop
    const far: Vec3 = [200, -20, 200];
    for (let k = 0; k < 30 * 120; k++) {
      t += dt;
      alarm = alarmStep(alarm, 200, dt);
      offset = retreatStep(offset, t, far, alarm, dt);
    }
    expect(alarm).toBe(0);
    expect(Math.hypot(...offset)).toBeLessThan(0.5);
  });
});
