import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  HULL_WATERPLANE,
  hullOutline,
  hullWaterlineY,
  relativeRiseSpeed,
} from './hullWaterplane';
import { vesselMotionAt } from './seaKeeping';

describe('hullOutline', () => {
  const pts = hullOutline(64);
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;

  it('lies on the superellipse', () => {
    for (const p of pts) {
      expect(Math.pow(Math.abs(p.x / A), P) + Math.pow(Math.abs(p.z / B), P)).toBeCloseTo(1, 6);
    }
  });

  it('has outward unit normals', () => {
    for (const p of pts) {
      expect(Math.hypot(p.nx, p.nz)).toBeCloseTo(1, 9);
      expect(p.nx * p.x + p.nz * p.z).toBeGreaterThan(0);
    }
  });
});

describe('hullWaterlineY', () => {
  it('matches the rotation VesselMotion applies', () => {
    for (const t of [2, 19, 57]) {
      const pose = vesselMotionAt(t);
      const obj = new THREE.Object3D();
      obj.position.y = pose.heave;
      obj.rotation.set(pose.pitch, 0, pose.roll);
      obj.updateMatrixWorld();
      for (const [x, z] of [[7, -30], [-7, 25], [0, -31], [7.8, 0]]) {
        const world = new THREE.Vector3(x, 0, z).applyMatrix4(obj.matrixWorld);
        expect(hullWaterlineY(x, z, pose)).toBeCloseTo(world.y, 2);
      }
    }
  });
});

describe('relativeRiseSpeed', () => {
  it('swings both ways at a physically sensible rate', () => {
    let min = 0;
    let max = 0;
    for (let t = 0; t < 120; t += 0.21) {
      const v = relativeRiseSpeed(-5, -28, t);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect(max).toBeGreaterThan(0.3);
    expect(min).toBeLessThan(-0.3);
    expect(Math.max(max, -min)).toBeLessThan(2);
  });
});
