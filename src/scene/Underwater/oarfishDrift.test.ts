import { describe, expect, it } from 'vitest';
import { CYCLE, LENGTH, oarfishPose, tailward } from './oarfishDrift';
import { stemAt, LENGTH as SIPHON_LENGTH } from './siphonophoreDrift';
import { whaleSharkAt } from './whaleSharkSwim';

const SEAFLOOR = -52;
const span = (from: number, to: number, step: number, f: (t: number) => void) => {
  for (let t = from; t < to; t += step) f(t);
};
const tail = (t: number) => {
  const p = oarfishPose(t);
  const b = tailward(p);
  return [p.head[0] + b[0] * LENGTH, p.head[1] + b[1] * LENGTH, p.head[2] + b[2] * LENGTH];
};

describe('oarfish', () => {
  it('stays in the deep mid-water, well off the floor and below the sunlit band', () => {
    span(0, CYCLE * 3, 0.5, (t) => {
      const p = oarfishPose(t);
      for (const y of [p.head[1], tail(t)[1]]) {
        expect(y).toBeGreaterThan(SEAFLOOR + 10);
        expect(y).toBeLessThan(-24);
      }
    });
  });

  it('hangs head-up most of the time, and now and then glides near level', () => {
    let up = 0;
    let level = 0;
    let n = 0;
    span(0, CYCLE * 2, 0.25, (t) => {
      const p = oarfishPose(t);
      n++;
      if (p.pitch > 1.3 && p.head[1] > tail(t)[1] + LENGTH * 0.9) up++;
      if (Math.abs(p.pitch) < 0.15) level++;
    });
    expect(up / n).toBeGreaterThan(0.45);
    expect(level / n).toBeGreaterThan(0.25);
  });

  it('moves slowly and smoothly: no end of it ever swings fast', () => {
    span(0, CYCLE * 2, 0.1, (t) => {
      const a = oarfishPose(t);
      const b = oarfishPose(t + 0.1);
      const dHead = Math.hypot(b.head[0] - a.head[0], b.head[1] - a.head[1], b.head[2] - a.head[2]);
      const ta = tail(t);
      const tb = tail(t + 0.1);
      const dTail = Math.hypot(tb[0] - ta[0], tb[1] - ta[1], tb[2] - ta[2]);
      expect(dHead / 0.1).toBeLessThan(1);
      expect(dTail / 0.1).toBeLessThan(1);
      expect(Math.abs(b.pitch - a.pitch)).toBeLessThan(0.05);
      for (const v of [...a.head, a.yaw, a.pitch, a.roll, a.swim]) expect(Number.isFinite(v)).toBe(true);
    });
  });

  it('keeps clear of the siphonophore and the whale shark', () => {
    span(0, 1200, 1, (t) => {
      const p = oarfishPose(t);
      const pts = [p.head, tail(t)];
      for (let s = 0; s <= SIPHON_LENGTH; s += 4) {
        const q = stemAt(s, t);
        for (const o of pts) expect(Math.hypot(o[0] - q[0], o[1] - q[1], o[2] - q[2])).toBeGreaterThan(8);
      }
      const w = whaleSharkAt(t);
      for (const o of pts) expect(Math.hypot(o[0] - w[0], o[1] - w[1], o[2] - w[2])).toBeGreaterThan(4);
    });
  });
});
