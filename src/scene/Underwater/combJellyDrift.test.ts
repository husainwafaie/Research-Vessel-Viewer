import { describe, it, expect } from 'vitest';
import { COUNT_HIGH, CUBE, NEAR, combJellyAt, layoutCombJellies, type Vec3 } from './combJellyDrift';

const jellies = layoutCombJellies(COUNT_HIGH);
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A camera gliding about under the ship, as in the dive. */
const cameraAt = (t: number): Vec3 => [
  30 * Math.sin(t * 0.05),
  -24 + 8 * Math.sin(t * 0.031),
  45 * Math.cos(t * 0.04),
];

describe('comb jellies', () => {
  it('stay in the cube of water round the camera', () => {
    for (let t = 0; t < 600; t += 3.7) {
      const cam = cameraAt(t);
      for (const j of jellies) {
        const p = combJellyAt(j, t, cam).position;
        for (let k = 0; k < 3; k++) expect(Math.abs(p[k] - cam[k])).toBeLessThanOrEqual(CUBE / 2 + 1e-9);
      }
    }
  });

  it('only ever jump (wrap) while faded out, and drift slowly otherwise', () => {
    const dt = 1 / 20;
    for (const j of jellies) {
      let prev = combJellyAt(j, 0, cameraAt(0));
      for (let t = dt; t < 90; t += dt) {
        const q = combJellyAt(j, t, cameraAt(t));
        const step = dist(q.position, prev.position);
        if (step > 1) {
          expect(prev.fade).toBeLessThan(0.01);
          expect(q.fade).toBeLessThan(0.01);
        } else {
          expect(step / dt).toBeLessThan(0.2);
          // The fade moves with the camera too: a few % a frame at most
          expect(Math.abs(q.fade - prev.fade)).toBeLessThan(0.1);
        }
        prev = q;
      }
    }
  }, 30_000);

  it('keep a few in view, none at the lens', () => {
    for (let t = 0; t < 600; t += 10) {
      const cam = cameraAt(t);
      let shown = 0;
      for (const j of jellies) {
        const s = combJellyAt(j, t, cam);
        if (s.fade > 0.5) shown++;
        if (dist(s.position, cam) < NEAR) expect(s.fade).toBe(0);
      }
      expect(shown).toBeGreaterThanOrEqual(3);
    }
  });

  it('hide by the surface, under the keel and at the floor', () => {
    for (const j of jellies) {
      expect(combJellyAt(j, 0, [0, -3, 0]).position[1] > -4 ? combJellyAt(j, 0, [0, -3, 0]).fade : 0).toBe(0);
      const under = combJellyAt(j, 50, [0, -8, 0]);
      if (Math.abs(under.position[0]) < 8 && Math.abs(under.position[2]) < 30 && under.position[1] > -10) {
        expect(under.fade).toBe(0);
      }
    }
  });
});
