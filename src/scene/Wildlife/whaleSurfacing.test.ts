import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  BLOW_TIMES,
  BLOWHOLE,
  bodyPoint,
  DURATION,
  FLUKES,
  NEAR,
  OFF_CENTRE_MAX,
  OFF_CENTRE_MIN,
  planSurfacing,
  RISE,
  CRUISE,
  surfacingPose,
  type Vec3,
} from './whaleSurfacing';

const camera: Vec3 = [80, 30, 120];
const forward: Vec3 = [-80, -25, -120];

describe('planSurfacing', () => {
  it('surfaces in view but off to the side of the ship, side-on', () => {
    const rand = mulberry32(4);
    const f = new THREE.Vector2(forward[0], forward[2]).normalize();
    for (let i = 0; i < 40; i++) {
      const s = planSurfacing(camera, forward, rand);
      const to = new THREE.Vector2(s.x - camera[0], s.z - camera[2]);
      expect(to.length()).toBeGreaterThan(NEAR - 1);
      const bearing = Math.acos(to.clone().normalize().dot(f));
      expect(bearing).toBeGreaterThanOrEqual(OFF_CENTRE_MIN - 1e-9);
      expect(bearing).toBeLessThanOrEqual(OFF_CENTRE_MAX + 1e-9);
      expect(Math.abs(s.dx * f.x + s.dz * f.y)).toBeLessThan(1e-9);
      expect(Math.hypot(s.dx, s.dz)).toBeCloseTo(1, 9);
    }
  });

  it('keeps the whole run clear of the ship', () => {
    const rand = mulberry32(8);
    const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
    for (let i = 0; i < 40; i++) {
      // Including a camera pointed straight at the hull from close in
      const s = planSurfacing([0, 20, 60], [0, -0.3, -1], rand);
      for (let t = 0; t <= DURATION; t += 0.5) {
        const [x, , z] = surfacingPose(s, t).position;
        expect(Math.pow(Math.abs(x) / (A + 12), P) + Math.pow(Math.abs(z) / (B + 12), P)).toBeGreaterThan(1);
      }
    }
  });
});

describe('surfacingPose', () => {
  const s = planSurfacing(camera, forward, mulberry32(1));

  it('starts and ends out of sight below the surface', () => {
    for (const t of [0, DURATION]) {
      const pose = surfacingPose(s, t);
      // Even the highest point of the body is well under
      expect(pose.position[1] + 1.2).toBeLessThan(-3);
    }
  });

  it('moves smoothly through every phase', () => {
    const dt = 1 / 60;
    let prev = surfacingPose(s, 0);
    for (let t = dt; t <= DURATION; t += dt) {
      const cur = surfacingPose(s, t);
      expect(Math.abs(cur.position[1] - prev.position[1])).toBeLessThan(0.1);
      expect(Math.abs(cur.pitch - prev.pitch)).toBeLessThan(0.02);
      prev = cur;
    }
  });

  it('breaks the surface with its back while cruising', () => {
    for (let t = RISE; t < RISE + CRUISE; t += 0.25) {
      const back = bodyPoint(surfacingPose(s, t), [0, 0.78, 0]);
      expect(back[1]).toBeGreaterThan(0);
    }
  });

  it('has its blowhole out of the water when it blows', () => {
    for (const t of BLOW_TIMES) expect(bodyPoint(surfacingPose(s, t), BLOWHOLE)[1]).toBeGreaterThan(0.1);
  });

  it('lifts its flukes clear of the water as it dives', () => {
    let highest = -Infinity;
    for (let t = RISE + CRUISE; t < DURATION; t += 0.05) {
      highest = Math.max(highest, bodyPoint(surfacingPose(s, t), FLUKES)[1]);
    }
    expect(highest).toBeGreaterThan(1);
  });
});

describe('bodyPoint', () => {
  it('matches three.js placing the model with Euler(pitch, heading, 0, YXZ)', () => {
    const pose = { position: [3, -1, 7] as Vec3, heading: 0.8, pitch: -0.6 };
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pose.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, pose.heading, 0, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    const expected = new THREE.Vector3(0.4, 0.7, -5).applyMatrix4(m);
    const got = bodyPoint(pose, [0.4, 0.7, -5]);
    expect(got[0]).toBeCloseTo(expected.x, 9);
    expect(got[1]).toBeCloseTo(expected.y, 9);
    expect(got[2]).toBeCloseTo(expected.z, 9);
  });
});
