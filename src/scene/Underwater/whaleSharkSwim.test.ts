import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLOOR_CLAMP_Y } from './seafloorHeight';
import { BALL_RADIUS, HOME as BALL_CENTRE } from './baitBallSchool';
import {
  CRUISE_SPEED,
  MAX_BANK,
  WHALE_SHARK_LENGTH,
  whaleSharkAt,
  whaleSharkPoseAt,
} from './whaleSharkSwim';

const SAMPLES = Array.from({ length: 900 }, (_, i) => i * 7.3);

function forward(pose: ReturnType<typeof whaleSharkPoseAt>) {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(pose.pitch, pose.yaw, pose.roll, 'YXZ'),
  );
  return new THREE.Vector3(0, 0, -1).applyQuaternion(q);
}

describe('whaleSharkPoseAt', () => {
  it('points along its motion', () => {
    for (const t of SAMPLES) {
      const p = whaleSharkPoseAt(t);
      const next = new THREE.Vector3(...whaleSharkAt(t + 0.2));
      const travel = next.sub(new THREE.Vector3(...p.position)).normalize();
      expect(forward(p).dot(travel)).toBeGreaterThan(0.99);
    }
  });

  it('cruises slowly and steadily', () => {
    for (const t of SAMPLES) {
      const { speed } = whaleSharkPoseAt(t);
      expect(speed).toBeGreaterThan(CRUISE_SPEED * 0.7);
      expect(speed).toBeLessThan(CRUISE_SPEED * 1.3);
    }
  });

  it('leans into the turn, gently', () => {
    for (const t of SAMPLES) {
      const p = whaleSharkPoseAt(t);
      expect(Math.abs(p.roll)).toBeLessThanOrEqual(MAX_BANK);
      // Positive roll leans left, which goes with yaw growing (a left turn)
      const dYaw = Math.atan2(
        Math.sin(whaleSharkPoseAt(t + 0.5).yaw - p.yaw),
        Math.cos(whaleSharkPoseAt(t + 0.5).yaw - p.yaw),
      );
      expect(Math.sign(p.roll)).toBe(Math.sign(dYaw));
    }
  });
});

describe('whaleSharkAt', () => {
  const half = WHALE_SHARK_LENGTH / 2;

  it('stays at mid-water, clear of the hull and the floor', () => {
    for (const t of SAMPLES) {
      const [, y] = whaleSharkAt(t);
      expect(y + half * 0.3).toBeLessThan(-10); // keel is at y ≈ −3
      expect(y - half * 0.3).toBeGreaterThan(FLOOR_CLAMP_Y + 3);
    }
  });

  it('passes beneath the bait ball, never through it', () => {
    for (let t = 0; t < 4000; t += 0.5) {
      const p = new THREE.Vector3(...whaleSharkAt(t));
      expect(p.distanceTo(new THREE.Vector3(...BALL_CENTRE))).toBeGreaterThan(BALL_RADIUS + 2);
    }
  });
});
