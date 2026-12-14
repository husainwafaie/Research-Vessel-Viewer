import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS,
  ballCentre,
  LAP,
  layoutBall,
  loopParam,
  millAt,
  PANIC_RADIUS,
  sailfishAt,
  sailfishPose,
  shove,
  SAILFISH_LENGTH,
  type Vec3,
} from './baitBallSchool';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const inHullBox = (p: Vec3) => Math.abs(p[0]) < 12 && Math.abs(p[2]) < 38 && p[1] > -7;

describe('the sardine ball', () => {
  const fish = layoutBall(300);

  it('stays a ball: every sardine inside it, most near its skin', () => {
    let outer = 0;
    for (const f of fish)
      for (let t = 0; t < 60; t += 3) {
        const r = Math.hypot(...millAt(f, t).position);
        expect(r).toBeLessThan(BALL_RADIUS + 0.4);
        if (r > BALL_RADIUS * 0.6) outer++;
      }
    expect(outer / (fish.length * 20)).toBeGreaterThan(0.5);
  });

  it('mills all one way round', () => {
    for (const f of fish) {
      const { position: p, heading: h } = millAt(f, 7);
      // Angular momentum about the (roughly vertical) ring axis
      expect(p[2] * h[0] - p[0] * h[2]).toBeLessThan(0);
    }
  });

  it('faces the way it swims', () => {
    const f = fish[3];
    const dt = 1e-3;
    const a = millAt(f, 10).position;
    const b = millAt(f, 10 + dt).position;
    const v: Vec3 = [(b[0] - a[0]) / dt, (b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
    const h = millAt(f, 10).heading;
    const cos = (v[0] * h[0] + v[1] * h[1] + v[2] * h[2]) / Math.hypot(...v);
    expect(cos).toBeGreaterThan(0.999);
  });

  it('never wanders into the hull', () => {
    for (let t = 0; t < 600; t += 5) {
      const c = ballCentre(t);
      expect(inHullBox([c[0], c[1] + BALL_RADIUS, c[2]])).toBe(false);
      expect(Math.abs(c[0]) - BALL_RADIUS > 0 || Math.abs(c[2]) - BALL_RADIUS > 38).toBe(
        true,
      );
    }
  });
});

describe('shoving clear of the sailfish', () => {
  const s: Vec3 = [0, 0, 0];

  it('pushes straight away, harder the closer', () => {
    const near = shove([0.5, 0, 0], s);
    const far = shove([2.5, 0, 0], s);
    expect(near[0]).toBeGreaterThan(far[0]);
    expect(far[0]).toBeGreaterThan(0);
    expect(near[1]).toBe(0);
    expect(near[2]).toBe(0);
  });

  it('clears the sailfish body at the middle of the hole', () => {
    expect(0.3 + shove([0.3, 0, 0], s)[0]).toBeGreaterThan(PANIC_RADIUS * 0.6);
  });

  it('fades smoothly to nothing at the panic radius', () => {
    expect(shove([PANIC_RADIUS, 0, 0], s)).toEqual([0, 0, 0]);
    expect(shove([PANIC_RADIUS - 0.01, 0, 0], s)[0]).toBeLessThan(0.01);
  });
});

describe('the sailfish', () => {
  it('runs its loop forward, never stopping', () => {
    for (let t = 0; t < LAP; t += 0.05)
      expect(loopParam(t + 0.05)).toBeGreaterThan(loopParam(t));
  });

  it('charges through the ball twice a lap, and is out wide between', () => {
    const near: number[] = [];
    let widest = 0;
    for (let t = 0; t < LAP; t += 0.05) {
      const d = dist(sailfishAt(t), ballCentre(t));
      if (d < 1.2) near.push(t);
      widest = Math.max(widest, d);
    }
    // Two separate passes
    const passes = near.filter((t, i) => i === 0 || t - near[i - 1] > 1).length;
    expect(passes).toBe(2);
    expect(widest).toBeGreaterThan(15);
  });

  it('is fastest through the ball and slowest out at the turns', () => {
    const speedAt = (t: number) => Math.hypot(...sailfishPose(t).velocity);
    const pass = LAP / 4; // the clock's first crossing
    expect(dist(sailfishAt(pass), ballCentre(pass))).toBeLessThan(1.2);
    expect(speedAt(pass)).toBeGreaterThan(3 * speedAt(0));
    expect(speedAt(pass)).toBeLessThan(15);
  });

  it('raises its sail as it closes on the ball and lowers it out wide', () => {
    expect(sailfishPose(LAP / 4).sail).toBe(1);
    expect(sailfishPose(0).sail).toBe(0);
  });

  it('banks into its turns', () => {
    for (let t = 0.5; t < LAP; t += 0.5) {
      const { up, position, velocity } = sailfishPose(t);
      const later = sailfishPose(t + 0.3);
      // The way it is turning: where the heading is going
      const h0 = Math.hypot(velocity[0], velocity[2]);
      const h1 = Math.hypot(later.velocity[0], later.velocity[2]);
      const dx = later.velocity[0] / h1 - velocity[0] / h0;
      const dz = later.velocity[2] / h1 - velocity[2] / h0;
      if (Math.hypot(dx, dz) < 0.05) continue;
      expect(up[0] * dx + up[2] * dz).toBeGreaterThan(0);
      expect(position.every(Number.isFinite)).toBe(true);
    }
  });

  it('stays clear of the hull, and below the surface', () => {
    for (let t = 0; t < 600; t += 0.25) {
      const p = sailfishAt(t);
      expect(inHullBox(p)).toBe(false);
      expect(p[1]).toBeLessThan(-SAILFISH_LENGTH);
    }
  });
});
