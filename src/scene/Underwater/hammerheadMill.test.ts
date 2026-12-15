import { describe, it, expect } from 'vitest';
import {
  createSchool, hammerheadAt, hammerheadPoseAt, CRUISE_SPEED, HAMMERHEAD_LENGTH,
} from './hammerheadMill';
import { whaleSharkAt, WHALE_SHARK_LENGTH } from './whaleSharkSwim';
import { HOME as BALL_CENTRE, BALL_RADIUS } from './baitBallSchool';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

const school = createSchool(12);
const times = Array.from({ length: 400 }, (_, i) => i * 3.7);
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('hammerhead school', () => {
  it('is deterministic', () => {
    expect(createSchool(12)).toEqual(school);
  });

  it('cruises at about the school speed, pointing where it swims', () => {
    for (const h of school) {
      for (const t of [0, 50, 333]) {
        const pose = hammerheadPoseAt(h, t);
        expect(pose.speed).toBeGreaterThan(CRUISE_SPEED * 0.6);
        expect(pose.speed).toBeLessThan(CRUISE_SPEED * 1.6);
        const ahead = hammerheadAt(h, t + 0.2);
        const dx = ahead[0] - pose.position[0];
        const dz = ahead[2] - pose.position[2];
        // Heading yaw 0 faces −Z: forward is (−sin yaw, −cos yaw)
        const fx = -Math.sin(pose.yaw);
        const fz = -Math.cos(pose.yaw);
        expect((dx * fx + dz * fz) / Math.hypot(dx, dz)).toBeGreaterThan(0.99);
      }
    }
  });

  it('banks into the turn', () => {
    for (const h of school) {
      const a = hammerheadPoseAt(h, 100);
      const b = hammerheadPoseAt(h, 100.5);
      let dYaw = b.yaw - a.yaw;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
      expect(Math.sign(a.roll)).toBe(Math.sign(dYaw));
    }
  });

  it('never swims through another member of the school', () => {
    let min = Infinity;
    for (const t of times) {
      const ps = school.map((h) => hammerheadAt(h, t));
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) min = Math.min(min, dist(ps[i], ps[j]));
      }
    }
    expect(min).toBeGreaterThan(HAMMERHEAD_LENGTH * 0.45);
  });

  it('stays clear of the hull, the seafloor, the whale shark and the bait ball', () => {
    for (const t of times) {
      const ws = whaleSharkAt(t);
      for (const h of school) {
        const p = hammerheadAt(h, t);
        expect(p[1]).toBeLessThan(-12);
        expect(p[1]).toBeGreaterThan(FLOOR_CLAMP_Y + 2);
        // From its centre: more than half its length plus a margin
        expect(dist(p, ws)).toBeGreaterThan(WHALE_SHARK_LENGTH * 0.6);
        expect(dist(p, BALL_CENTRE)).toBeGreaterThan(BALL_RADIUS + 3);
      }
    }
  });
});
