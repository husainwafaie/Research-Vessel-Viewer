import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  anglerAt,
  DART_TIME,
  FACING,
  HOME,
  HUNT,
  LINGER,
  lureRest,
  planHunt,
  PREY_START,
  QUIET,
  SWALLOW,
  toWorld,
  type Vec3,
} from './anglerHunt';
import { floorAt } from './octopusLife';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const camera: Vec3 = [22, -42, 42]; // the seafloor stop

describe('the fish frame', () => {
  it('matches the basis three builds from facing and up', () => {
    const z = new THREE.Vector3(...FACING).normalize();
    const y = new THREE.Vector3(0, 1, 0);
    const x = new THREE.Vector3().crossVectors(y, z);
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    const v = new THREE.Vector3(0.3, 0.2, 0.7).applyMatrix4(m);
    const w = toWorld([0.3, 0.2, 0.7]);
    expect(w[0]).toBeCloseTo(v.x, 2);
    expect(w[1]).toBeCloseTo(v.y, 6);
    expect(w[2]).toBeCloseTo(v.z, 2);
  });

  it('is side-on to the seafloor camera', () => {
    const to = [camera[0] - HOME[0], camera[2] - HOME[2]];
    const cos = (to[0] * FACING[0] + to[1] * FACING[2]) / Math.hypot(to[0], to[1]);
    expect(Math.abs(cos)).toBeLessThan(0.3);
  });

  it('hangs well clear of the floor, a short way in front of the camera', () => {
    expect(HOME[1] - floorAt(HOME[0], HOME[2])).toBeGreaterThan(4);
    expect(dist(HOME, camera)).toBeLessThan(18);
  });
});

describe('a hunt', () => {
  it('starts after a quiet spell, out in the dark', () => {
    for (let k = 0; k < 20; k++) {
      const h = planHunt(k);
      expect(h.darts[0].start).toBe(QUIET);
      expect(dist(h.darts[0].from, lureRest())).toBeGreaterThan(PREY_START - 1);
    }
  });

  it('closes on the lure dart by dart, ending just in front of it', () => {
    for (let k = 0; k < 20; k++) {
      const { darts } = planHunt(k);
      let prev = Infinity;
      for (const d of darts) {
        const g = dist(d.to, lureRest());
        expect(g).toBeLessThan(prev);
        prev = g;
      }
      expect(prev).toBeLessThan(0.3);
    }
  });

  it('comes in from the side away from the camera', () => {
    for (let k = 0; k < 20; k++) {
      const from = planHunt(k).darts[0].from;
      expect(dist(from, camera)).toBeGreaterThan(dist(lureRest(), camera));
    }
  });

  it('strikes after the prey has lingered at the lure, inside the hunt', () => {
    for (let k = 0; k < 20; k++) {
      const h = planHunt(k);
      const last = h.darts[h.darts.length - 1];
      expect(h.strike).toBeCloseTo(last.start + DART_TIME + LINGER, 9);
      expect(h.strike + 4).toBeLessThan(HUNT);
    }
  });
});

describe('the angler through a hunt', () => {
  const k = 3;
  const h = planHunt(k);
  const at = (c: number) => anglerAt(k * HUNT + c);

  it('keeps its mouth shut until the strike, then gapes in a blink', () => {
    for (let c = 0; c < h.strike; c += 0.25) expect(at(c).gape).toBe(0);
    expect(at(h.strike + 0.08).gape).toBeCloseTo(1, 6);
    expect(at(h.strike + 3).gape).toBe(0);
  });

  it('lunges forward at the strike and settles back', () => {
    const rest = at(h.strike - 0.01).position;
    const lunge = at(h.strike + 0.08).position;
    const f = toWorld([0, 0, 1]);
    const moved = (lunge[0] - rest[0]) * f[0] + (lunge[2] - rest[2]) * f[2];
    expect(moved).toBeGreaterThan(0.25);
    const later = at(h.strike + 6).position;
    expect(
      Math.abs((later[0] - rest[0]) * f[0] + (later[2] - rest[2]) * f[2]),
    ).toBeLessThan(0.1);
  });

  it('has no prey before it arrives or after it is swallowed', () => {
    expect(at(QUIET - 0.1).prey).toBeNull();
    expect(at(QUIET + 0.1).prey).not.toBeNull();
    expect(at(h.strike + SWALLOW + 0.01).prey).toBeNull();
  });

  it('pulls the prey into the mouth as it swallows', () => {
    const p = at(h.strike + SWALLOW - 0.005);
    const m = toWorld([0, -0.05 * 1.1, 0.42 * 1.1]);
    const mouth: Vec3 = [
      p.position[0] + m[0],
      p.position[1] + m[1],
      p.position[2] + m[2],
    ];
    expect(dist(p.prey!, mouth)).toBeLessThan(0.1);
  });

  it('moves the prey without jumps', () => {
    let prev = at(QUIET).prey!;
    for (let c = QUIET + 0.02; c < h.strike + SWALLOW; c += 0.02) {
      const p = at(c).prey!;
      expect(dist(p, prev)).toBeLessThan(0.35);
      prev = p;
    }
  });
});
