import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createMantas,
  DEPTH_BOTTOM,
  DEPTH_TOP,
  GLIDE_SPEED,
  glideClock,
  LOOP_EVERY,
  LOOP_RADIUS,
  LOOP_TIME,
  mantaPoseAt,
  MAX_BANK,
} from './mantaSwim';

const mantas = createMantas(4);

function localAxes(pose: ReturnType<typeof mantaPoseAt>) {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(pose.pitch, pose.yaw, pose.roll, 'YXZ'),
  );
  return {
    forward: new THREE.Vector3(0, 0, -1).applyQuaternion(q),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
  };
}

describe('createMantas', () => {
  it('is deterministic for a seed', () => {
    expect(createMantas(3, 5)).toEqual(createMantas(3, 5));
  });

  it('staggers their somersaults', () => {
    const offsets = mantas.map((m) => m.loopOffset).sort((a, b) => a - b);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i] - offsets[i - 1]).toBeGreaterThan(LOOP_EVERY / mantas.length / 2);
    }
  });
});

describe('glideClock', () => {
  it('runs continuously, and stands still only while looping', () => {
    for (const m of mantas) {
      let prev = glideClock(m, 0);
      for (let t = 0.05; t < 200; t += 0.05) {
        const c = glideClock(m, t);
        const advanced = c.glide - prev.glide;
        expect(advanced).toBeGreaterThanOrEqual(-1e-9);
        expect(advanced).toBeLessThanOrEqual(0.05 + 1e-9);
        if (c.loop >= 0 && prev.loop >= 0) expect(advanced).toBeCloseTo(0, 9);
        prev = c;
      }
    }
  });

  it('loops for LOOP_TIME out of every LOOP_EVERY seconds', () => {
    const m = mantas[0];
    let looping = 0;
    for (let t = 0; t < LOOP_EVERY * 4; t += 0.01) if (glideClock(m, t).loop >= 0) looping += 0.01;
    expect(looping).toBeCloseTo(LOOP_TIME * 4, 0);
  });
});

describe('mantaPoseAt', () => {
  it('moves smoothly — no jumps, into or out of a somersault', () => {
    const dt = 1 / 60;
    for (const m of mantas) {
      let prev = mantaPoseAt(m, 0);
      for (let t = dt; t < 150; t += dt) {
        const p = mantaPoseAt(m, t);
        const step = Math.hypot(
          p.position[0] - prev.position[0],
          p.position[1] - prev.position[1],
          p.position[2] - prev.position[2],
        );
        // Fastest is the bottom of the loop: glide plus the loop's own speed
        expect(step).toBeLessThan(dt * (GLIDE_SPEED * 2 + (4 * Math.PI * LOOP_RADIUS) / LOOP_TIME));
        prev = p;
      }
    }
  });

  it('glides at about its cruise speed', () => {
    const m = mantas[1];
    let dist = 0;
    let time = 0;
    let prev = mantaPoseAt(m, 0);
    for (let t = 0.1; t < 300; t += 0.1) {
      const p = mantaPoseAt(m, t);
      if (!p.looping && !prev.looping) {
        dist += Math.hypot(p.position[0] - prev.position[0], p.position[2] - prev.position[2]);
        time += 0.1;
      }
      prev = p;
    }
    expect(dist / time).toBeGreaterThan(GLIDE_SPEED * 0.85);
    expect(dist / time).toBeLessThan(GLIDE_SPEED * 1.15);
  });

  it('stays in mid-water: under the keel, over the floor, even mid-loop', () => {
    for (const m of mantas) {
      for (let t = 0; t < 300; t += 0.25) {
        const y = mantaPoseAt(m, t).position[1];
        expect(y).toBeLessThan(DEPTH_TOP + 2 * LOOP_RADIUS + 1e-6);
        expect(y).toBeGreaterThan(DEPTH_BOTTOM - 1e-6);
      }
    }
  });

  it('keeps well clear of the hull', () => {
    for (const m of mantas) {
      for (let t = 0; t < 300; t += 0.5) {
        const [x, , z] = mantaPoseAt(m, t).position;
        expect(Math.hypot(x, z)).toBeGreaterThan(20);
      }
    }
  });

  it('faces the way it swims', () => {
    for (const m of mantas) {
      for (let t = 1; t < 120; t += 3.1) {
        const a = mantaPoseAt(m, t);
        const b = mantaPoseAt(m, t + 0.05);
        if (a.looping || b.looping) continue;
        const v = new THREE.Vector3(...b.position).sub(new THREE.Vector3(...a.position)).normalize();
        expect(localAxes(a).forward.dot(v)).toBeGreaterThan(0.98);
      }
    }
  });

  it('banks into its turns, never past MAX_BANK', () => {
    for (const m of mantas) {
      for (let t = 1; t < 120; t += 2.3) {
        const p = mantaPoseAt(m, t);
        if (p.looping) continue;
        expect(Math.abs(p.roll)).toBeLessThanOrEqual(MAX_BANK + 1e-9);
        // The ship sits inside every loop: the wing's lift leans toward
        // its side of the manta (sideways only; pitch tilts it fore-aft)
        const { forward, up } = localAxes(p);
        const right = new THREE.Vector3(-forward.z, 0, forward.x).normalize();
        const toCentre = new THREE.Vector3(-p.position[0], 0, -p.position[2]).normalize();
        expect(Math.sign(up.dot(right))).toBe(Math.sign(toCentre.dot(right)));
      }
    }
  });

  it('turns right over in a somersault and comes out where it went in', () => {
    const m = mantas[2];
    // Find a loop's start
    let t0 = 0;
    while (glideClock(m, t0).loop < 0) t0 += 0.001;
    const entry = mantaPoseAt(m, t0 - 0.001);
    const exit = mantaPoseAt(m, t0 + LOOP_TIME);
    expect(exit.position[0]).toBeCloseTo(entry.position[0], 1);
    expect(exit.position[1]).toBeCloseTo(entry.position[1], 1);
    expect(exit.position[2]).toBeCloseTo(entry.position[2], 1);
    // Upside down at the top
    const top = mantaPoseAt(m, t0 + LOOP_TIME / 2);
    expect(localAxes(top).up.y).toBeLessThan(-0.5);
    expect(top.position[1]).toBeCloseTo(entry.position[1] + 2 * LOOP_RADIUS, 0);
  });
});
