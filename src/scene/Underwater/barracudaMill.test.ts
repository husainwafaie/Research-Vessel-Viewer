import { describe, it, expect } from 'vitest';
import {
  BASE,
  COUNT_HIGH,
  HEIGHT,
  MIN_GAP,
  PUSH,
  barracudaAt,
  createSchool,
  type Vec3,
} from './barracudaMill';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import { SCHOOL_Y as HAMMERHEAD_Y, SPREAD_UP } from './hammerheadMill';

const school = createSchool(COUNT_HIGH);
const far: Vec3 = [200, -20, 200];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('barracuda tornado', () => {
  it('fills the whole school, every fish clear of its neighbours', () => {
    expect(school.length).toBe(COUNT_HIGH);
    for (let t = 0; t < 300; t += 23.3) {
      const p = school.map((b) => barracudaAt(b, t, far).position);
      for (let i = 0; i < p.length; i++) {
        for (let j = i + 1; j < p.length; j++) expect(dist(p[i], p[j])).toBeGreaterThan(MIN_GAP);
      }
    }
  }, 30_000);

  it('mills slowly and smoothly round the column, over the sand and under the hammerheads', () => {
    for (const b of school) {
      let prev = barracudaAt(b, 0, far);
      for (let t = 0.1; t < 60; t += 0.1) {
        const q = barracudaAt(b, t, far);
        expect(dist(q.position, prev.position) / 0.1).toBeLessThan(2);
        let dh = Math.abs(q.heading - prev.heading);
        dh = Math.min(dh, Math.PI * 2 - dh);
        expect(dh).toBeLessThan(0.05);
        const [x, y, z] = q.position;
        expect(y).toBeGreaterThan(FLOOR_Y + terrainHeight(x, z) + 0.9);
        expect(y).toBeLessThan(HAMMERHEAD_Y - SPREAD_UP - 1);
        prev = q;
      }
    }
  }, 30_000);

  it('opens round a camera that comes in, and closes again after it', () => {
    // The camera flies straight through the middle of the column
    const path = (u: number): Vec3 => [BASE[0] - 12 + 24 * u, BASE[1] + HEIGHT * 0.6, BASE[2] + 3];
    const t = 40;
    let prev = school.map((b) => barracudaAt(b, t, path(0)).position);
    for (let u = 0.005; u <= 1; u += 0.005) {
      const cam = path(u);
      const now = school.map((b) => barracudaAt(b, t, cam).position);
      const own = school.map((b) => barracudaAt(b, t, far).position);
      for (let i = 0; i < now.length; i++) {
        const [x, y, z] = now[i];
        // None at the lens (unless the sand stops it going lower)
        if (y > FLOOR_Y + terrainHeight(x, z) + 1.01) expect(dist(now[i], cam)).toBeGreaterThan(PUSH - 0.01);
        // Moving smoothly as the camera does (0.12 m a step), at most about
        // three times as fast. A fish whose own place is right on the
        // camera's line is swung round it faster (no smooth push can clear
        // every point out of a ball: its centre is a singularity), so those
        // dart aside, as real ones would
        if (dist(own[i], cam) > 1.2) expect(dist(now[i], prev[i])).toBeLessThan(0.36);
      }
      prev = now;
    }
    // After it has gone, every fish is back in its place
    const gone = school.map((b) => barracudaAt(b, t, path(1)).position);
    const free = school.map((b) => barracudaAt(b, t, far).position);
    let moved = 0;
    for (let i = 0; i < gone.length; i++) if (dist(gone[i], free[i]) > 0.01) moved++;
    expect(moved).toBe(0);
  });
});
