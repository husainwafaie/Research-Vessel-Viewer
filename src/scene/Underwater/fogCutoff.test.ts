import { describe, expect, it } from 'vitest';
import { BRIGHTEST_LIT, FOG_CUTOFF, FOGGED_OUT_GLSL } from './fogCutoff';

describe('fog cutoff', () => {
  it('drops less than one 8-bit step of the brightest lit colour', () => {
    expect(FOG_CUTOFF * BRIGHTEST_LIT).toBeLessThan(1 / 255);
  });

  it('bakes the cutoff into the shader', () => {
    expect(FOGGED_OUT_GLSL).toContain(`< ${FOG_CUTOFF.toFixed(4)}`);
  });
});
