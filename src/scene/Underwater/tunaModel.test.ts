import { describe, it, expect } from 'vitest';
import { tunaGeometry } from './tunaModel';

describe('tuna model', () => {
  it('has finite positions and unit normals everywhere (a NaN blacks out the frame through bloom)', () => {
    const g = tunaGeometry();
    const n = g.getAttribute('normal');
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
      const len = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      expect(Number.isFinite(len)).toBe(true);
      expect(len).toBeGreaterThan(0.5);
    }
  });
});
