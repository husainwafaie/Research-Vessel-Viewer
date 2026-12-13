import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FISH_LENGTH } from './flyingFishFlight';

/**
 * flyingFishModel — a procedural flying fish, FISH_LENGTH long, head toward
 * −Z, for one InstancedMesh holding the whole school.
 *
 * A slim torpedo body, deep blue on the back and bright silver beneath;
 * huge pectoral fins that are the "wings", a smaller pair of pelvic fins
 * behind them, and a forked tail with the lower lobe longer — the lobe it
 * sculls with when it taxis along the surface.
 *
 * `aFin` tags the pectoral (1) and pelvic (0.6) fin vertices. Each instance
 * carries `aPose` = (spread, tail phase, tail beat): the vertex shader
 * folds the fins back along the body as spread falls (in the water) and
 * opens them flat to glide, and sweeps the tail side to side while it
 * sculls.
 */

const BACK = new THREE.Color('#1b3a63');
const FLANK = new THREE.Color('#7f9bb6');
const BELLY = new THREE.Color('#dfe6ec');
const WING = new THREE.Color('#9fb9d4');

function paint(geometry: THREE.BufferGeometry, colorAt: (ny: number) => THREE.Color, fin: number) {
  geometry.deleteAttribute('uv');
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(normals.count * 3);
  for (let i = 0; i < normals.count; i++) {
    const c = colorAt(normals.getY(i));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aFin', new THREE.BufferAttribute(new Float32Array(normals.count).fill(fin), 1));
}

const shade = new THREE.Color();
function countershade(ny: number): THREE.Color {
  shade.copy(BELLY).lerp(FLANK, THREE.MathUtils.smoothstep(ny, -0.5, 0.0));
  return shade.lerp(BACK, THREE.MathUtils.smoothstep(ny, 0.05, 0.5));
}

/** A fin as a flat shape in the XZ plane, root along the body at x = 0. */
function wing(span: number, chord: number, side: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(span * 0.55, -chord * 0.2, span, chord * 0.45); // leading edge
  s.quadraticCurveTo(span * 0.7, chord * 0.9, span * 0.25, chord * 1.0); // trailing edge
  s.lineTo(0, chord * 0.55);
  s.lineTo(0, 0);
  // Shape X → side, shape Y → +Z (tailward). That turns the face down;
  // mirroring for the left fin flips the winding back up, the right fin
  // has it flipped by hand, so both fins face the sky
  const g = new THREE.ShapeGeometry(s, 5).rotateX(Math.PI / 2);
  if (side < 0) g.scale(-1, 1, 1);
  else flipWinding(g);
  g.computeVertexNormals();
  return g;
}

function flipWinding(g: THREE.BufferGeometry): void {
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
}

export function flyingFishGeometry(): THREE.BufferGeometry {
  const L = FISH_LENGTH;

  // Body: tail (0) to snout (1), radius as a fraction of length
  const stations: [number, number][] = [
    [0.0, 0.01],
    [0.1, 0.025],
    [0.3, 0.05],
    [0.55, 0.065],
    [0.78, 0.062],
    [0.9, 0.05],
    [0.97, 0.03],
    [1.0, 0.0],
  ];
  const profile = stations.map(([s, r]) => new THREE.Vector2(r * L, s * L));
  const body = new THREE.LatheGeometry(profile, 10)
    .rotateX(-Math.PI / 2)
    .translate(0, 0, L / 2)
    .scale(0.9, 1, 1);
  paint(body, countershade, 0);

  // Pectorals: the wings, rooted high on the flank just behind the head
  const pectorals = [-1, 1].map((side) => {
    const g = wing(L * 0.62, L * 0.32, side).translate(side * L * 0.04, L * 0.02, -L * 0.2);
    paint(g, () => WING, 1);
    return g;
  });
  // Pelvics: a second, smaller pair further back
  const pelvics = [-1, 1].map((side) => {
    const g = wing(L * 0.26, L * 0.14, side).translate(side * L * 0.03, -L * 0.03, L * 0.12);
    paint(g, () => WING, 0.6);
    return g;
  });

  // Tail: a deep fork in the vertical plane, the lower lobe longer
  const fork = new THREE.Shape();
  fork.moveTo(0, 0);
  fork.lineTo(L * 0.24, L * 0.13);
  fork.lineTo(L * 0.13, 0.0);
  fork.lineTo(L * 0.32, -L * 0.17);
  fork.lineTo(0, 0);
  const tail = new THREE.ShapeGeometry(fork)
    .rotateY(-Math.PI / 2) // shape X → +Z (tailward), Y stays up
    .translate(0, 0, L / 2 - 0.01);
  paint(tail, () => BACK, 0);

  const parts = [body, ...pectorals, ...pelvics, tail];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function flyingFishMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    // Silvery scales: a glint of sun and sky as the school turns
    metalness: 0.55,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });
  const L = FISH_LENGTH;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aFin;
        attribute vec3 aPose; // spread, tail phase, tail beat`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aFin > 0.0) {
          // Folded: pressed back along the flank. Spread: flat out, the
          // pectorals with a slight upward dihedral, as gliders hold them
          float reach = abs(transformed.x);
          float fold = 1.0 - aPose.x;
          transformed.x *= mix(1.0, 0.18, fold);
          transformed.z += reach * fold * 0.9;
          transformed.y += reach * (aPose.x * 0.18 * step(0.9, aFin) - fold * 0.1);
        }
        // Tail sculls side to side, from mid-body back
        float along = clamp((transformed.z) / ${(L * 0.5).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(aPose.y) * along * along * aPose.z * ${(L * 0.16).toFixed(3)};`,
      );
  };
  // Distinct program: the patch differs from other standard materials
  m.customProgramCacheKey = () => 'flying-fish';
  return m;
}
