import { describe, expect, it } from 'vitest';
import {
  FADE,
  FAN_RANGE,
  HOLD,
  LEAD_IN,
  LINE_END_Z,
  LINE_START_Z,
  PING_PERIOD,
  PULSE_TRAVEL,
  SONAR_ORIGIN,
  SURVEY_DURATION,
  SWATH_HALF_ANGLE,
  SWEEP,
  sonarFrameAt,
  surveyStatusAt,
  swathHalfWidth,
} from './sonarSurvey';
import { FLOOR_Y } from './seafloorHeight';

describe('sonarFrameAt', () => {
  it('is idle before the survey, after it, and for invalid times', () => {
    for (const t of [-1, SURVEY_DURATION, SURVEY_DURATION + 5, NaN]) {
      const f = sonarFrameAt(t);
      expect(f.active).toBe(false);
      expect(f.coverage).toBe(0);
      expect(f.pinging).toBe(false);
    }
  });

  it('waits out the lead-in with nothing drawn', () => {
    const f = sonarFrameAt(LEAD_IN * 0.5);
    expect(f.active).toBe(true);
    expect(f.pinging).toBe(false);
    expect(f.coverage).toBe(0);
  });

  it('runs the line at constant speed from start to end', () => {
    expect(sonarFrameAt(LEAD_IN).front).toBeCloseTo(LINE_START_Z);
    expect(sonarFrameAt(LEAD_IN + SWEEP / 2).front).toBeCloseTo((LINE_START_Z + LINE_END_Z) / 2);
    expect(sonarFrameAt(LEAD_IN + SWEEP + 0.01).front).toBe(LINE_END_Z);
  });

  it('pings only during the sweep, at full coverage', () => {
    expect(sonarFrameAt(LEAD_IN + 1).pinging).toBe(true);
    expect(sonarFrameAt(LEAD_IN + 1).coverage).toBe(1);
    const held = sonarFrameAt(LEAD_IN + SWEEP + HOLD / 2);
    expect(held.pinging).toBe(false);
    expect(held.pulse).toBe(-1);
    expect(held.echo).toBe(0);
    expect(held.coverage).toBe(1);
  });

  it('fades the swath out monotonically', () => {
    const start = LEAD_IN + SWEEP + HOLD;
    let prev = 1;
    for (let i = 1; i <= 10; i++) {
      const c = sonarFrameAt(start + (FADE * i) / 10 - 1e-6).coverage;
      expect(c).toBeLessThanOrEqual(prev);
      prev = c;
    }
    expect(prev).toBeLessThan(0.01);
  });

  it('sends each pulse down then echoes it, every ping period', () => {
    const ping = LEAD_IN + 3 * PING_PERIOD;
    expect(sonarFrameAt(ping + PULSE_TRAVEL / 2).pulse).toBeCloseTo(0.5);
    expect(sonarFrameAt(ping + PULSE_TRAVEL / 2).echo).toBe(0);
    const arrived = sonarFrameAt(ping + PULSE_TRAVEL + 1e-6);
    expect(arrived.pulse).toBe(-1);
    expect(arrived.echo).toBeCloseTo(1, 3);
    expect(sonarFrameAt(ping + PING_PERIOD - 0.01).echo).toBeLessThan(0.3);
  });
});

describe('swath geometry', () => {
  it('widens with depth below the transducer at the swath angle', () => {
    expect(swathHalfWidth(SONAR_ORIGIN.y)).toBe(0);
    expect(swathHalfWidth(SONAR_ORIGIN.y + 10)).toBe(0); // above: no swath
    const depth = SONAR_ORIGIN.y - FLOOR_Y;
    expect(swathHalfWidth(FLOOR_Y)).toBeCloseTo(depth * Math.tan(SWATH_HALF_ANGLE));
    // A 130° fan covers over four times the water depth across the track
    expect((2 * swathHalfWidth(FLOOR_Y)) / depth).toBeGreaterThan(4);
  });

  it('gives the fan enough range to reach the floor at its outer beams', () => {
    const edgeDepth = FAN_RANGE * Math.cos(SWATH_HALF_ANGLE);
    expect(SONAR_ORIGIN.y - edgeDepth).toBeCloseTo(FLOOR_Y);
  });

  it('runs the line past both ends of the hull', () => {
    expect(LINE_START_Z).toBeLessThan(-60);
    expect(LINE_END_Z).toBeGreaterThan(60);
  });
});

describe('surveyStatusAt', () => {
  it('names each phase and tracks whole-survey progress', () => {
    expect(surveyStatusAt(0)).toEqual({ phase: 'Lowering to survey depth', progress: 0 });
    expect(surveyStatusAt(LEAD_IN + SWEEP / 2).phase).toBe('Running line · 50%');
    expect(surveyStatusAt(LEAD_IN + SWEEP + 1).phase).toBe('Swath complete');
    expect(surveyStatusAt(SURVEY_DURATION * 2).progress).toBe(1);
    expect(surveyStatusAt(SURVEY_DURATION / 2).progress).toBeCloseTo(0.5);
  });
});
