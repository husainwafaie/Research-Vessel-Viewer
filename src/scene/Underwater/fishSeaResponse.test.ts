import { describe, expect, it } from 'vitest';
import {
  COMFORT_CEILING,
  COMFORT_SURGE,
  MAX_SINK,
  comfortDepth,
  schoolSink,
  schoolTightness,
  surgeAtDepth,
} from './fishSeaResponse';

// Band tops (world y) of the three species in FishSchools
const SILVERSIDE_TOP = -5;
const BLUE_JACK_TOP = -13;
const GROUPER_TOP = -36;

describe('surgeAtDepth', () => {
  it('decays with depth and scales with the sea', () => {
    expect(surgeAtDepth(20, 1)).toBeLessThan(surgeAtDepth(5, 1));
    expect(surgeAtDepth(10, 2)).toBeCloseTo(2 * surgeAtDepth(10, 1));
  });
});

describe('comfortDepth', () => {
  it('sits at the ceiling in calm to moderate seas', () => {
    expect(comfortDepth(0.3)).toBe(COMFORT_CEILING);
    expect(comfortDepth(1)).toBe(COMFORT_CEILING);
  });

  it('deepens as the sea roughens, where the flow is back to comfort', () => {
    const d2 = comfortDepth(2);
    const d3 = comfortDepth(3);
    expect(d2).toBeGreaterThan(COMFORT_CEILING);
    expect(d3).toBeGreaterThan(d2);
    expect(surgeAtDepth(d3, 3)).toBeCloseTo(COMFORT_SURGE, 4);
  });
});

describe('schoolSink', () => {
  it('leaves every school in place up to a moderate sea', () => {
    for (const top of [SILVERSIDE_TOP, BLUE_JACK_TOP, GROUPER_TOP]) {
      expect(schoolSink(top, 0.3)).toBe(0);
      expect(schoolSink(top, 1)).toBe(0);
    }
  });

  it('sends shallow schools down furthest in a rough sea, bottom fish not at all', () => {
    const silver = schoolSink(SILVERSIDE_TOP, 3);
    const jack = schoolSink(BLUE_JACK_TOP, 3);
    expect(silver).toBeGreaterThan(jack);
    expect(jack).toBeGreaterThan(0);
    expect(schoolSink(GROUPER_TOP, 3)).toBe(0);
    expect(silver).toBeLessThanOrEqual(MAX_SINK);
  });

  it('grows smoothly with the sea, so schools drift rather than jump', () => {
    let last = 0;
    for (let a = 1; a <= 3; a += 0.05) {
      const s = schoolSink(SILVERSIDE_TOP, a);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s - last).toBeLessThan(1);
      last = s;
    }
  });
});

describe('schoolTightness', () => {
  it('packs schools only in rough water', () => {
    expect(schoolTightness(0.3)).toBe(1);
    expect(schoolTightness(1)).toBe(1);
    expect(schoolTightness(2)).toBeLessThan(1);
    expect(schoolTightness(3)).toBeCloseTo(0.65);
    expect(schoolTightness(10)).toBeCloseTo(0.65);
  });
});
