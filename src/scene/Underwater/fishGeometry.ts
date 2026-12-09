import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * createFishGeometry — procedural fish mesh: a lathed body plus a flat
 * tail-fin quad, merged into one BufferGeometry (~90 triangles).
 *
 * Local-space convention (matters for orientation and animation):
 *   +Z = head, −Z = tail. Object3D.lookAt() aims the +Z axis, so a scratch
 *   dummy can orient every instance along its swim direction in one call.
 *   X = lateral (flattened), Y = dorsal/ventral.
 *
 * @param length body length nose→tail in local units (uniform-scaled per fish)
 * @param height maximum body height in local units
 */
export function createFishGeometry(
  length: number,
  height: number,
): THREE.BufferGeometry {
  const half = length / 2;
  const r = height / 2;

  // Lathe profile along +Y: tail (−half) → nose (+half); x is the radius.
  // Fattest point sits ~35% back from the nose; the caudal peduncle
  // (tail stem) pinches nearly closed before the fin.
  const profile = [
    new THREE.Vector2(0.015 * r, -half),        // tail tip
    new THREE.Vector2(0.18 * r, -half * 0.6),   // caudal peduncle
    new THREE.Vector2(0.72 * r, -half * 0.1),   // rear body
    new THREE.Vector2(1.0 * r, half * 0.3),     // fattest point
    new THREE.Vector2(0.55 * r, half * 0.75),   // head taper
    new THREE.Vector2(0.02 * r, half),          // nose
  ];

  const body = new THREE.LatheGeometry(profile, 8);
  body.rotateX(Math.PI / 2); // lathe axis +Y → +Z, head now at +Z
  body.scale(0.38, 1, 1);    // flatten laterally — fish are tall, not round

  const fin = createCaudalFin(half, length, height);

  const merged = mergeGeometries([body, fin]);
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Forked caudal (tail) fin in the YZ plane: two swept lobes with a notch
 * between them — the silhouette of most fast schooling fish. Three
 * triangles fanning back from the peduncle. Indexed, with the same
 * attribute set as the lathed body so the two can be merged.
 */
function createCaudalFin(half: number, length: number, height: number): THREE.BufferGeometry {
  const rootZ = -half + length * 0.02; // overlaps the peduncle slightly
  const tipZ = -half - length * 0.24;
  const notchZ = -half - length * 0.12;
  const rootY = height * 0.06;
  const tipY = height * 0.72;

  // (z, y) outline: root top, upper lobe tip, notch, lower lobe tip, root bottom
  const outline: [number, number][] = [
    [rootZ, rootY],
    [tipZ, tipY],
    [notchZ, 0],
    [tipZ, -tipY],
    [rootZ, -rootY],
  ];

  const positions = new Float32Array(outline.length * 3);
  const normals = new Float32Array(outline.length * 3);
  const uvs = new Float32Array(outline.length * 2);
  outline.forEach(([z, y], i) => {
    positions.set([0, y, z], i * 3);
    normals.set([1, 0, 0], i * 3); // flat fin; material is double-sided
    uvs.set([(z - tipZ) / (rootZ - tipZ), y / (2 * tipY) + 0.5], i * 2);
  });

  const fin = new THREE.BufferGeometry();
  fin.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  fin.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  fin.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  fin.setIndex([
    0, 1, 2, // upper lobe
    0, 2, 4, // root, across the notch
    4, 2, 3, // lower lobe
  ]);
  return fin;
}
