import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  createOceanGeometry,
  DEFAULT_OCEAN_GRID,
  LOW_OCEAN_GRID,
  oceanRingRadii,
} from './oceanGeometry';
import { WAVES } from './oceanWaves';

describe.each([
  ['default', DEFAULT_OCEAN_GRID],
  ['low quality', LOW_OCEAN_GRID],
])('oceanRingRadii (%s grid)', (_, grid) => {
  const radii = oceanRingRadii(grid);

  it('is strictly increasing and reaches the outer radius', () => {
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1]);
    expect(radii[radii.length - 1]).toBeCloseTo(grid.outerRadius, 3);
  });

  it('resolves the shortest wave in the near field (≥ 4 samples per wavelength)', () => {
    const shortest = Math.min(...WAVES.map((w) => w.wavelength));
    const nearSpacings = radii
      .filter((r) => r <= grid.nearRadius)
      .map((r, i, arr) => (i === 0 ? r : r - arr[i - 1]));
    expect(Math.max(...nearSpacings)).toBeLessThanOrEqual(shortest / 4);
  });
});

describe('createOceanGeometry', () => {
  const geo = createOceanGeometry();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;

  it('lies flat in the XY plane with +Z normals (drops into three Water)', () => {
    for (let i = 0; i < pos.count; i += 97) expect(pos.getZ(i)).toBe(0);
    const n = geo.getAttribute('normal') as THREE.BufferAttribute;
    expect(n.getZ(123)).toBe(1);
  });

  it('faces +Z — first triangle winds counter-clockwise seen from above', () => {
    const idx = geo.index as THREE.BufferAttribute;
    const [a, b, c] = [idx.getX(0), idx.getX(1), idx.getX(2)].map(
      (i) => new THREE.Vector3(pos.getX(i), pos.getY(i), 0),
    );
    const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    expect(normal.z).toBeGreaterThan(0);
  });

  it('stays within a desktop-friendly vertex budget', () => {
    expect(pos.count).toBeLessThan(60_000);
  });

  it('low quality uses under half the vertices', () => {
    const low = createOceanGeometry(LOW_OCEAN_GRID);
    expect(low.getAttribute('position').count).toBeLessThan(pos.count / 2);
  });
});
