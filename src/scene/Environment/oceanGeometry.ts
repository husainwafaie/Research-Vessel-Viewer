import * as THREE from 'three';

/**
 * createOceanGeometry — a radial grid for the displaced ocean surface.
 *
 * Waves need vertices to move, but a uniform grid fine enough for 12 m
 * waves across a 10 km sea would cost millions of triangles. Detail is only
 * needed where the camera looks closely — around the vessel at the origin —
 * so rings are evenly spaced in a near field, then grow geometrically to the
 * horizon, where fog swallows any detail anyway.
 *
 * Built in the XY plane (normal +Z), like PlaneGeometry, so it drops into
 * three's Water object, which rotates its mesh −90° about X.
 */
export interface OceanGridOptions {
  /** Radius of the evenly-spaced near field. */
  nearRadius: number;
  /** Ring spacing inside the near field. */
  nearSpacing: number;
  /** Outer radius of the whole surface. */
  outerRadius: number;
  /** Rings used to grow from nearRadius to outerRadius. */
  farRings: number;
  /** Vertices around each ring. */
  segments: number;
}

export const DEFAULT_OCEAN_GRID: OceanGridOptions = {
  nearRadius: 120,
  nearSpacing: 1.5,
  outerRadius: 10000,
  farRings: 100,
  segments: 256,
};

/**
 * Low render quality: ~40% of the vertices. Rings are still close enough
 * for ≥ 4 samples across the shortest wave, so the swell keeps its shape;
 * only the fine near-field facets get coarser.
 */
export const LOW_OCEAN_GRID: OceanGridOptions = {
  nearRadius: 120,
  nearSpacing: 3,
  outerRadius: 10000,
  farRings: 60,
  segments: 192,
};

/** Ring radii, innermost first (excludes the centre point). */
export function oceanRingRadii(opts: OceanGridOptions = DEFAULT_OCEAN_GRID): number[] {
  const radii: number[] = [];
  const nearRings = Math.round(opts.nearRadius / opts.nearSpacing);
  for (let i = 1; i <= nearRings; i++) radii.push(i * opts.nearSpacing);

  const growth = Math.pow(opts.outerRadius / opts.nearRadius, 1 / opts.farRings);
  let r = opts.nearRadius;
  for (let i = 0; i < opts.farRings; i++) {
    r *= growth;
    radii.push(r);
  }
  return radii;
}

export function createOceanGeometry(
  opts: OceanGridOptions = DEFAULT_OCEAN_GRID,
): THREE.BufferGeometry {
  const radii = oceanRingRadii(opts);
  const seg = opts.segments;
  const vertexCount = 1 + radii.length * seg;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  for (let v = 0; v < vertexCount; v++) normals[v * 3 + 2] = 1;

  // Vertex 0 is the centre; ring r (0-based) starts at 1 + r·seg
  radii.forEach((radius, ring) => {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const v = 1 + ring * seg + s;
      positions[v * 3] = Math.cos(a) * radius;
      positions[v * 3 + 1] = Math.sin(a) * radius;
    }
  });

  const indices: number[] = [];
  // Centre fan
  for (let s = 0; s < seg; s++) indices.push(0, 1 + s, 1 + ((s + 1) % seg));
  // Quads between consecutive rings, counter-clockwise (+Z facing)
  for (let ring = 0; ring < radii.length - 1; ring++) {
    const inner = 1 + ring * seg;
    const outer = inner + seg;
    for (let s = 0; s < seg; s++) {
      const s1 = (s + 1) % seg;
      indices.push(inner + s, outer + s, outer + s1);
      indices.push(inner + s, outer + s1, inner + s1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}
