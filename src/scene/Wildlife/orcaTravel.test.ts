import { describe, it, expect } from 'vitest';
import {
  DURATION, ROLL, SLAP, SPY, FLUKE_TIP, SNOUT, finTip, orcaPoint, orcaPoseAt, planPod, type Pod,
} from './orcaTravel';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import { mulberry32 } from '@lib/random';

const pod = (seed = 1): Pod => planPod([80, 30, 120], [-80, -25, -120], mulberry32(seed));

describe('orca pod', () => {
  it('moves every member smoothly', () => {
    const p = pod();
    p.members.forEach((_, i) => {
      let prev = orcaPoseAt(p, i, 0);
      for (let t = 0.05; t < DURATION; t += 0.05) {
        const q = orcaPoseAt(p, i, t);
        const v = Math.hypot(...q.position.map((x, k) => x - prev.position[k])) / 0.05;
        expect(v).toBeLessThan(6);
        // Under 1.6 rad/s, even slapping
        expect(Math.abs(q.pitch - prev.pitch)).toBeLessThan(0.08);
        prev = q;
      }
    });
  });

  it('shows the dorsal fin at the top of each roll, and hides under between', () => {
    const p = pod(2);
    p.members.forEach((m, i) => {
      let rolls = 0;
      for (let t = 0; t < DURATION; t += 0.1) {
        const q = orcaPoseAt(p, i, t);
        if (Math.abs(q.roll - 0.5) < 0.02) {
          rolls++;
          expect(orcaPoint(p, i, q, finTip(m.fin))[1]).toBeGreaterThan(0.3);
        }
        if (q.roll < 0 && q.spy < 0.01 && q.slap < 0.01) {
          expect(orcaPoint(p, i, q, finTip(m.fin))[1]).toBeLessThan(0.2);
        }
      }
      expect(rolls).toBeGreaterThan(DURATION / (ROLL * 6));
    });
  });

  it('spy-hops with the head well clear of the water', () => {
    const p = pod(3);
    const i = SPY.member;
    let best = -Infinity;
    for (let t = SPY.at * DURATION; t < SPY.at * DURATION + 14; t += 0.1) {
      best = Math.max(best, orcaPoint(p, i, orcaPoseAt(p, i, t), SNOUT)[1]);
    }
    expect(best).toBeGreaterThan(p.members[i].length / 4);
  });

  it('lobtails with the flukes lifting clear and slapping down', () => {
    const p = pod(4);
    const i = SLAP.member;
    let up = 0;
    let downs = 0;
    let prev = 0;
    for (let t = SLAP.at * DURATION; t < SLAP.at * DURATION + 10; t += 0.05) {
      const y = orcaPoint(p, i, orcaPoseAt(p, i, t), FLUKE_TIP)[1];
      up = Math.max(up, y);
      if (prev > 0 && y <= 0) downs++;
      prev = y;
    }
    expect(up).toBeGreaterThan(0.6);
    expect(downs).toBeGreaterThanOrEqual(2);
  });

  it('keeps the members apart and the pod clear of the ship', () => {
    for (let seed = 1; seed < 12; seed++) {
      const p = pod(seed);
      for (let t = 0; t < DURATION; t += 0.5) {
        const poses = p.members.map((_, i) => orcaPoseAt(p, i, t));
        for (let a = 0; a < poses.length; a++) {
          const q = poses[a].position;
          expect(hullValue(q[0], q[2])).toBeGreaterThan(3);
          for (let b = a + 1; b < poses.length; b++) {
            const r = poses[b].position;
            expect(Math.hypot(q[0] - r[0], q[2] - r[2])).toBeGreaterThan(2.5);
          }
        }
      }
    }
  });
});
