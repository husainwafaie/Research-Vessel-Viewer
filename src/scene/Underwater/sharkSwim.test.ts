import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createSharks, MAX_BANK, sharkPoseAt, SWIM_BOTTOM, SWIM_TOP } from './sharkSwim';
import { DEPTH_BOTTOM as MANTA_BOTTOM } from './mantaSwim';

const sharks = createSharks(3);

function axes(p: ReturnType<typeof sharkPoseAt>) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch, p.yaw, p.roll, 'YXZ'));
  return {
    forward: new THREE.Vector3(0, 0, -1).applyQuaternion(q),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
  };
}

describe('createSharks', () => {
  it('is deterministic for a seed', () => {
    expect(createSharks(2, 4)).toEqual(createSharks(2, 4));
  });
});

describe('sharkPoseAt', () => {
  it('patrols below the mantas and above the floor', () => {
    expect(SWIM_TOP).toBeLessThanOrEqual(MANTA_BOTTOM);
    for (const s of sharks) {
      for (let t = 0; t < 600; t += 1.3) {
        const y = sharkPoseAt(s, t).position[1];
        expect(y).toBeLessThanOrEqual(SWIM_TOP + 1e-6);
        expect(y).toBeGreaterThanOrEqual(SWIM_BOTTOM - 1e-6);
      }
    }
  });

  it('cruises at a shark’s pace, 1–3 m/s', () => {
    for (const s of sharks) {
      for (let t = 0; t < 600; t += 3.7) {
        const v = sharkPoseAt(s, t).speed;
        expect(v).toBeGreaterThan(0.8);
        expect(v).toBeLessThan(3);
      }
    }
  });

  it('faces the way it swims, and reports its true speed', () => {
    const dt = 0.01;
    for (const s of sharks) {
      for (let t = 0; t < 300; t += 7.1) {
        const a = sharkPoseAt(s, t);
        const b = sharkPoseAt(s, t + dt);
        const v = new THREE.Vector3(...b.position).sub(new THREE.Vector3(...a.position));
        expect(v.length() / dt).toBeCloseTo(Math.hypot(a.speed, (b.position[1] - a.position[1]) / dt), 1);
        expect(axes(a).forward.dot(v.normalize())).toBeGreaterThan(0.99);
      }
    }
  });

  it('banks into its turns, gently', () => {
    const dt = 0.05;
    for (const s of sharks) {
      for (let t = 0; t < 300; t += 5.3) {
        const p = sharkPoseAt(s, t);
        expect(Math.abs(p.roll)).toBeLessThanOrEqual(MAX_BANK + 1e-9);
        // Which way is it turning? Compare headings a moment apart
        const f0 = axes(p).forward;
        const f1 = axes(sharkPoseAt(s, t + dt)).forward;
        const turnRight = new THREE.Vector3().crossVectors(f0, f1).y < 0;
        const right = new THREE.Vector3(-f0.z, 0, f0.x).normalize();
        const leansRight = axes(p).up.dot(right) > 0;
        if (Math.abs(p.roll) > 0.02) expect(leansRight).toBe(turnRight);
      }
    }
  });
});
