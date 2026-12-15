import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHARK_LENGTH } from './sharkSwim';

/**
 * sharkModel — a procedural oceanic whitetip, SHARK_LENGTH long, head
 * toward −Z, for one InstancedMesh holding all the sharks.
 *
 * A lathed torpedo with a pointed snout; a tall, rounded first dorsal and
 * the long paddle-like pectorals the species is known for, both with the
 * mottled white tips that name it; a small second dorsal; and a
 * heterocercal tail, the upper lobe longer. Bronze-grey above, white
 * below.
 *
 * Sharks swim by sweeping the tail side to side (fish do; whales go up
 * and down): the vertex shader sends a lateral wave down the body, growing
 * toward the tail. Each instance carries `aSwim` = (phase, strength).
 */

const BACK = new THREE.Color('#5d5a52');
const FLANK = new THREE.Color('#8a877d');
const BELLY = new THREE.Color('#e3e4df');
const TIP = new THREE.Color('#eef0ec');

const L = SHARK_LENGTH;

export function paint(
  g: THREE.BufferGeometry,
  colorAt: (p: THREE.Vector3, ny: number) => THREE.Color,
) {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = colorAt(p, nor.getY(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

const shade = new THREE.Color();
function countershade(_: THREE.Vector3, ny: number): THREE.Color {
  shade.copy(BELLY).lerp(FLANK, THREE.MathUtils.smoothstep(ny, -0.45, -0.1));
  return shade.lerp(BACK, THREE.MathUtils.smoothstep(ny, 0.0, 0.5));
}

/** A fin from a 2D outline, in the YZ plane (vertical), root at y = 0. */
export function verticalFin(shape: THREE.Shape): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(shape, 6).rotateY(-Math.PI / 2); // shape X → +Z (tailward)
}

/** Paint a fin dark at the root and white over its outer `tip` fraction. */
function finPaint(height: (p: THREE.Vector3) => number, span: number, tip = 0.28) {
  return (p: THREE.Vector3) =>
    shade
      .copy(BACK)
      .lerp(TIP, THREE.MathUtils.smoothstep(height(p) / span, 1 - tip, 1 - tip + 0.08));
}

/** Wind a flat, roughly horizontal fin so its face (and normal) points up:
 *  mirroring for the left side would otherwise leave one fin facing down,
 *  dark under the sky light. */
export function faceUp(g: THREE.BufferGeometry): void {
  g.computeVertexNormals();
  if (g.getAttribute('normal').getY(0) >= 0) return;
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  g.computeVertexNormals();
}

export function sharkGeometry(): THREE.BufferGeometry {
  // Body, tail (0) to snout (1): radius as a fraction of length
  const stations: [number, number][] = [
    [0.0, 0.012],
    [0.08, 0.022],
    [0.2, 0.045],
    [0.4, 0.085],
    [0.58, 0.1],
    [0.72, 0.095],
    [0.85, 0.075],
    [0.94, 0.045],
    [1.0, 0.0],
  ];
  const body = new THREE.LatheGeometry(
    stations.map(([s, r]) => new THREE.Vector2(r * L, s * L)),
    14,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0, L / 2)
    .scale(0.85, 1, 1); // a little deeper than wide
  paint(body, countershade);

  // First dorsal: tall, broadly rounded tip
  const d1 = new THREE.Shape();
  d1.moveTo(0, 0);
  d1.quadraticCurveTo(L * 0.04, L * 0.12, L * 0.1, L * 0.16);
  d1.quadraticCurveTo(L * 0.15, L * 0.17, L * 0.15, L * 0.12);
  d1.quadraticCurveTo(L * 0.13, L * 0.05, L * 0.2, 0);
  d1.lineTo(0, 0);
  const dorsal = verticalFin(d1).translate(0, L * 0.085, -L * 0.1);
  paint(
    dorsal,
    finPaint((p) => p.y - L * 0.085, L * 0.17),
  );

  // Second dorsal: small
  const d2 = new THREE.Shape();
  d2.moveTo(0, 0);
  d2.lineTo(L * 0.03, L * 0.035);
  d2.lineTo(L * 0.06, 0);
  d2.lineTo(0, 0);
  const dorsal2 = verticalFin(d2).translate(0, L * 0.04, L * 0.22);
  paint(dorsal2, () => BACK);

  // Tail: heterocercal, the upper lobe long and swept
  const tl = new THREE.Shape();
  tl.moveTo(0, 0);
  tl.quadraticCurveTo(L * 0.1, L * 0.06, L * 0.2, L * 0.17); // upper lobe leading edge
  tl.quadraticCurveTo(L * 0.14, L * 0.07, L * 0.12, L * 0.0); // notch
  tl.quadraticCurveTo(L * 0.12, -L * 0.05, L * 0.1, -L * 0.09); // lower lobe
  tl.quadraticCurveTo(L * 0.05, -L * 0.03, 0, 0);
  const tail = verticalFin(tl).translate(0, 0, L / 2 - L * 0.04);
  paint(tail, (p) =>
    shade
      .copy(BACK)
      .lerp(TIP, THREE.MathUtils.smoothstep(Math.abs(p.y) / (L * 0.17), 0.75, 0.85)),
  );

  // Pectorals: long, broad paddles, angled down and back
  const pecs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(L * 0.14, L * 0.02, L * 0.28, L * 0.12); // leading edge, out
    s.quadraticCurveTo(L * 0.3, L * 0.17, L * 0.24, L * 0.17); // rounded tip
    s.quadraticCurveTo(L * 0.12, L * 0.13, 0, L * 0.12); // trailing edge
    s.lineTo(0, 0);
    const span = L * 0.3;
    const g = new THREE.ShapeGeometry(s, 6)
      .rotateX(Math.PI / 2) // into XZ, chord toward +Z
      .rotateZ(-0.35) // droop
      .scale(side, 1, 1)
      .translate(side * L * 0.07, -L * 0.05, -L * 0.18);
    faceUp(g);
    paint(
      g,
      finPaint((p) => Math.abs(p.x) - L * 0.07, span),
    );
    pecs.push(g);
  }

  const parts = [body, dorsal, dorsal2, tail, ...pecs];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function sharkMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aSwim; // phase, strength',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Lateral wave down the body: the head holds nearly still, the
        // tail sweeps widest
        float along = clamp((position.z + ${(L * 0.25).toFixed(3)}) / ${(L * 0.8).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(aSwim.x - position.z * 1.8) * along * along * aSwim.y * ${(L * 0.09).toFixed(3)};`,
      );
  };
  m.customProgramCacheKey = () => 'shark';
  return m;
}
