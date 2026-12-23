import { describe, expect, it } from 'vitest';
import { LENGTH } from './oarfishDrift';
import { bodyDepth, oarfishGeometry } from './oarfishModel';

describe('oarfish model', () => {
  const g = oarfishGeometry();
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const kind = g.getAttribute('aKind');

  it('is a long ribbon: many times longer than deep, deep than thick', () => {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < pos.count; i++)
      if (kind.getX(i) === 0) {
        minX = Math.min(minX, pos.getX(i));
        maxX = Math.max(maxX, pos.getX(i));
      }
    expect(b.max.z - b.min.z).toBeGreaterThan(LENGTH * 0.98);
    expect(b.max.z - b.min.z).toBeLessThan(LENGTH * 1.05);
    expect(LENGTH / (bodyDepth(0.2) * 2)).toBeGreaterThan(20);
    expect(maxX - minX).toBeLessThan(bodyDepth(0.2) * 2 * 0.6);
  });

  it('carries every part: body, back fin, crest, oars and eyes', () => {
    const seen = new Set<number>();
    for (let i = 0; i < kind.count; i++) seen.add(kind.getX(i));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('has clean geometry: finite positions and unit normals', () => {
    for (let i = 0; i < pos.count; i++) {
      for (const v of [pos.getX(i), pos.getY(i), pos.getZ(i)]) expect(Number.isFinite(v)).toBe(true);
      const l = Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      expect(l).toBeGreaterThan(0.99);
      expect(l).toBeLessThan(1.01);
    }
  });
});
