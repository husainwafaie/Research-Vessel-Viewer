import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { vesselMotionAt, HALF_BEAM, HALF_LENGTH } from './seaKeeping';
import { MAX_WAVE_HEIGHT, waveHeight } from '../Environment/oceanWaves';

const DEG = Math.PI / 180;

describe('vesselMotionAt', () => {
  it('stays within physically plausible bounds for a moderate sea', () => {
    for (let t = 0; t < 600; t += 0.37) {
      const { heave, pitch, roll } = vesselMotionAt(t);
      expect(Math.abs(heave)).toBeLessThanOrEqual(MAX_WAVE_HEIGHT);
      expect(Math.abs(pitch)).toBeLessThan(3 * DEG);
      expect(Math.abs(roll)).toBeLessThan(5 * DEG);
    }
  });

  it('actually moves on every channel', () => {
    let maxHeave = 0;
    let maxPitch = 0;
    let maxRoll = 0;
    for (let t = 0; t < 600; t += 0.37) {
      const p = vesselMotionAt(t);
      maxHeave = Math.max(maxHeave, Math.abs(p.heave));
      maxPitch = Math.max(maxPitch, Math.abs(p.pitch));
      maxRoll = Math.max(maxRoll, Math.abs(p.roll));
    }
    expect(maxHeave).toBeGreaterThan(0.2);
    expect(maxPitch).toBeGreaterThan(0.2 * DEG);
    expect(maxRoll).toBeGreaterThan(0.2 * DEG);
  });

  it('is smooth — no jumps between frames at 60 fps', () => {
    const dt = 1 / 60;
    for (let t = 0; t < 60; t += dt) {
      const a = vesselMotionAt(t);
      const b = vesselMotionAt(t + dt);
      expect(Math.abs(b.heave - a.heave)).toBeLessThan(0.01);
      expect(Math.abs(b.pitch - a.pitch)).toBeLessThan(0.001);
      expect(Math.abs(b.roll - a.roll)).toBeLessThan(0.001);
    }
  });

  it('tilts the hull the way the water does (sign conventions match three.js)', () => {
    // Apply the pose as VesselMotion does, then check the bow and starboard
    // ends move in the direction the sea surface beneath them is offset
    for (const t of [3, 17, 41, 88]) {
      const { heave, pitch, roll } = vesselMotionAt(t);
      const pose = new THREE.Object3D();
      pose.position.y = heave;
      pose.rotation.set(pitch, 0, roll);
      pose.updateMatrixWorld();

      const bow = new THREE.Vector3(0, 0, -HALF_LENGTH).applyMatrix4(pose.matrixWorld);
      const stern = new THREE.Vector3(0, 0, HALF_LENGTH).applyMatrix4(pose.matrixWorld);
      const stbd = new THREE.Vector3(HALF_BEAM, 0, 0).applyMatrix4(pose.matrixWorld);
      const port = new THREE.Vector3(-HALF_BEAM, 0, 0).applyMatrix4(pose.matrixWorld);

      const waterTiltZ = waveHeight(0, -HALF_LENGTH, t) - waveHeight(0, HALF_LENGTH, t);
      const waterTiltX = waveHeight(HALF_BEAM, 0, t) - waveHeight(-HALF_BEAM, 0, t);
      // Only assert where the water's tilt is unambiguous
      if (Math.abs(waterTiltZ) > 0.2) expect(Math.sign(bow.y - stern.y)).toBe(Math.sign(waterTiltZ));
      if (Math.abs(waterTiltX) > 0.1) expect(Math.sign(stbd.y - port.y)).toBe(Math.sign(waterTiltX));
    }
  });
});
