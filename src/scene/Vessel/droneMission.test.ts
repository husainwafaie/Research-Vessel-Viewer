import { describe, expect, it } from 'vitest';
import { hullValue } from './hullWaterplane';
import {
  CRUISE_Y,
  DECK,
  droneAt,
  MISSION_TIME,
  PARKED,
  shipToWorld,
  SKID_HEIGHT,
  SURVEY_SPEED,
  TRANSIT_SPEED,
} from './droneMission';
import { vesselMotionAt } from './seaKeeping';

const rest: [number, number, number] = [DECK[0], DECK[1] + SKID_HEIGHT, DECK[2]];

describe('shipToWorld', () => {
  it('matches three.js applying the ship’s pose to a point', async () => {
    const THREE = await import('three');
    for (const t of [0, 3.3, 17.9]) {
      const { heave, pitch, roll } = vesselMotionAt(t);
      const g = new THREE.Object3D();
      g.position.y = heave;
      g.rotation.x = pitch;
      g.rotation.z = roll;
      g.updateMatrixWorld();
      const v = new THREE.Vector3(...rest).applyMatrix4(g.matrixWorld);
      const w = shipToWorld(rest, t);
      expect(w[0]).toBeCloseTo(v.x, 6);
      expect(w[1]).toBeCloseTo(v.y, 6);
      expect(w[2]).toBeCloseTo(v.z, 6);
    }
  });
});

describe('droneAt', () => {
  it('sits on the moving helideck, rotors still, while parked', () => {
    for (let t = 0.5; t < PARKED; t += 2.3) {
      const d = droneAt(t);
      expect(d.phase).toBe('parked');
      expect(d.rotor).toBe(0);
      const w = shipToWorld(rest, t);
      d.position.forEach((v, i) => expect(v).toBeCloseTo(w[i], 6));
    }
  });

  it('flies the phases in order, every mission', () => {
    const order: string[] = [];
    for (let t = 0; t < MISSION_TIME; t += 0.05) {
      const p = droneAt(t).phase;
      if (order[order.length - 1] !== p) order.push(p);
    }
    expect(order).toEqual([
      'parked',
      'spin-up',
      'takeoff',
      'transit',
      'survey',
      'return',
      'landing',
      'spin-down',
    ]);
  });

  it('moves continuously, across segments and from one mission to the next', () => {
    const dt = 0.01;
    let prev = droneAt(0);
    for (let t = dt; t < MISSION_TIME * 2.1; t += dt) {
      const cur = droneAt(t);
      const step = Math.hypot(
        cur.position[0] - prev.position[0],
        cur.position[1] - prev.position[1],
        cur.position[2] - prev.position[2],
      );
      // Eased moves peak at 1.5× the average speed; the deck heaves too
      expect(step).toBeLessThan(dt * (TRANSIT_SPEED * 1.5 + 2));
      prev = cur;
    }
  });

  it('flies only above the mast, except straight over the helideck', () => {
    for (let t = 0; t < MISSION_TIME * 2; t += 0.1) {
      const d = droneAt(t);
      const [x, y, z] = d.position;
      const overDeck = Math.hypot(x - DECK[0], z - DECK[2]) < 1.5;
      if (!overDeck) expect(y).toBeGreaterThan(CRUISE_Y - 0.5);
    }
  });

  it('surveys out over open water, clear of the ship, on alternate sides', () => {
    const sides: number[] = [];
    for (let k = 0; k < 2; k++) {
      let sum = 0;
      for (let t = k * MISSION_TIME; t < (k + 1) * MISSION_TIME; t += 0.2) {
        const d = droneAt(t);
        if (d.phase !== 'survey') continue;
        expect(hullValue(d.position[0], d.position[2])).toBeGreaterThan(10);
        sum += d.position[0];
      }
      sides.push(Math.sign(sum));
    }
    expect(sides).toEqual([1, -1]);
  });

  it('faces the way it flies', () => {
    for (let t = 0; t < MISSION_TIME; t += 0.37) {
      const a = droneAt(t);
      const b = droneAt(t + 0.02);
      const dx = b.position[0] - a.position[0];
      const dz = b.position[2] - a.position[2];
      const v = Math.hypot(dx, dz) / 0.02;
      if (v < 1 || a.onShip > 0) continue;
      const dot = (-Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz) / Math.hypot(dx, dz);
      expect(dot).toBeGreaterThan(0.999);
    }
  });

  it('lands back on the deck and powers down', () => {
    const end = droneAt(MISSION_TIME - 0.01);
    expect(end.phase).toBe('spin-down');
    expect(end.rotor).toBeLessThan(0.01);
    const w = shipToWorld(rest, MISSION_TIME - 0.01);
    end.position.forEach((v, i) => expect(v).toBeCloseTo(w[i], 4));
  });

  it('takes a couple of minutes, surveying at survey speed', () => {
    expect(MISSION_TIME).toBeGreaterThan(90);
    expect(MISSION_TIME).toBeLessThan(240);
    expect(SURVEY_SPEED).toBeLessThan(TRANSIT_SPEED);
  });
});
