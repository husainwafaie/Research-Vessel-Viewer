import { beforeEach, describe, expect, it } from 'vitest';
import { claimHorizon, resetHorizon } from './horizonWeather';

describe('horizon weather', () => {
  beforeEach(resetHorizon);

  it('lets one cell up at a time, then the other once it is gone', () => {
    expect(claimHorizon('squall', 10, 130)).toBe(true);
    expect(claimHorizon('storm', 60, 250)).toBe(false);
    expect(claimHorizon('storm', 129, 300)).toBe(false);
    expect(claimHorizon('storm', 130, 310)).toBe(true);
    expect(claimHorizon('squall', 200, 320)).toBe(false);
  });

  it('never stands in the way of the same kind planning its next', () => {
    expect(claimHorizon('storm', 0, 180)).toBe(true);
    expect(claimHorizon('storm', 100, 280)).toBe(true);
  });
});
