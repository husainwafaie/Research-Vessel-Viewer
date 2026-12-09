import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  refractRay,
  SUN_DIRECTION,
  SUN_ELEVATION_DEG,
  UNDERWATER_LIGHT_DIRECTION,
  WATER_IOR,
} from './sunConfig';

const UP = new THREE.Vector3(0, 1, 0);
const DEG = 180 / Math.PI;

describe('refractRay', () => {
  it('passes a vertical ray straight through', () => {
    const t = refractRay(new THREE.Vector3(0, -1, 0), UP, 1 / WATER_IOR);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(-1);
    expect(t.z).toBeCloseTo(0);
  });

  it("obeys Snell's law: n₁ sin θ₁ = n₂ sin θ₂", () => {
    const thetaI = 40 / DEG;
    const incident = new THREE.Vector3(Math.sin(thetaI), -Math.cos(thetaI), 0);
    const t = refractRay(incident, UP, 1 / WATER_IOR).normalize();
    const thetaT = Math.acos(-t.y);
    expect(Math.sin(thetaI)).toBeCloseTo(WATER_IOR * Math.sin(thetaT), 6);
  });

  it('returns zero under total internal reflection (water → air past ~48.6°)', () => {
    const thetaI = 60 / DEG;
    const fromBelow = new THREE.Vector3(Math.sin(thetaI), Math.cos(thetaI), 0);
    const down = new THREE.Vector3(0, -1, 0); // normal faces the incident (water) side
    expect(refractRay(fromBelow, down, WATER_IOR).length()).toBe(0);
  });
});

describe('UNDERWATER_LIGHT_DIRECTION', () => {
  it('points down and is a unit vector', () => {
    expect(UNDERWATER_LIGHT_DIRECTION.y).toBeLessThan(0);
    expect(UNDERWATER_LIGHT_DIRECTION.length()).toBeCloseTo(1, 6);
  });

  it('bends toward vertical: ~29° from vertical for a 50° sun', () => {
    const zenithInAir = 90 - SUN_ELEVATION_DEG; // 40°
    const expected = Math.asin(Math.sin(zenithInAir / DEG) / WATER_IOR) * DEG;
    const actual = Math.acos(-UNDERWATER_LIGHT_DIRECTION.y) * DEG;
    expect(actual).toBeCloseTo(expected, 4);
    expect(actual).toBeLessThan(zenithInAir);
  });

  it('keeps the sun azimuth (refraction stays in the plane of incidence)', () => {
    const azAir = Math.atan2(-SUN_DIRECTION.x, -SUN_DIRECTION.z);
    const azWater = Math.atan2(UNDERWATER_LIGHT_DIRECTION.x, UNDERWATER_LIGHT_DIRECTION.z);
    expect(azWater).toBeCloseTo(azAir, 6);
  });
});
