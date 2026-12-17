import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  LEAPS,
  MOBULA_SPAN,
  NEAR,
  SHOW,
  airTime,
  mobulaAt,
  planMobulas,
  showLength,
  type Vec3,
} from './mobulaLeaps';

const cams: Vec3[] = [
  [0, 18, 60],
  [40, 6, -30],
  [-70, 25, 10],
];
const plan = (seed: number) =>
  planMobulas(cams[seed % cams.length], [0.3, -0.2, -1], LEAPS.high, mulberry32(seed));
const upOf = (q: [number, number, number, number]) =>
  new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(...q));

describe('mobula leaps', () => {
  it('erupts in a patch away from the ship and the camera', () => {
    const { halfBeam, halfLength } = HULL_WATERPLANE;
    for (let seed = 1; seed < 20; seed++) {
      const p = plan(seed);
      const cam = cams[seed % cams.length];
      for (let t = 0; t < showLength(p); t += 0.25) {
        for (const l of p.leaps) {
          const m = mobulaAt(p, l, t);
          if (!m.visible) continue;
          const [x, , z] = m.position;
          expect(Math.abs(x) > halfBeam + 20 || Math.abs(z) > halfLength + 20).toBe(true);
          expect(Math.hypot(x - cam[0], z - cam[2])).toBeGreaterThan(NEAR * 0.5);
        }
      }
    }
  });

  it('spreads its leaps over the show, now and then several together', () => {
    const p = plan(3);
    const at = p.leaps.map((l) => l.at);
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...at)).toBeLessThan(SHOW);
    expect(Math.max(...at) - Math.min(...at)).toBeGreaterThan(SHOW * 0.4);
    expect(new Set(p.leaps.map((l) => l.trick)).size).toBeGreaterThan(2);
  });

  it('leaps one to three metres clear, and lands flat on its belly', () => {
    for (let seed = 1; seed < 10; seed++) {
      const p = plan(seed);
      for (const l of p.leaps) {
        let top = -Infinity;
        const T = airTime(l);
        for (let s = 0; s <= T; s += 0.01)
          top = Math.max(top, mobulaAt(p, l, l.at + s).position[1]);
        expect(top).toBeGreaterThan(0.9);
        expect(top).toBeLessThan(3);
        // Clear of the water at the top: half a span
        expect(top).toBeGreaterThan(MOBULA_SPAN * 0.4);
        const land = mobulaAt(p, l, l.at + T);
        expect(land.position[1]).toBeCloseTo(0, 5);
        expect(upOf(land.quaternion).y).toBeGreaterThan(0.95);
      }
    }
  });

  it('moves smoothly, under water before and after', () => {
    const p = plan(5);
    for (const l of p.leaps) {
      let prev = mobulaAt(p, l, l.at - 0.44);
      expect(prev.position[1]).toBeLessThan(0);
      for (let s = -0.43; s < airTime(l) + 0.85; s += 0.01) {
        const m = mobulaAt(p, l, l.at + s);
        const step = Math.hypot(...m.position.map((v, k) => v - prev.position[k]));
        expect(step).toBeLessThan(0.12);
        const a = new THREE.Quaternion(...prev.quaternion).angleTo(
          new THREE.Quaternion(...m.quaternion),
        );
        expect(a).toBeLessThan(0.25);
        prev = m;
      }
      expect(mobulaAt(p, l, l.at + airTime(l) + 0.85).position[1]).toBeLessThan(-0.5);
    }
  });
});
