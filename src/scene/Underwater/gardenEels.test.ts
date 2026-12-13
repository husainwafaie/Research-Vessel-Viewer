import { describe, expect, it } from 'vitest';
import {
  COLONY,
  COLONY_RADIUS,
  DUCK_RATE,
  layoutColony,
  MIN_SPACING,
  RISE_RATE,
  stepEel,
  swayAt,
  type EelState,
} from './gardenEels';
import { floorAt } from './octopusLife';
import { HOME } from './octopusLife';

const run = (
  eel: ReturnType<typeof layoutColony>[number],
  s: EelState,
  distance: number,
  seconds: number,
  dt = 1 / 30,
) => {
  for (let t = 0; t < seconds; t += dt) s = stepEel(eel, s, distance, dt);
  return s;
};

describe('garden eel colony layout', () => {
  const eels = layoutColony(40);

  it('fills the colony, every burrow inside it and on the sand', () => {
    expect(eels).toHaveLength(40);
    for (const e of eels) {
      expect(
        Math.hypot(e.burrow[0] - COLONY[0], e.burrow[2] - COLONY[1]),
      ).toBeLessThanOrEqual(COLONY_RADIUS);
      expect(e.burrow[1]).toBeCloseTo(floorAt(e.burrow[0], e.burrow[2]), 6);
    }
  });

  it('keeps burrows apart', () => {
    for (let i = 0; i < eels.length; i++)
      for (let j = i + 1; j < eels.length; j++) {
        const a = eels[i].burrow;
        const b = eels[j].burrow;
        expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThanOrEqual(MIN_SPACING);
      }
  });

  it('is the same every time (seeded)', () => {
    expect(layoutColony(40)).toEqual(eels);
  });

  it('stays clear of the octopus den', () => {
    for (const e of eels)
      expect(Math.hypot(e.burrow[0] - HOME[0], e.burrow[2] - HOME[1])).toBeGreaterThan(4);
  });
});

describe('garden eel shyness', () => {
  const [eel] = layoutColony(1);
  const up: EelState = { out: 1, clear: 100 };

  it('ducks fully into the burrow when the camera comes close', () => {
    const s = run(eel, up, eel.shy - 1, 1 / DUCK_RATE + 0.1);
    expect(s.out).toBe(0);
  });

  it('ignores a camera just outside its radius', () => {
    expect(run(eel, up, eel.shy + 0.5, 5).out).toBe(1);
  });

  it('waits after the camera leaves, then rises slowly', () => {
    const down: EelState = { out: 0, clear: 0 };
    expect(run(eel, down, 50, eel.wait - 0.2).out).toBe(0);
    const later = run(eel, down, 50, eel.wait + 1);
    expect(later.out).toBeGreaterThan(0);
    expect(later.out).toBeLessThan(0.5);
    expect(run(eel, down, 50, eel.wait + 1 / RISE_RATE + 0.2).out).toBe(1);
  });

  it('ducks far faster than it rises', () => {
    expect(DUCK_RATE).toBeGreaterThan(RISE_RATE * 5);
  });

  it('ducks again at once if the camera returns while it is rising', () => {
    const rising = run(eel, { out: 0, clear: 0 }, 50, eel.wait + 2);
    const s = stepEel(eel, rising, eel.shy - 1, 0.1);
    expect(s.out).toBeLessThan(rising.out);
    expect(s.clear).toBe(0);
  });

  it('empties nearest-first as the camera approaches', () => {
    const eels = layoutColony(40);
    const cam = [COLONY[0] + 14, COLONY[1]];
    const states = eels.map(() => ({ out: 1, clear: 100 }) as EelState);
    // Camera sweeps in toward the colony for a couple of seconds
    for (let t = 0; t < 1.5; t += 1 / 30) {
      cam[0] -= 4 / 30;
      eels.forEach((e, i) => {
        const d = Math.hypot(e.burrow[0] - cam[0], e.burrow[2] - cam[1]);
        states[i] = stepEel(e, states[i], d, 1 / 30);
      });
    }
    // Eels on the camera's side are down; the far side are still up
    const near = eels.map((e, i) => [e.burrow[0], states[i].out] as const);
    const east = near.filter(([x]) => x > COLONY[0] + 3).map(([, o]) => o);
    const west = near.filter(([x]) => x < COLONY[0] - 3).map(([, o]) => o);
    expect(Math.max(...east)).toBeLessThan(0.5);
    expect(Math.min(...west)).toBe(1);
  });
});

describe('garden eel sway', () => {
  it('is gentle and continuous', () => {
    const [eel] = layoutColony(1);
    let prev = swayAt(eel, 0);
    for (let t = 0.01; t < 20; t += 0.01) {
      const s = swayAt(eel, t);
      expect(Math.abs(s)).toBeLessThan(0.2);
      expect(Math.abs(s - prev)).toBeLessThan(0.01);
      prev = s;
    }
  });
});
