import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import {
  CLOUD_BASE,
  DECAY,
  FAR,
  FORM,
  LIFE,
  MATURE,
  NEAR,
  nextGap,
  OFF_CENTRE_MAX,
  OFF_CENTRE_MIN,
  planSpout,
  spoutAt,
  type Vec3,
} from './waterspout';

const cam: Vec3 = [40, 12, 60];
const fwd: Vec3 = [-0.55, -0.2, -0.8];

describe('waterspout planning', () => {
  const rand = mulberry32(3);
  const spouts = Array.from({ length: 200 }, () => planSpout(cam, fwd, rand));

  it('stands a few hundred metres out, off to one side of the view', () => {
    const f = Math.hypot(fwd[0], fwd[2]);
    for (const s of spouts) {
      const ox = s.x - cam[0];
      const oz = s.z - cam[2];
      const d = Math.hypot(ox, oz);
      expect(d).toBeGreaterThanOrEqual(NEAR - 1e-6);
      expect(d).toBeLessThanOrEqual(FAR + 1e-6);
      const cos = (ox * fwd[0] + oz * fwd[2]) / (d * f);
      const bearing = Math.acos(Math.min(1, cos));
      expect(bearing).toBeGreaterThanOrEqual(OFF_CENTRE_MIN - 1e-6);
      expect(bearing).toBeLessThanOrEqual(OFF_CENTRE_MAX + 1e-6);
    }
  });

  it('uses both sides of the view', () => {
    const cross = spouts.map((s) => fwd[0] * (s.z - cam[2]) - fwd[2] * (s.x - cam[0]));
    expect(cross.some((c) => c > 0)).toBe(true);
    expect(cross.some((c) => c < 0)).toBe(true);
  });

  it('creeps across the line of sight', () => {
    for (const s of spouts) {
      const ox = s.x - cam[0];
      const oz = s.z - cam[2];
      expect(Math.abs(s.dx * ox + s.dz * oz) / Math.hypot(ox, oz)).toBeLessThan(1e-6);
      expect(Math.hypot(s.dx, s.dz)).toBeCloseTo(1, 9);
    }
  });

  it('never comes near the ship, even as it drifts', () => {
    const { halfBeam, halfLength } = HULL_WATERPLANE;
    for (const s of spouts)
      for (let t = 0; t <= LIFE; t += 2) {
        const { foot } = spoutAt(s, t);
        expect(Math.hypot(foot[0], foot[2])).toBeGreaterThan(
          Math.max(halfBeam, halfLength) + 150,
        );
      }
  });

  it('copes with a camera looking straight down', () => {
    const s = planSpout(cam, [0, -1, 0], mulberry32(1));
    expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
  });
});

describe('waterspout life', () => {
  const s = planSpout(cam, fwd, mulberry32(9));

  it('lowers out of the cloud, then lifts back into it', () => {
    expect(spoutAt(s, 0).reach).toBe(0);
    let prev = 0;
    for (let t = 0; t <= FORM; t += 0.5) {
      const r = spoutAt(s, t).reach;
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    expect(spoutAt(s, FORM + 1).reach).toBe(1);
    expect(spoutAt(s, LIFE).reach).toBe(0);
    expect(spoutAt(s, LIFE).opacity).toBe(0);
  });

  it('kicks up spray only once the funnel is nearly down', () => {
    for (let t = 0; t <= LIFE; t += 0.25) {
      const st = spoutAt(s, t);
      if (st.reach < 0.75) expect(st.spray).toBe(0);
    }
    expect(spoutAt(s, FORM + MATURE / 2).spray).toBe(1);
    expect(spoutAt(s, LIFE).spray).toBe(0);
  });

  it('thins before it lifts as it ropes out', () => {
    const early = spoutAt(s, FORM + MATURE + DECAY * 0.25);
    expect(early.girth).toBeLessThan(0.8);
    expect(early.reach).toBe(1);
  });

  it('hangs from the cloud base and stands on the sea', () => {
    const st = spoutAt(s, FORM + 10);
    expect(st.top[1]).toBe(CLOUD_BASE);
    expect(st.foot[1]).toBe(0);
  });

  it('moves smoothly, the top lagging the foot', () => {
    let prev = spoutAt(s, 0);
    for (let t = 0.1; t <= LIFE; t += 0.1) {
      const st = spoutAt(s, t);
      expect(
        Math.hypot(st.foot[0] - prev.foot[0], st.foot[2] - prev.foot[2]),
      ).toBeLessThan(0.5);
      expect(Math.abs(st.reach - prev.reach)).toBeLessThan(0.05);
      expect(Math.abs(st.opacity - prev.opacity)).toBeLessThan(0.05);
      prev = st;
    }
    const late = spoutAt(s, LIFE * 0.9);
    const lag = (late.foot[0] - late.top[0]) * s.dx + (late.foot[2] - late.top[2]) * s.dz;
    expect(lag).toBeGreaterThan(20);
  });

  it('reports its phases in order', () => {
    expect(spoutAt(s, 1).phase).toBe('form');
    expect(spoutAt(s, FORM + 1).phase).toBe('mature');
    expect(spoutAt(s, FORM + MATURE + 1).phase).toBe('decay');
    expect(spoutAt(s, LIFE + 1).phase).toBe('gone');
  });

  it('leaves a quiet gap before the next', () => {
    const r = mulberry32(5);
    for (let i = 0; i < 50; i++) expect(nextGap(r)).toBeGreaterThan(LIFE + 60);
  });
});
