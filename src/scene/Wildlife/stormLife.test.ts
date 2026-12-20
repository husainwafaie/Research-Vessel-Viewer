import { describe, it, expect } from 'vitest';
import { mulberry32 } from '@lib/random';
import {
  BUILD,
  FAR,
  LIFE,
  MATURE,
  NEAR,
  SOUND_SPEED,
  flashAt,
  planStorm,
  stormAt,
  thunderFor,
  type Vec3,
} from './stormLife';

const cam: Vec3 = [20, 15, 80];
const storm = (seed: number) => planStorm(cam, [0.2, -0.1, -1], mulberry32(seed));

describe('thunderstorm', () => {
  it('stands a kilometre and a half or two off, and builds, rains and fades', () => {
    for (let seed = 1; seed < 20; seed++) {
      const s = storm(seed);
      const c = stormAt(s, 0).centre;
      const d = Math.hypot(c[0] - cam[0], c[2] - cam[2]);
      expect(d).toBeGreaterThan(NEAR * 0.9);
      expect(d).toBeLessThan(FAR * 1.1);
      expect(stormAt(s, 0).rain).toBe(0);
      expect(stormAt(s, BUILD + 10).rain).toBe(1);
      expect(stormAt(s, LIFE).cloud).toBe(0);
      expect(stormAt(s, LIFE + 1).phase).toBe('gone');
    }
  });

  it('strikes through its mature life, never two flashes at once', () => {
    for (let seed = 1; seed < 20; seed++) {
      const s = storm(seed);
      expect(s.strikes.length).toBeGreaterThan(8);
      expect(s.strikes.some((k) => k.kind === 'ground')).toBe(true);
      for (let k = 0; k < s.strikes.length; k++) {
        const a = s.strikes[k];
        // Only while the cloud is up
        expect(stormAt(s, a.at).cloud).toBeGreaterThan(0.5);
        if (k > 0) expect(a.at - s.strikes[k - 1].at).toBeGreaterThan(1.59);
        expect(a.strokes[0][1]).toBe(1);
      }
      // Most of them in the mature stage
      const mature = s.strikes.filter((k) => k.at > BUILD && k.at < BUILD + MATURE).length;
      expect(mature / s.strikes.length).toBeGreaterThan(0.7);
    }
  });

  it('flashes in strokes, dark between, the bolt only for ground strikes', () => {
    const s = storm(4);
    const k = s.strikes.find((x) => x.kind === 'ground' && x.strokes.length > 1)!;
    expect(flashAt(s, k.at + 0.01).intensity).toBeGreaterThan(0.6);
    expect(flashAt(s, k.at + 0.01).bolt).toBe(true);
    // Dark again well after
    expect(flashAt(s, k.at + 1.3).intensity).toBeLessThan(0.05);
    // Each later stroke brightens it again
    const [o, b] = k.strokes[1];
    expect(flashAt(s, k.at + o + 0.01).intensity).toBeGreaterThan(b * 0.6);
    const c = s.strikes.find((x) => x.kind === 'cloud')!;
    expect(flashAt(s, c.at + 0.01).bolt).toBe(false);
    // Between strikes, nothing
    let dark = 0;
    for (let t = BUILD; t < BUILD + MATURE; t += 0.1) if (flashAt(s, t).intensity < 0.01) dark++;
    expect(dark / (MATURE / 0.1)).toBeGreaterThan(0.8);
  });

  it('thunders after each flash, as late as sound takes to come', () => {
    const s = storm(6);
    for (const k of s.strikes) {
      const th = thunderFor(s, k, cam);
      expect(th.at - k.at).toBeCloseTo(th.distance / SOUND_SPEED, 6);
      expect(th.at - k.at).toBeGreaterThan(4);
      expect(th.loudness).toBeGreaterThan(0);
      expect(th.loudness).toBeLessThanOrEqual(1);
    }
  });
});
