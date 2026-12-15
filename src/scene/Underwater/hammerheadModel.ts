import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHARK_LENGTH } from './sharkSwim';
import { paint, verticalFin, faceUp } from './sharkModel';

/**
 * hammerheadModel — a procedural scalloped hammerhead, head toward −Z,
 * built at the whitetip's length so it can share sharkMaterial's
 * tail-sweep shader (instances scale it to HAMMERHEAD_LENGTH).
 *
 * The cephalofoil is a flat, wide blade across the snout, its front edge
 * scalloped (the "scalloped" of the name), with the eyes at the tips. A
 * slim body, the very tall sickle-shaped first dorsal hammerheads are
 * known by, small falcate pectorals, and a long upper tail lobe. Olive-
 * bronze grey above, white below; pectoral tips dusky.
 */

const BACK = new THREE.Color('#5e6157');
const FLANK = new THREE.Color('#8d9084');
const BELLY = new THREE.Color('#e6e7e1');
const DUSKY = new THREE.Color('#3a3c36');
const EYE = new THREE.Color('#0c0d0c');

const L = SHARK_LENGTH;

const shade = new THREE.Color();
function countershade(_: THREE.Vector3, ny: number): THREE.Color {
  shade.copy(BELLY).lerp(FLANK, THREE.MathUtils.smoothstep(ny, -0.45, -0.1));
  return shade.lerp(BACK, THREE.MathUtils.smoothstep(ny, 0.0, 0.5));
}

export function hammerheadGeometry(): THREE.BufferGeometry {
  // Body, tail (0) to snout (1): slimmer than the whitetip's, and the
  // head narrows into the base of the hammer
  const stations: [number, number][] = [
    [0.0, 0.011],
    [0.08, 0.02],
    [0.2, 0.04],
    [0.4, 0.075],
    [0.58, 0.086],
    [0.74, 0.078],
    [0.88, 0.052],
    [0.95, 0.034],
    [1.0, 0.0],
  ];
  const body = new THREE.LatheGeometry(
    stations.map(([s, r]) => new THREE.Vector2(r * L, s * L)),
    14,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0, L / 2)
    .scale(0.85, 1, 1);
  paint(body, countershade);

  // Cephalofoil: a blade ~0.27 L across, swept back at the tips, the
  // front edge scalloped by a notch at the middle and one either side
  const half = L * 0.135;
  const chord = L * 0.07;
  const blade = new THREE.Shape();
  blade.moveTo(-half, chord * 0.35);
  blade.quadraticCurveTo(-half * 1.04, -chord * 0.15, -half * 0.8, -chord * 0.45);
  blade.quadraticCurveTo(-half * 0.55, -chord * 0.62, -half * 0.42, -chord * 0.5);
  blade.quadraticCurveTo(-half * 0.2, -chord * 0.75, 0, -chord * 0.55);
  blade.quadraticCurveTo(half * 0.2, -chord * 0.75, half * 0.42, -chord * 0.5);
  blade.quadraticCurveTo(half * 0.55, -chord * 0.62, half * 0.8, -chord * 0.45);
  blade.quadraticCurveTo(half * 1.04, -chord * 0.15, half, chord * 0.35);
  blade.quadraticCurveTo(half * 0.55, chord * 0.2, L * 0.03, chord * 0.55);
  blade.lineTo(-L * 0.03, chord * 0.55);
  blade.quadraticCurveTo(-half * 0.55, chord * 0.2, -half, chord * 0.35);
  const thickness = L * 0.022;
  const hammer = new THREE.ExtrudeGeometry(blade, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: thickness * 0.3,
    bevelSegments: 2,
    curveSegments: 8,
  })
    .translate(0, 0, -thickness / 2)
    .rotateX(Math.PI / 2) // shape Y → −Z (forward), extrusion → vertical
    .translate(0, L * 0.005, -L / 2 + chord * 0.75);
  hammer.computeVertexNormals();
  paint(hammer, countershade);

  // Eyes at the tips of the hammer
  const eyes: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const e = new THREE.SphereGeometry(L * 0.011, 8, 6)
      .translate(side * half * 1.0, L * 0.004, -L / 2 + chord * 0.62);
    paint(e, () => EYE);
    eyes.push(e);
  }

  // First dorsal: very tall and sickle-shaped, the trailing edge concave
  const d1 = new THREE.Shape();
  d1.moveTo(0, 0);
  d1.quadraticCurveTo(L * 0.05, L * 0.12, L * 0.1, L * 0.21); // leading edge
  d1.quadraticCurveTo(L * 0.1, L * 0.1, L * 0.15, L * 0.02); // concave trailing edge
  d1.lineTo(L * 0.17, 0);
  d1.lineTo(0, 0);
  const dorsal = verticalFin(d1).translate(0, L * 0.07, -L * 0.1);
  paint(dorsal, () => BACK);

  const d2 = new THREE.Shape();
  d2.moveTo(0, 0);
  d2.lineTo(L * 0.025, L * 0.03);
  d2.lineTo(L * 0.05, 0);
  d2.lineTo(0, 0);
  const dorsal2 = verticalFin(d2).translate(0, L * 0.035, L * 0.23);
  paint(dorsal2, () => BACK);

  // Tail: a long upper lobe, a small lower one
  const tl = new THREE.Shape();
  tl.moveTo(0, 0);
  tl.quadraticCurveTo(L * 0.1, L * 0.05, L * 0.22, L * 0.15);
  tl.quadraticCurveTo(L * 0.15, L * 0.06, L * 0.13, 0);
  tl.quadraticCurveTo(L * 0.12, -L * 0.04, L * 0.09, -L * 0.07);
  tl.quadraticCurveTo(L * 0.05, -L * 0.02, 0, 0);
  const tail = verticalFin(tl).translate(0, 0, L / 2 - L * 0.04);
  paint(tail, () => BACK);

  // Pectorals: short and falcate, dusky at the tips
  const pecs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(L * 0.08, L * 0.02, L * 0.16, L * 0.09);
    s.quadraticCurveTo(L * 0.12, L * 0.08, L * 0.1, L * 0.09);
    s.quadraticCurveTo(L * 0.05, L * 0.08, 0, L * 0.08);
    s.lineTo(0, 0);
    const span = L * 0.16;
    const g = new THREE.ShapeGeometry(s, 6)
      .rotateX(Math.PI / 2)
      .rotateZ(-0.3)
      .scale(side, 1, 1)
      .translate(side * L * 0.06, -L * 0.045, -L * 0.2);
    faceUp(g);
    paint(g, (p) =>
      shade.copy(BACK).lerp(DUSKY, THREE.MathUtils.smoothstep((Math.abs(p.x) - L * 0.06) / span, 0.6, 0.9)),
    );
    pecs.push(g);
  }

  // ExtrudeGeometry is non-indexed; merging needs all or none indexed
  const parts = [body, hammer, ...eyes, dorsal, dorsal2, tail, ...pecs].map((g) =>
    g.index ? g.toNonIndexed() : g,
  );
  for (const g of parts) {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}
