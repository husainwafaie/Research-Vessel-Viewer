import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  lookDirection, anglesFrom, wishVelocity, easeVelocity, moveCamera,
  keepOutOfShip, pushOutOfShipLocal, keepInWorld, speedFor, clampSpeedStep,
  shipTop, MAX_PITCH, MIN_Y, MAX_RANGE, SHIP_MARGIN, KEEL_Y, MAST_BOX,
  MIN_SPEED_STEP, MAX_SPEED_STEP, stepBoost, boostFactor, BOOST_RAMP, BOOST_MAX,
} from './flyMotion';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { vesselMotionAt, type VesselPose } from '@scene/Vessel/seaKeeping';

const LEVEL: VesselPose = { heave: 0, pitch: 0, roll: 0 } as VesselPose;
const still = { forward: 0, right: 0, up: 0 };

/** Inside the ship's solid volume (without the margin), ship-local. */
function insideShip(p: THREE.Vector3): boolean {
  const { halfBeam: A, halfLength: B, exponent: P } = HULL_WATERPLANE;
  const v = Math.pow(Math.abs(p.x / A), P) + Math.pow(Math.abs(p.z / B), P);
  if (v < 1 && p.y > KEEL_Y && p.y < shipTop(p.z)) return true;
  const b = MAST_BOX;
  return p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && p.y < b.top && p.y > 0;
}

/** World point to ship-local at a pose, as VesselMotion places the ship. */
function toLocal(p: THREE.Vector3, pose: VesselPose): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, 0, pose.roll)).invert();
  return p.clone().setY(p.y - pose.heave).applyQuaternion(q);
}

describe('look angles', () => {
  it('yaw 0, pitch 0 looks down −Z; positive yaw turns left', () => {
    const d = lookDirection(0, 0);
    expect(d.x).toBeCloseTo(0);
    expect(d.y).toBeCloseTo(0);
    expect(d.z).toBeCloseTo(-1);
    expect(lookDirection(Math.PI / 2, 0).x).toBeCloseTo(-1);
  });

  it('round-trips through a direction', () => {
    for (const [yaw, pitch] of [[0.3, 0.2], [-2.5, -0.9], [3, 1.2]]) {
      const a = anglesFrom(lookDirection(yaw, pitch));
      expect(a.yaw).toBeCloseTo(yaw);
      expect(a.pitch).toBeCloseTo(pitch);
    }
  });

  it('never pitches all the way to vertical', () => {
    expect(anglesFrom(new THREE.Vector3(0, 1, 0)).pitch).toBe(MAX_PITCH);
    expect(anglesFrom(new THREE.Vector3(0, -5, 0)).pitch).toBe(-MAX_PITCH);
  });
});

describe('movement', () => {
  it('forward follows the look, strafe is level and to the right, up is world up', () => {
    const fwd = wishVelocity({ ...still, forward: 1 }, 0, 0.5, 1);
    expect(fwd.y).toBeGreaterThan(0.4);
    expect(fwd.z).toBeLessThan(0);
    const right = wishVelocity({ ...still, right: 1 }, 0, 0.5, 1);
    expect(right.x).toBeCloseTo(1);
    expect(right.y).toBeCloseTo(0);
    expect(right.z).toBeCloseTo(0);
    expect(wishVelocity({ ...still, up: 1 }, 1, -0.7, 1).y).toBeCloseTo(1);
  });

  it('moves diagonally no faster than straight', () => {
    const v = wishVelocity({ forward: 1, right: 1, up: 1 }, 0.4, 0.1, 10);
    expect(v.length()).toBeCloseTo(10);
  });

  it('eases velocity the same however the time is split into frames', () => {
    const wish = new THREE.Vector3(10, 0, 0);
    const a = easeVelocity(new THREE.Vector3(), wish, 1 / 30);
    const b = new THREE.Vector3();
    easeVelocity(b, wish, 1 / 60);
    easeVelocity(b, wish, 1 / 60);
    expect(b.x).toBeCloseTo(a.x, 10);
    expect(a.x).toBeGreaterThan(0);
    expect(a.x).toBeLessThan(10);
  });

  it('steps speed geometrically within limits', () => {
    expect(speedFor(1) / speedFor(0)).toBeCloseTo(1.35);
    expect(clampSpeedStep(99)).toBe(MAX_SPEED_STEP);
    expect(clampSpeedStep(-99)).toBe(MIN_SPEED_STEP);
  });
});

describe('keeping out of the ship', () => {
  it('pushes a point inside the hull out by the nearest face', () => {
    // Just inside the side amidships: out through the side, not up
    const side = new THREE.Vector3(HULL_WATERPLANE.halfBeam - 0.5, 2, 0);
    pushOutOfShipLocal(side);
    expect(side.y).toBe(2);
    expect(side.x).toBeCloseTo(HULL_WATERPLANE.halfBeam + SHIP_MARGIN, 1);
    // Just under the bridge roof: out the top
    const roof = new THREE.Vector3(0, shipTop(0) - 0.3, 0);
    pushOutOfShipLocal(roof);
    expect(roof.y).toBeCloseTo(shipTop(0) + SHIP_MARGIN);
    // Just above the keel, under the middle: out the bottom
    const keel = new THREE.Vector3(0, KEEL_Y + 0.3, 0);
    pushOutOfShipLocal(keel);
    expect(keel.y).toBeCloseTo(KEEL_Y - SHIP_MARGIN);
  });

  it('keeps clear of the mast above the bridge', () => {
    const p = new THREE.Vector3(0, 22, -4);
    expect(pushOutOfShipLocal(p)).toBe(true);
    const b = MAST_BOX;
    const clear =
      p.x <= b.minX - SHIP_MARGIN || p.x >= b.maxX + SHIP_MARGIN ||
      p.z <= b.minZ - SHIP_MARGIN || p.z >= b.maxZ + SHIP_MARGIN ||
      p.y >= b.top + SHIP_MARGIN;
    expect(clear).toBe(true);
  });

  it('leaves points outside the ship alone', () => {
    const p = new THREE.Vector3(30, 5, 0);
    expect(pushOutOfShipLocal(p)).toBe(false);
    expect(p.toArray()).toEqual([30, 5, 0]);
  });

  it('follows the ship as it heaves, pitches and rolls', () => {
    const pose = { heave: 1.5, pitch: 0.05, roll: -0.08 } as VesselPose;
    // Just above the bridge roof of a level ship, so inside the raised one
    const p = new THREE.Vector3(0, shipTop(0) + 0.8, 0);
    expect(insideShip(toLocal(p, LEVEL))).toBe(false);
    expect(insideShip(toLocal(p, pose))).toBe(true);
    keepOutOfShip(p, pose);
    expect(insideShip(toLocal(p, pose))).toBe(false);
  });

  it('stops a camera flown head-on into the flat of the side instead of sliding it along', () => {
    // Where the hull curves toward bow and stern the camera glances off
    // and slides, as off any angled wall; amidships it should stop. A
    // push away from the centre slid it tens of metres even here
    for (const [z0, step] of [[0, MAX_SPEED_STEP], [2, MAX_SPEED_STEP], [8, 4], [-8, 4]]) {
      const pos = new THREE.Vector3(40, 6, z0);
      for (let f = 0; f < 120; f++) {
        moveCamera(pos, new THREE.Vector3(-speedFor(step) / 60, 0, 0), LEVEL);
      }
      expect(Math.abs(pos.z - z0)).toBeLessThan(2);
    }
  });

  it('cannot fly through the ship at top speed from any direction', () => {
    const speed = speedFor(MAX_SPEED_STEP);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const y of [-2, 3, 12, 18, 23]) {
        const pos = new THREE.Vector3(Math.cos(a) * 60, y, Math.sin(a) * 60);
        const dir = new THREE.Vector3(-pos.x, 0, -pos.z).normalize();
        for (let f = 0; f < 120; f++) {
          const pose = vesselMotionAt(f / 60);
          moveCamera(pos, dir.clone().multiplyScalar(speed / 60), pose);
          expect(insideShip(toLocal(pos, pose))).toBe(false);
        }
      }
    }
  });
});

describe('world bounds', () => {
  it('stops at the seafloor and the edge of the world', () => {
    const p = keepInWorld(new THREE.Vector3(2000, -200, 0));
    expect(p.y).toBe(MIN_Y);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(MAX_RANGE);
    const pos = new THREE.Vector3(0, -40, 100);
    moveCamera(pos, new THREE.Vector3(0, -30, 0), LEVEL);
    expect(pos.y).toBe(MIN_Y);
  });
});

describe('touch boost', () => {
  const run = (boost: number, deflection: number, seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) boost = stepBoost(boost, deflection, 1 / 60);
    return boost;
  };

  it('builds to full over the ramp only while the stick is at its rim', () => {
    expect(run(0, 1, BOOST_RAMP / 2)).toBeCloseTo(0.5, 2);
    expect(run(0, 1, BOOST_RAMP + 1)).toBe(1);
    expect(boostFactor(1)).toBeCloseTo(BOOST_MAX);
    expect(boostFactor(0)).toBe(1);
    // A partly pushed stick never builds speed
    expect(run(0, 0.8, 10)).toBe(0);
  });

  it('falls back to normal speed within a second of easing off', () => {
    expect(run(1, 0.5, 1)).toBe(0);
    expect(run(1, 0, 0.2)).toBeLessThan(0.5);
  });
});
