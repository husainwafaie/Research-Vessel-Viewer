import { describe, it, expect } from 'vitest';
import {
  molaStateAt, molaPoseAt, CYCLE, FIN_Y, FIN_TOP, BASK_Y, HALF_THICKNESS, BASK_ROLL,
  MOLA_LENGTH, MAX_PITCH,
} from './molaDrift';
import { hullValue } from '@scene/Vessel/hullWaterplane';
import { createTurtles, turtlePoseAt } from './turtleSwim';

const ts = Array.from({ length: 3000 }, (_, i) => i * 0.1);

describe('mola routine', () => {
  it('moves continuously: no jumps in height, roll, speed or distance', () => {
    const dt = 1 / 60;
    for (let t = 0; t < CYCLE * 2; t += dt) {
      const a = molaStateAt(t);
      const b = molaStateAt(t + dt);
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.05);
      expect(Math.abs(b.roll - a.roll)).toBeLessThan(0.05);
      expect(Math.abs(b.speed - a.speed)).toBeLessThan(0.01);
      const d = b.distance - a.distance;
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThan(0.02);
    }
  });

  it('shows its dorsal fin above the water while finning', () => {
    const s = ts.map(molaStateAt).find((x) => x.stage === 'finning')!;
    expect(s.y).toBeCloseTo(FIN_Y);
    expect(FIN_Y + FIN_TOP).toBeGreaterThan(0.5);
    // ...but not its body
    expect(FIN_Y + MOLA_LENGTH * 0.42).toBeLessThan(0);
  });

  it('basks on its side with the upper flank awash', () => {
    const s = ts.map(molaStateAt).find((x) => x.stage === 'bask')!;
    expect(s.roll).toBeCloseTo(BASK_ROLL);
    expect(BASK_Y + HALF_THICKNESS).toBeGreaterThan(0);
    expect(BASK_Y).toBeLessThan(0);
  });

  it('never pitches steeply', () => {
    for (const t of ts) expect(Math.abs(molaPoseAt(t).pitch)).toBeLessThanOrEqual(MAX_PITCH);
  });

  it('stays clear of the hull and the turtles', () => {
    const turtles = createTurtles(3);
    for (const t of ts) {
      const [x, y, z] = molaPoseAt(t).position;
      expect(hullValue(x, z)).toBeGreaterThan(4);
      for (const tt of turtles) {
        const [tx, ty, tz] = turtlePoseAt(tt, t).position;
        expect(Math.hypot(x - tx, y - ty, z - tz)).toBeGreaterThan(MOLA_LENGTH);
      }
    }
  });
});
