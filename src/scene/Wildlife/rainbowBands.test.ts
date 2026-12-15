import { describe, it, expect } from 'vitest';
import { antisolarDirection, bowColour, PRIMARY, SECONDARY } from './rainbowBands';
import { SUN_DIRECTION } from '../Environment/sunConfig';
import { planSquall, squallAt, BUILD, CLOUD_BASE, RAIN_WIDTH } from './squallLife';
import { SURFACE_VIEW } from '@store/scene.store';
import { mulberry32 } from '@lib/random';

const deg = (r: number) => (r * 180) / Math.PI;

describe('rainbow bands', () => {
  it('centres the bow opposite the sun, below the horizon', () => {
    const a = antisolarDirection();
    expect(Math.hypot(...a)).toBeCloseTo(1, 9);
    expect(a[1]).toBeLessThan(0);
    // Same azimuth as the sun, reversed
    const sunAz = Math.atan2(SUN_DIRECTION.x, SUN_DIRECTION.z);
    expect(Math.atan2(-a[0], -a[2])).toBeCloseTo(sunAz, 9);
  });

  it('puts red outside and violet inside the primary, reversed in the secondary', () => {
    const peak = (from: number, to: number, ch: 0 | 1 | 2) => {
      let best = from;
      for (let t = from; t <= to; t += 0.01) if (bowColour(t)[ch] > bowColour(best)[ch]) best = t;
      return best;
    };
    const [r1, g1, b1] = [0, 1, 2].map((c) => peak(38, 46, c as 0 | 1 | 2));
    expect(r1).toBeGreaterThan(g1);
    expect(g1).toBeGreaterThan(b1);
    const [r2, g2, b2] = [0, 1, 2].map((c) => peak(48, 56, c as 0 | 1 | 2));
    expect(r2).toBeLessThan(g2);
    expect(g2).toBeLessThan(b2);
  });

  it('makes the secondary fainter, the band between them dark and the inside pale', () => {
    const lum = (t: number) => bowColour(t).reduce((a, b) => a + b, 0);
    expect(lum(SECONDARY.green)).toBeLessThan(lum(PRIMARY.green) * 0.6);
    expect(lum(SECONDARY.green)).toBeGreaterThan(lum(PRIMARY.green) * 0.3);
    // Alexander's dark band, darker than just inside the primary
    expect(lum(46.5)).toBeLessThan(0.05);
    expect(lum(36)).toBeGreaterThan(lum(46.5));
    // Nothing far from the bows
    expect(lum(10)).toBeLessThan(1e-3);
    expect(lum(70)).toBeLessThan(1e-3);
  });

  it('falls across squalls off the opening view, which looks away from the sun', () => {
    const cam = SURFACE_VIEW.position;
    const fwd = SURFACE_VIEW.target.map((v, i) => v - cam[i]) as [number, number, number];
    const anti = antisolarDirection();
    let crossed = 0;
    const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      const sq = planSquall(cam, fwd, mulberry32(seed));
      const c = squallAt(sq, BUILD + 10).centre;
      // Sample the curtain: across its width, sea to cloud base
      let near = Infinity;
      const toC = [c[0] - cam[0], c[2] - cam[2]];
      const hl = Math.hypot(toC[0], toC[1]);
      const across = [-toC[1] / hl, toC[0] / hl];
      for (let u = -0.6; u <= 0.6; u += 0.05) {
        for (let y = 0; y <= CLOUD_BASE; y += 10) {
          const p = [c[0] + across[0] * u * RAIN_WIDTH, y, c[2] + across[1] * u * RAIN_WIDTH];
          const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
          const len = Math.hypot(d[0], d[1], d[2]);
          const theta = deg(Math.acos((d[0] * anti[0] + d[1] * anti[1] + d[2] * anti[2]) / len));
          near = Math.min(near, Math.abs(theta - PRIMARY.green));
        }
      }
      if (near < 0.5) crossed++;
    }
    // Most squalls seen from the opening view wear a bow
    expect(crossed / N).toBeGreaterThan(0.6);
  });
});
