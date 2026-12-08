import { describe, it, expect } from 'vitest';
import { vesselMotionAt, MAX_HEAVE, MAX_PITCH, MAX_ROLL } from './seaKeeping';

describe('vesselMotionAt', () => {
  it('stays within the declared amplitude bounds', () => {
    for (let t = 0; t < 600; t += 0.37) {
      const { heave, pitch, roll } = vesselMotionAt(t);
      expect(Math.abs(heave)).toBeLessThanOrEqual(MAX_HEAVE);
      expect(Math.abs(pitch)).toBeLessThanOrEqual(MAX_PITCH);
      expect(Math.abs(roll)).toBeLessThanOrEqual(MAX_ROLL);
    }
  });

  it('is deterministic in time', () => {
    expect(vesselMotionAt(42.5)).toEqual(vesselMotionAt(42.5));
  });

  it('actually moves — every channel uses a meaningful share of its range', () => {
    let maxHeave = 0;
    let maxPitch = 0;
    let maxRoll = 0;
    for (let t = 0; t < 600; t += 0.37) {
      const p = vesselMotionAt(t);
      maxHeave = Math.max(maxHeave, Math.abs(p.heave));
      maxPitch = Math.max(maxPitch, Math.abs(p.pitch));
      maxRoll = Math.max(maxRoll, Math.abs(p.roll));
    }
    expect(maxHeave).toBeGreaterThan(MAX_HEAVE * 0.5);
    expect(maxPitch).toBeGreaterThan(MAX_PITCH * 0.5);
    expect(maxRoll).toBeGreaterThan(MAX_ROLL * 0.5);
  });

  it('is smooth — no jumps between frames at 60 fps', () => {
    const dt = 1 / 60;
    for (let t = 0; t < 60; t += dt) {
      const a = vesselMotionAt(t);
      const b = vesselMotionAt(t + dt);
      expect(Math.abs(b.heave - a.heave)).toBeLessThan(0.01);
      expect(Math.abs(b.roll - a.roll)).toBeLessThan(0.001);
    }
  });
});
