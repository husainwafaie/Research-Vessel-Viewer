import { describe, it, expect } from 'vitest';
import { cuttlefishGeometry } from './cuttlefishModel';

describe('cuttlefish model', () => {
  it('has a finite, unit normal everywhere (a NaN blacks out the frame through bloom)', () => {
    const g = cuttlefishGeometry();
    const n = g.getAttribute('normal');
    const p = g.getAttribute('position');
    for (let i = 0; i < n.count; i++) {
      const len = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      expect(Number.isFinite(len)).toBe(true);
      expect(len).toBeGreaterThan(0.5);
      expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
    }
  });
});
