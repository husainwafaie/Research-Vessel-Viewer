import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  BUBBLES_FROM,
  BUBBLES_TO,
  DURATION,
  LUNGE_AT,
  PEAK_AT,
  SPIRAL_END,
  ballAt,
  bubbleAt,
  emitterAt,
  herringAt,
  netBubbles,
  planBubbleNet,
  surfacingTime,
  whaleAt,
  whaleHeadAt,
  type Vec3,
} from './bubbleNet';
import { WHALE_LENGTH } from './whaleModel';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

const cams: Vec3[] = [
  [16, -16, 40],
  [30, -34, 45],
  [22, -42, 42],
  [-10, -28, 20],
  [35, -12, 70],
];
const fwd: Vec3 = [-0.4, -0.1, -0.9];
const plan = (seed: number) => planBubbleNet(cams[seed % cams.length], fwd, 120, mulberry32(seed));
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('bubble-net feeding', () => {
  it('moves every whale continuously, and never faster than a lunge', () => {
    for (let seed = 1; seed < 6; seed++) {
      const p = plan(seed);
      for (let i = 0; i < 3; i++) {
        let prev = whaleAt(p, i, 0);
        for (let t = 0.05; t < DURATION; t += 0.05) {
          const q = whaleAt(p, i, t);
          expect(dist(q.position, prev.position) / 0.05).toBeLessThan(7);
          const a = new THREE.Quaternion(...prev.quaternion);
          const b = new THREE.Quaternion(...q.quaternion);
          // Under 2 rad/s: it turns hard on its run in, but never flips
          expect(a.angleTo(b)).toBeLessThan(0.1);
          prev = q;
        }
      }
    }
  }, 30_000);

  it('comes out of the fog, and goes back into it', () => {
    for (let seed = 1; seed < 10; seed++) {
      const p = plan(seed);
      const cam = cams[seed % cams.length];
      for (let i = 0; i < 3; i++) {
        expect(dist(whaleAt(p, i, 0).position, cam)).toBeGreaterThan(80);
        expect(dist(whaleAt(p, i, DURATION).position, cam)).toBeGreaterThan(80);
      }
    }
  });

  it('keeps the whales apart, off the camera, the keel and the floor, under water but for the lunge', () => {
    const { halfBeam, halfLength } = HULL_WATERPLANE;
    for (let seed = 1; seed < 10; seed++) {
      const p = plan(seed);
      const cam = cams[seed % cams.length];
      for (let t = 0; t < DURATION; t += 0.25) {
        const ps = [0, 1, 2].map((i) => whaleAt(p, i, t).position);
        for (let i = 0; i < 3; i++) {
          const [x, y, z] = ps[i];
          expect(dist(ps[i], cam)).toBeGreaterThan(9);
          expect(y).toBeGreaterThan(FLOOR_CLAMP_Y + 4);
          const head = whaleHeadAt(p, i, t);
          if (t < LUNGE_AT || t > PEAK_AT + 8) expect(head[1]).toBeLessThan(-1);
          const underKeel = Math.abs(x) < halfBeam + 8 && Math.abs(z) < halfLength + 8;
          if (underKeel) expect(y).toBeLessThan(-14);
          for (let j = i + 1; j < 3; j++) expect(dist(ps[i], ps[j])).toBeGreaterThan(4);
        }
      }
    }
  }, 30_000);

  it('lunges up through the shoal together, heads out of the water, mouths agape', () => {
    for (let seed = 1; seed < 6; seed++) {
      const p = plan(seed);
      for (let i = 0; i < 3; i++) {
        let top = -Infinity;
        let gape = 0;
        for (let t = LUNGE_AT; t < PEAK_AT + 3; t += 0.1) {
          top = Math.max(top, whaleHeadAt(p, i, t)[1]);
          gape = Math.max(gape, whaleAt(p, i, t).gape);
        }
        expect(top).toBeGreaterThan(WHALE_LENGTH * 0.3);
        expect(gape).toBeGreaterThan(0.95);
        // Closed again once it has fallen back
        expect(whaleAt(p, i, PEAK_AT + 6).gape).toBe(0);
      }
    }
  });

  it('blows a spiral net that tightens and rises round the shoal', () => {
    const p = plan(3);
    const radius = (t: number) => {
      const e = emitterAt(p, t)!;
      return Math.hypot(e[0] - p.centre[0], e[2] - p.centre[2]);
    };
    expect(emitterAt(p, BUBBLES_FROM - 0.1)).toBeNull();
    expect(emitterAt(p, BUBBLES_TO + 0.1)).toBeNull();
    expect(radius(BUBBLES_FROM)).toBeGreaterThan(radius(BUBBLES_TO) + 2);
    // The shoal stays inside the net while it is blown
    for (let t = BUBBLES_FROM; t < BUBBLES_TO; t += 1) {
      const ball = ballAt(p, t);
      expect(radius(t)).toBeGreaterThan(ball.radius + 1);
    }
    // Every bubble rises to the surface and pops there
    for (const b of netBubbles(p)) {
      for (let t = b.born; t < b.born + 60; t += 0.5) {
        const q = bubbleAt(b, t);
        if (q) expect(q[1]).toBeLessThanOrEqual(0);
      }
      expect(bubbleAt(b, b.born + 60)).toBeNull();
    }
  }, 30_000);

  it('swallows a good part of the shoal; the rest scatter, never into the air', () => {
    const p = plan(4);
    const eaten = p.herring.filter((f) => f.eatenBy >= 0).length;
    expect(eaten / p.herring.length).toBeGreaterThan(0.25);
    expect(eaten / p.herring.length).toBeLessThan(0.85);
    // The whales' heads once per step, shared by every fish
    const dt = 0.1;
    const steps: { t: number; heads: Vec3[] }[] = [];
    for (let t = 0; t < DURATION; t += dt) steps.push({ t, heads: [0, 1, 2].map((i) => whaleHeadAt(p, i, t)) });
    for (const f of p.herring) {
      let prev = herringAt(p, f, 0, steps[0].heads);
      let vanished = false;
      for (const { t, heads } of steps.slice(1)) {
        const q = herringAt(p, f, t, heads);
        expect(q.position[1]).toBeLessThan(0);
        if (q.visible && prev.visible) expect(dist(q.position, prev.position) / dt).toBeLessThan(7);
        if (f.eatenBy >= 0 && prev.visible && !q.visible && t < DURATION - 9) {
          // Gone only into a mouth
          vanished = true;
          expect(dist(heads[f.eatenBy], q.position)).toBeLessThan(6);
        }
        prev = q;
      }
      if (f.eatenBy >= 0) expect(vanished).toBe(true);
    }
  }, 30_000);

  it('boils up as a ring of fizz round the shoal before the whales break through, seen from the deck', () => {
    // Planned from a camera above water, as it is when watched from the ship
    const p = planBubbleNet([12, 18, 45], [-0.3, -0.25, -0.9], 120, mulberry32(3));
    const centre = p.centre;
    const bubbles = netBubbles(p);
    const times: number[] = [];
    for (const b of bubbles.filter((_, k) => k % 7 === 0)) {
      const ts = surfacingTime(b);
      times.push(ts);
      // It is the moment the bubble's rise crosses the surface
      const before = bubbleAt(b, ts - 0.02);
      expect(before).not.toBeNull();
      expect(before![1]).toBeGreaterThan(-0.05);
      expect(bubbleAt(b, ts + 0.02)).toBeNull();
      // In a ring about the shoal, not on top of it nor far off
      const r = Math.hypot(before![0] - centre[0], before![2] - centre[2]);
      expect(r).toBeGreaterThan(3.5);
      expect(r).toBeLessThan(16);
    }
    times.sort((a, b) => a - b);
    // Most of the net is up before the lunge tops out
    expect(times[Math.floor(times.length * 0.6)]).toBeLessThan(PEAK_AT);
    expect(times[0]).toBeGreaterThan(SPIRAL_END - 30);
    // And the heads come up out of the sea, mouths first
    for (let i = 0; i < 3; i++) expect(whaleHeadAt(p, i, PEAK_AT - 0.3)[1]).toBeGreaterThan(3);
  });
});
