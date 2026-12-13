import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DOLPHIN_LENGTH } from './dolphinSwim';

/**
 * dolphinModel — a procedural bottlenose, DOLPHIN_LENGTH long, head toward
 * −Z (as the whale), for one InstancedMesh holding the whole pod.
 *
 * A lathed body with the species' profile — rounded melon, a crease, then
 * the short stout beak — a swept-back dorsal fin, small flippers and wide
 * flukes. Vertex colours carry the countershading: dark grey cape, paler
 * flanks, near-white belly.
 *
 * The material strokes the flukes in the vertex shader (up and down, as
 * all cetaceans swim). Each instance carries its own stroke phase and
 * strength in `aSwim`, so the pod beats out of step and a dolphin in the
 * air holds its tail still.
 */

const CAPE = new THREE.Color('#262d33');
const FLANK = new THREE.Color('#58636c');
const BELLY = new THREE.Color('#c4c9cc');

function paint(geometry: THREE.BufferGeometry, colorAt: (ny: number) => THREE.Color): void {
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(normals.count * 3);
  for (let i = 0; i < normals.count; i++) {
    const c = colorAt(normals.getY(i));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

const shade = new THREE.Color();
function countershade(ny: number): THREE.Color {
  shade.copy(BELLY).lerp(FLANK, THREE.MathUtils.smoothstep(ny, -0.55, -0.05));
  return shade.lerp(CAPE, THREE.MathUtils.smoothstep(ny, 0.1, 0.55));
}

export function dolphinGeometry(): THREE.BufferGeometry {
  const L = DOLPHIN_LENGTH;

  // Body profile, tail (0) to beak tip (1): radius as a fraction of length
  const stations: [number, number][] = [
    [0.0, 0.012],
    [0.06, 0.028],
    [0.18, 0.05],
    [0.32, 0.085],
    [0.47, 0.105],
    [0.6, 0.11],
    [0.72, 0.1],
    [0.82, 0.084],
    [0.875, 0.07], // melon
    [0.905, 0.048], // crease
    [0.93, 0.03], // beak
    [0.985, 0.022],
    [1.0, 0.0],
  ];
  const profile = stations.map(([s, r]) => new THREE.Vector2(r * L, s * L));
  const body = new THREE.LatheGeometry(profile, 16)
    .rotateX(-Math.PI / 2) // axis along −Z, beak forward
    .translate(0, 0, L / 2)
    .scale(1, 0.92, 1);
  paint(body, countershade);

  // Dorsal fin: tall, falcate, swept back, standing on the back mid-body
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.quadraticCurveTo(L * 0.07, L * 0.06, L * 0.13, L * 0.115); // leading edge
  fin.quadraticCurveTo(L * 0.1, L * 0.05, L * 0.15, 0); // trailing edge, hooked
  fin.lineTo(0, 0);
  const dorsal = new THREE.ShapeGeometry(fin, 5)
    .rotateY(-Math.PI / 2) // shape X → +Z (tailward)
    .translate(0, L * 0.1, -L * 0.08);
  paint(dorsal, () => CAPE);

  // Flippers: short, rounded, angled down and back behind the head
  const flippers: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const flipper = new THREE.SphereGeometry(1, 10, 5)
      .scale(L * 0.075, 0.012 * L, L * 0.03)
      .translate(side * L * 0.075, 0, 0) // root at the origin
      .rotateY(side * -0.6)
      .rotateZ(side * -0.6)
      .translate(side * L * 0.07, -L * 0.055, -L * 0.2);
    paint(flipper, () => FLANK);
    flippers.push(flipper);
  }

  // Flukes: a swept crescent with a central notch, in the horizontal plane
  const span = L * 0.3;
  const fluke = new THREE.Shape();
  fluke.moveTo(0, 0.04);
  fluke.bezierCurveTo(span * 0.25, 0.06, span * 0.45, -0.04, span * 0.5, -0.12 * L);
  fluke.bezierCurveTo(span * 0.3, -0.09 * L, span * 0.12, -0.085 * L, 0, -0.05 * L);
  fluke.bezierCurveTo(-span * 0.12, -0.085 * L, -span * 0.3, -0.09 * L, -span * 0.5, -0.12 * L);
  fluke.bezierCurveTo(-span * 0.45, -0.04, -span * 0.25, 0.06, 0, 0.04);
  const flukes = new THREE.ShapeGeometry(fluke, 6)
    .rotateX(Math.PI / 2) // into the XZ plane, trailing edge toward +Z
    .translate(0, 0, L / 2 - 0.02);
  paint(flukes, () => CAPE);

  const parts = [body, dorsal, ...flippers, flukes];
  parts.forEach((g) => g.deleteAttribute('uv'));
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function dolphinMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    // Wet skin: a soft sheen of sky on the back as it breaks the surface
    roughness: 0.45,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSwim; // stroke phase, strength')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Fluke stroke: a vertical wave travelling tailward, growing from
        // nothing behind the dorsal fin to full at the flukes
        float along = clamp((position.z + ${(DOLPHIN_LENGTH * 0.05).toFixed(3)}) / ${(DOLPHIN_LENGTH * 0.55).toFixed(3)}, 0.0, 1.0);
        transformed.y += sin(aSwim.x - position.z * 2.2) * along * along * aSwim.y * ${(DOLPHIN_LENGTH * 0.07).toFixed(3)};`,
      );
  };
  return m;
}
