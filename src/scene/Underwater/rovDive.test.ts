import { describe, expect, it } from 'vitest';
import {
  ASCEND,
  BOTTOM,
  DESCEND,
  DIVE_DURATION,
  LARS_TIP,
  LOWER,
  RECOVER,
  SURVEY_ALTITUDE_Y,
  diveStatusAt,
  headingAlong,
  rovPoseAt,
  tetherPoints,
  type Vec3,
} from './rovDive';
import { FLOOR_CLAMP_Y, FLOOR_Y, TERRAIN_MAX } from './seafloorHeight';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('rovPoseAt', () => {
  it('starts and ends on deck, idle outside the dive', () => {
    for (const t of [-1, DIVE_DURATION, NaN]) expect(rovPoseAt(t).phase).toBe('idle');
    expect(dist(rovPoseAt(0).position, rovPoseAt(-1).position)).toBeLessThan(1e-9);
    expect(dist(rovPoseAt(DIVE_DURATION - 1e-6).position, rovPoseAt(-1).position)).toBeLessThan(1e-3);
  });

  it('runs its phases in order', () => {
    const at = (t: number) => rovPoseAt(t).phase;
    expect(at(LOWER / 2)).toBe('lowering');
    expect(at(LOWER + DESCEND / 2)).toBe('descending');
    expect(at(LOWER + DESCEND + BOTTOM / 2)).toBe('on bottom');
    expect(at(LOWER + DESCEND + BOTTOM + ASCEND / 2)).toBe('ascending');
    expect(at(DIVE_DURATION - RECOVER / 2)).toBe('recovering');
  });

  it('moves continuously — no jumps between frames or phases', () => {
    let prev = rovPoseAt(0);
    for (let t = 1 / 60; t < DIVE_DURATION; t += 1 / 60) {
      const pose = rovPoseAt(t);
      expect(dist(pose.position, prev.position)).toBeLessThan(0.25); // < 15 units/s
      const turn = Math.abs(Math.atan2(Math.sin(pose.heading - prev.heading), Math.cos(pose.heading - prev.heading)));
      expect(turn).toBeLessThan(0.05);
      prev = pose;
    }
  });

  it('launches outboard of the hull and never cuts through it', () => {
    expect(Math.abs(LARS_TIP[0])).toBeGreaterThan(HULL_WATERPLANE.halfBeam);
    for (let t = 0; t < DIVE_DURATION; t += 0.1) {
      const [x, y] = rovPoseAt(t).position;
      if (y > -6) expect(x).toBeLessThan(-HULL_WATERPLANE.halfBeam);
    }
  });

  it('flies the bottom above every dune crest and the camera floor', () => {
    expect(SURVEY_ALTITUDE_Y).toBeGreaterThan(FLOOR_Y + TERRAIN_MAX);
    expect(SURVEY_ALTITUDE_Y).toBeGreaterThanOrEqual(FLOOR_CLAMP_Y);
    for (let t = 0; t < DIVE_DURATION; t += 0.1) {
      expect(rovPoseAt(t).position[1]).toBeGreaterThanOrEqual(SURVEY_ALTITUDE_Y - 1e-9);
    }
  });

  it('lights its lamps only under water', () => {
    for (let t = 0; t < DIVE_DURATION; t += 0.1) {
      const pose = rovPoseAt(t);
      if (pose.lampsOn) expect(pose.position[1]).toBeLessThan(0);
    }
    expect(rovPoseAt(LOWER + DESCEND + 1).lampsOn).toBe(true);
  });
});

describe('headingAlong', () => {
  it('faces −Z at zero and turns toward the travel direction', () => {
    expect(headingAlong(0, -1)).toBeCloseTo(0);
    expect(headingAlong(-1, 0)).toBeCloseTo(Math.PI / 2); // toward port
    expect(Math.abs(headingAlong(0, 1))).toBeCloseTo(Math.PI);
  });
});

describe('tetherPoints', () => {
  it('runs from the sheave to the vehicle', () => {
    const rov: Vec3 = [-30, -40, 0];
    const pts = tetherPoints(rov, 16);
    expect(pts).toHaveLength(16);
    expect(dist(pts[0], LARS_TIP)).toBeLessThan(1e-9);
    expect(dist(pts[15], rov)).toBeLessThan(1e-9);
  });

  it('bellies out with the current, more as more is paid out', () => {
    const belly = (rov: Vec3) => {
      const mid = tetherPoints(rov, 3)[1];
      const straight: Vec3 = [(LARS_TIP[0] + rov[0]) / 2, (LARS_TIP[1] + rov[1]) / 2, (LARS_TIP[2] + rov[2]) / 2];
      return dist(mid, straight);
    };
    expect(belly([LARS_TIP[0], 0, LARS_TIP[2]])).toBeLessThan(belly([-30, -45, 0]));
  });
});

describe('diveStatusAt', () => {
  it('reports the phase with depth in metres and overall progress', () => {
    expect(diveStatusAt(1).phase).toBe('Launching over the side');
    expect(diveStatusAt(LOWER + DESCEND + 2).phase).toMatch(/^On bottom · \d+ m$/);
    expect(diveStatusAt(DIVE_DURATION / 2).progress).toBeCloseTo(0.5);
  });
});
