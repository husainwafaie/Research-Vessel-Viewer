import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  albatrossPose,
  createAlbatrosses,
  createGulls,
  gullPose,
  MAST_TOP,
  SKIM_MIN,
  turnBank,
  type BirdPose,
} from './birdFlight';

/** The bird's up vector, as Seabirds orients it. */
function upOf(p: BirdPose): THREE.Vector3 {
  const e = new THREE.Euler(p.pitch, p.heading, p.bank, 'YXZ');
  return new THREE.Vector3(0, 1, 0).applyEuler(e);
}

/** Its nose direction. */
function forwardOf(p: BirdPose): THREE.Vector3 {
  const e = new THREE.Euler(p.pitch, p.heading, p.bank, 'YXZ');
  return new THREE.Vector3(0, 0, -1).applyEuler(e);
}

describe('gulls', () => {
  const flock = createGulls(12);

  it('stay clear above the mast', () => {
    for (const g of flock) {
      for (let t = 0; t < 120; t += 0.5) {
        expect(gullPose(g, t).position[1]).toBeGreaterThan(MAST_TOP + 5);
      }
    }
  });

  it('face the way they fly', () => {
    for (const g of flock) {
      const a = gullPose(g, 10);
      const b = gullPose(g, 10.05);
      const v = new THREE.Vector3(...b.position).sub(new THREE.Vector3(...a.position)).normalize();
      expect(forwardOf(a).dot(v)).toBeGreaterThan(0.95);
    }
  });

  it('lean into the turn', () => {
    for (const g of flock) {
      for (let t = 0; t < 30; t += 3.1) {
        const p = gullPose(g, t);
        const q = gullPose(g, t + 0.05);
        // Turning direction: the change in heading, as a vector
        const f0 = forwardOf(p);
        const f1 = forwardOf(q);
        const inward = f1.clone().sub(f0).setY(0).normalize();
        expect(upOf(p).dot(inward)).toBeGreaterThan(0);
      }
    }
  });

  it('bank at the angle a level turn needs', () => {
    expect(turnBank(10, 10.2)).toBeCloseTo(Math.PI / 4, 1);
    expect(turnBank(10, 30)).toBeLessThan(turnBank(10, 15));
  });

  it('glide between bursts of flapping', () => {
    const g = flock[0];
    const flaps = Array.from({ length: 400 }, (_, i) => gullPose(g, i * 0.1).flap);
    expect(Math.min(...flaps)).toBe(0);
    expect(Math.max(...flaps)).toBe(1);
  });
});

describe('albatrosses', () => {
  const birds = createAlbatrosses(3);

  it('never touch the sea', () => {
    for (const a of birds) {
      for (let t = 0; t < 120; t += 0.25) expect(albatrossPose(a, t).position[1]).toBeGreaterThanOrEqual(SKIM_MIN);
    }
  });

  it('keep well away from the ship', () => {
    const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
    for (const a of birds) {
      for (let t = 0; t < 120; t += 0.5) {
        const [x, , z] = albatrossPose(a, t).position;
        expect(Math.pow(Math.abs(x / A), P) + Math.pow(Math.abs(z / B), P)).toBeGreaterThan(20);
      }
    }
  });

  it('lean into their loop', () => {
    for (const a of birds) {
      const p = albatrossPose(a, 4);
      const q = albatrossPose(a, 4.05);
      const inward = forwardOf(q).sub(forwardOf(p)).setY(0).normalize();
      expect(upOf(p).dot(inward)).toBeGreaterThan(0);
    }
  });
});
