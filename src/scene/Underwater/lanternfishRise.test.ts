import { describe, expect, it } from 'vitest';
import {
  AHEAD,
  canStartWave,
  COLUMN_RADIUS,
  COOLDOWN,
  createMigrants,
  END_Y,
  migrantAt,
  SETTLED_SPEED,
  START_Y,
  TRIGGER_Y,
  WAVE_TIME,
  waveCentre,
} from './lanternfishRise';

const fish = createMigrants(200);
const centre: [number, number] = [5, 12];

describe('migrantAt', () => {
  it('climbs steadily from the deep and is gone by the end of the wave', () => {
    for (const m of fish) {
      let lastY = -Infinity;
      for (let t = 0; t < WAVE_TIME; t += 0.5) {
        const p = migrantAt(m, centre, t);
        if (p.fade === 0) continue;
        expect(p.position[1]).toBeGreaterThan(lastY);
        expect(p.position[1]).toBeGreaterThan(START_Y);
        expect(p.position[1]).toBeLessThan(END_Y);
        lastY = p.position[1];
      }
      expect(migrantAt(m, centre, WAVE_TIME + 0.01).fade).toBe(0);
    }
  });

  it('stays in its column', () => {
    for (const m of fish) {
      for (let t = 0; t < WAVE_TIME; t += 1.3) {
        const p = migrantAt(m, centre, t);
        if (p.fade === 0) continue;
        const [x, , z] = p.position;
        expect(Math.hypot(x - centre[0], z - centre[1])).toBeLessThanOrEqual(COLUMN_RADIUS + 1e-9);
      }
    }
  });

  it('fades in out of the dark and out as it climbs, never popping', () => {
    for (const m of fish.slice(0, 20)) {
      let last = 0;
      for (let t = 0; t < WAVE_TIME + 1; t += 0.05) {
        const f = migrantAt(m, centre, t).fade;
        expect(Math.abs(f - last)).toBeLessThan(0.05);
        last = f;
      }
    }
  });

  it('swims head-up, round the spiral, along its own motion', () => {
    for (const m of fish.slice(0, 30)) {
      const t = m.delay + 10;
      const a = migrantAt(m, centre, t);
      const b = migrantAt(m, centre, t + 0.05);
      const v = a.position.map((p, i) => (b.position[i] - p) / 0.05);
      const len = Math.hypot(...v);
      const dot = a.heading.reduce((s, h, i) => s + h * (v[i] / len), 0);
      expect(dot).toBeGreaterThan(0.99);
      expect(a.heading[1]).toBeGreaterThan(0.6); // mostly upward
    }
  });

  it('arrives as a stream, not all at once', () => {
    const firstSeen = fish.map((m) => m.delay).sort((a, b) => a - b);
    expect(firstSeen[firstSeen.length - 1] - firstSeen[0]).toBeGreaterThan(8);
  });
});

describe('canStartWave', () => {
  it('needs the camera in the twilight zone', () => {
    expect(canStartWave(TRIGGER_Y + 1, 0, Infinity)).toBe(false);
    expect(canStartWave(TRIGGER_Y - 1, 0, Infinity)).toBe(true);
  });

  it('waits for the camera to settle', () => {
    expect(canStartWave(-40, SETTLED_SPEED + 1, Infinity)).toBe(false);
  });

  it('waits for the last wave to finish and a pause after it', () => {
    expect(canStartWave(-40, 0, WAVE_TIME)).toBe(false);
    expect(canStartWave(-40, 0, WAVE_TIME + COOLDOWN + 0.1)).toBe(true);
  });
});

describe('waveCentre', () => {
  it('puts the column ahead of the camera, level', () => {
    const [x, z] = waveCentre([10, -40, 20], [0.6, -0.5, -0.8]);
    expect(Math.hypot(x - 10, z - 20)).toBeCloseTo(AHEAD, 9);
    expect((x - 10) * 0.6 + (z - 20) * -0.8).toBeGreaterThan(0);
  });

  it('copes with a camera looking straight down', () => {
    const [x, z] = waveCentre([0, -40, 0], [0, -1, 0]);
    expect(Math.hypot(x, z)).toBeCloseTo(AHEAD, 9);
  });
});
