import { describe, it, expect } from 'vitest';
import {
  AIRBORNE, BREACH_GAP, LAND_ROLL, RUN, breachBodyPoint, breachPose, fractionOut, planBreach,
  planDuration, type BreachPlan,
} from './whaleBreach';
import { WHALE_LENGTH } from '@scene/Underwater/whaleModel';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import { mulberry32 } from '@lib/random';

const plan: BreachPlan = { x: 100, z: -150, dx: 1, dz: 0, rollDir: 1, count: 2 };

describe('whale breach', () => {
  it('moves continuously through each breach', () => {
    for (const index of [0, 1]) {
      let prev = breachPose(plan, index * BREACH_GAP);
      for (let l = 0.02; l < RUN + AIRBORNE + 3; l += 0.02) {
        const p = breachPose(plan, index * BREACH_GAP + l);
        const step = Math.hypot(...p.position.map((v, i) => v - prev.position[i]));
        expect(step).toBeLessThan(0.02 * 12);
        expect(Math.abs(p.pitch - prev.pitch)).toBeLessThan(0.05);
        expect(Math.abs(p.roll - prev.roll)).toBeLessThan(0.05);
        prev = p;
      }
    }
  });

  it('starts out of sight below and ends there', () => {
    const start = breachPose(plan, 0);
    const head = breachBodyPoint(start, [0, 0, -WHALE_LENGTH / 2]);
    expect(head[1]).toBeLessThan(-8);
    expect(breachPose(plan, planDuration(plan) - 0.01).position[1]).toBeLessThan(-8);
    expect(breachPose(plan, planDuration(plan) + 1).phase).toBe('gone');
  });

  it('gets most of its body out at the top of the leap', () => {
    const top = breachPose(plan, RUN + AIRBORNE / 2);
    expect(top.phase).toBe('leap');
    expect(fractionOut(top)).toBeGreaterThan(0.65);
    const head = breachBodyPoint(top, [0, 0, -WHALE_LENGTH / 2]);
    expect(head[1]).toBeGreaterThan(7);
  });

  it('comes down flat on its side', () => {
    const land = breachPose(plan, RUN + AIRBORNE - 0.01);
    expect(Math.abs(land.pitch)).toBeLessThan(0.25);
    expect(Math.abs(land.roll)).toBeGreaterThan(LAND_ROLL * 0.9);
    // Nose and tail both near the surface: a broadside slam
    for (const z of [-WHALE_LENGTH / 2, WHALE_LENGTH / 2]) {
      expect(Math.abs(breachBodyPoint(land, [0, 0, z])[1])).toBeLessThan(2);
    }
  });

  it('is planned in open water, well clear of the ship', () => {
    for (let seed = 1; seed < 40; seed++) {
      const p = planBreach([20, 15, 70], [-0.3, -0.2, -1], mulberry32(seed));
      for (let t = 0; t < planDuration(p); t += 0.5) {
        const pose = breachPose(p, t);
        for (const z of [-WHALE_LENGTH / 2, 0, WHALE_LENGTH / 2]) {
          const q = breachBodyPoint(pose, [0, 0, z]);
          expect(hullValue(q[0], q[2])).toBeGreaterThan(2);
        }
      }
    }
  });
});
