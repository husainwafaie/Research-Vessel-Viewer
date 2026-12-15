import { describe, it, expect } from 'vitest';
import { CYCLE, T, helicopterAt, pathAt, ROTOR_RADIUS, ROTOR_HEIGHT, TAIL_REACH } from './helicopterFlight';
import { DECK, droneAt, shipToWorld } from './droneMission';

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('helicopter flight', () => {
  it('flies a smooth path at helicopter speeds (cruise ~120 kn)', () => {
    for (let k = 0; k < 2; k++) {
      let prev = helicopterAt(k * CYCLE + T.appear);
      for (let c = T.appear + 0.1; c < T.gone; c += 0.1) {
        const p = helicopterAt(k * CYCLE + c);
        expect(dist(p.position, prev.position) / 0.1).toBeLessThan(60);
        expect(Math.abs(p.pitch - prev.pitch)).toBeLessThan(0.03);
        expect(Math.abs(p.roll - prev.roll)).toBeLessThan(0.03);
        expect(Math.abs(p.pitch)).toBeLessThanOrEqual(0.3);
        prev = p;
      }
    }
  });

  it('comes out of the haze and goes back into it', () => {
    expect(Math.hypot(...pathAt(T.appear).position)).toBeGreaterThan(800);
    expect(Math.hypot(...pathAt(T.gone - 0.01).position)).toBeGreaterThan(800);
    expect(helicopterAt(T.appear - 0.1).visible).toBe(false);
    expect(helicopterAt(T.gone + 0.1).visible).toBe(false);
  });

  it('sits on the helideck, riding the ship', () => {
    for (let c = T.touchdown; c < T.lift; c += 1.3) {
      const p = helicopterAt(CYCLE * 3 + c);
      const deck = shipToWorld(DECK, CYCLE * 3 + c);
      expect(dist(p.position, deck)).toBeLessThan(1e-9);
    }
  });

  it('keeps well clear of the survey drone', () => {
    for (let t = 0; t < CYCLE * 2; t += 0.25) {
      const h = helicopterAt(t);
      if (!h.visible) continue;
      expect(dist(h.position, droneAt(t).position)).toBeGreaterThan(30);
    }
  });

  it('keeps its rotor and tail clear of the bridge', () => {
    // The bridge front stands at z ≈ −17, its roof at 19 (ship frame)
    for (let c = T.appear; c < T.gone; c += 0.25) {
      const p = pathAt(c);
      const top = p.position[1] + ROTOR_HEIGHT;
      for (let a = 0; a < Math.PI * 2; a += 0.2) {
        const z = p.position[2] + Math.cos(a) * ROTOR_RADIUS;
        const x = p.position[0] + Math.sin(a) * ROTOR_RADIUS;
        if (Math.abs(x) < 8 && z > -17.5) expect(top).toBeGreaterThan(19.5);
      }
      // The tail points back along the heading: over the ship it hangs
      // out over the side or the bow, never toward the bridge
      const tx = p.position[0] + Math.sin(p.yaw) * TAIL_REACH;
      const tz = p.position[2] + Math.cos(p.yaw) * TAIL_REACH;
      if (Math.abs(tx) < 8) expect(tz).toBeLessThan(-17.5);
    }
  });
});
