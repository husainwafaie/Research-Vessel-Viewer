import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { DRIFT, DURATION, ESCAPE_AT, JET, encounterAt, planEncounter, type Encounter } from './squidEncounter';
import { SPERM_WHALE_LENGTH } from './spermWhaleDive';
import { FLOOR_CLAMP_Y } from './seafloorHeight';
import { mulberry32 } from '@lib/random';

const cams: [number, number, number][] = [[16, -16, 40], [30, -34, 45], [22, -42, 42], [-10, -28, 20]];
const fwd: [number, number, number] = [-0.4, -0.1, -0.9];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const angle = (a: number[], b: number[]) =>
  new THREE.Quaternion(...a).angleTo(new THREE.Quaternion(...b));
const plan = (seed: number): [Encounter, number[]] => {
  const cam = cams[seed % cams.length];
  return [planEncounter(cam, fwd, mulberry32(seed)), cam];
};

describe('sperm whale and giant squid', () => {
  it('moves both animals continuously, through the escape too', () => {
    for (let seed = 1; seed < 6; seed++) {
      const [enc] = plan(seed);
      let prev = encounterAt(enc, 0);
      for (let t = 0.05; t < DURATION; t += 0.05) {
        const s = encounterAt(enc, t);
        expect(dist(s.whale.position, prev.whale.position) / 0.05).toBeLessThan(8);
        expect(angle(s.whale.quaternion, prev.whale.quaternion)).toBeLessThan(0.08);
        if (s.squid.visible) {
          expect(dist(s.squid.position, prev.squid.position) / 0.05).toBeLessThan(10);
          expect(angle(s.squid.quaternion, prev.squid.quaternion)).toBeLessThan(0.12);
        }
        prev = s;
      }
    }
  });

  it('holds the squid at the whale’s head until it escapes', () => {
    const [enc] = plan(2);
    for (let t = 0; t < ESCAPE_AT; t += 0.5) {
      const s = encounterAt(enc, t);
      const head = new THREE.Vector3(0, 0, -SPERM_WHALE_LENGTH / 2)
        .applyQuaternion(new THREE.Quaternion(...s.whale.quaternion))
        .add(new THREE.Vector3(...s.whale.position));
      expect(dist(s.squid.position, head.toArray())).toBeLessThan(5);
      expect(s.squid.wrap).toBe(1);
    }
  });

  it('comes out of the fog, fights in view, and both leave into it', () => {
    for (let seed = 1; seed < 20; seed++) {
      const [enc, cam] = plan(seed);
      expect(dist(encounterAt(enc, 0).whale.position, cam)).toBeGreaterThan(40);
      const fight = encounterAt(enc, DRIFT + 5).whale.position;
      expect(dist(fight, cam)).toBeLessThan(36);
      expect(dist(encounterAt(enc, ESCAPE_AT + JET - 0.05).squid.position, cam)).toBeGreaterThan(70);
      expect(encounterAt(enc, ESCAPE_AT + JET + 0.1).squid.visible).toBe(false);
      expect(dist(encounterAt(enc, DURATION - 0.05).whale.position, cam)).toBeGreaterThan(70);
      expect(encounterAt(enc, DURATION + 0.1).whale.visible).toBe(false);
    }
  });

  it('keeps both animals above the seafloor and below the keel', () => {
    for (let seed = 1; seed < 20; seed++) {
      const [enc] = plan(seed);
      for (let t = 0; t < DURATION; t += 0.5) {
        const s = encounterAt(enc, t);
        const q = new THREE.Quaternion(...s.whale.quaternion);
        for (const z of [-SPERM_WHALE_LENGTH / 2, SPERM_WHALE_LENGTH / 2]) {
          const p = new THREE.Vector3(0, 0, z).applyQuaternion(q).add(new THREE.Vector3(...s.whale.position));
          expect(p.y).toBeGreaterThan(FLOOR_CLAMP_Y + 1);
          expect(p.y).toBeLessThan(-12);
        }
        if (s.squid.visible) expect(s.squid.position[1]).toBeGreaterThan(FLOOR_CLAMP_Y + 1);
      }
    }
  });
});
