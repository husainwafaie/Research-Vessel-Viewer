import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BACK_AT_FIN, FIN_AT, FIN_HEIGHT, ORCA_LENGTH } from './orcaTravel';

/**
 * orcaModel — a procedural killer whale, head toward −Z, for an
 * InstancedMesh holding the whole pod.
 *
 * Lofted from elliptical cross-sections along the body: a blunt rounded
 * head, a deep powerful body, a tail stock that narrows and deepens. The
 * pattern is painted per vertex: glossy black; the white chin and belly
 * running back into the lobes up the flanks behind the fin; the white
 * eye patch above and behind the eye; the grey saddle behind the fin;
 * flukes white beneath. Paddle-shaped flippers, a dorsal fin whose height
 * each instance sets (a bull's is nearly twice a female's), broad flukes.
 *
 * Per instance `aOrca` = (stroke phase, stroke strength, fin height): the
 * vertex shader strokes the tail up and down with a wave that grows toward
 * the flukes, and raises the fin.
 */

const L = ORCA_LENGTH;
const BLACK = new THREE.Color('#0c0d0f');
const WHITE = new THREE.Color('#e9ecec');
const SADDLE = new THREE.Color('#6d7378');
const c = new THREE.Color();

function profile(table: [number, number][], s: number): number {
  for (let i = 1; i < table.length; i++) {
    if (s <= table[i][0]) {
      const [s0, v0] = table[i - 1];
      const [s1, v1] = table[i];
      const u = (s - s0) / (s1 - s0);
      return v0 + (v1 - v0) * u * u * (3 - 2 * u);
    }
  }
  return table[table.length - 1][1];
}

// Snout (0) to tail (1), fractions of length
const WIDTH: [number, number][] = [
  [0, 0.012], [0.04, 0.05], [0.15, 0.085], [0.35, 0.1], [0.55, 0.085],
  [0.75, 0.045], [0.88, 0.02], [1, 0.012],
];
const TOP: [number, number][] = [
  [0, 0.015], [0.05, 0.05], [0.17, 0.085], [FIN_AT, BACK_AT_FIN], [0.6, 0.085],
  [0.78, 0.05], [0.9, 0.03], [1, 0.012],
];
const BOTTOM: [number, number][] = [
  [0, 0.02], [0.06, 0.06], [0.25, 0.1], [0.45, 0.1], [0.65, 0.075],
  [0.82, 0.04], [0.92, 0.022], [1, 0.012],
];

/** The orca's pattern at a body point: s along, a around (0 = right side,
 *  π/2 = top), as a colour. */
function pattern(s: number, a: number, out: THREE.Color): THREE.Color {
  const up = Math.sin(a);
  const side = Math.abs(Math.cos(a));
  // Belly and chin, white below; behind the fin the white rises up the
  // flank in a lobe
  const lobe = Math.exp(-(((s - 0.6) / 0.07) ** 2)) * 0.75;
  const bellyLine = -0.55 + lobe;
  let white = s > 0.03 && s < 0.78 && up < bellyLine ? 1 : 0;
  // Narrowing to a point toward the tail
  if (s > 0.68 && up > -0.85 + (0.78 - s) * 2) white = 0;
  // Eye patch: an oval above and behind the eye
  const ex = (s - 0.17) / 0.045;
  const ey = (up - 0.25) / 0.17;
  if (side > 0.45 && ex * ex + ey * ey < 1) white = 1;
  if (white) return out.copy(WHITE);
  // Grey saddle across the back behind the fin
  if (s > FIN_AT + 0.04 && s < FIN_AT + 0.16 && up > 0.72) return out.copy(SADDLE);
  return out.copy(BLACK);
}

function body(): THREE.BufferGeometry {
  const RINGS = 80;
  const SEGS = 24;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= RINGS; r++) {
    const s = r / RINGS;
    const w = profile(WIDTH, s) * L;
    const top = profile(TOP, s) * L;
    const bot = profile(BOTTOM, s) * L;
    const z = (s - 0.5) * L;
    for (let k = 0; k < SEGS; k++) {
      const a = (k / SEGS) * Math.PI * 2;
      pos.push(Math.cos(a) * w, Math.sin(a) * (Math.sin(a) > 0 ? top : bot), z);
      pattern(s, a, c);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < RINGS; r++) {
    for (let k = 0; k < SEGS; k++) {
      const a = r * SEGS + k;
      const b = r * SEGS + ((k + 1) % SEGS);
      idx.push(a, a + SEGS, b, b, a + SEGS, b + SEGS);
    }
  }
  const tip = pos.length / 3;
  pos.push(0, 0, -L / 2 - 0.004 * L);
  col.push(BLACK.r, BLACK.g, BLACK.b);
  for (let k = 0; k < SEGS; k++) idx.push(tip, (k + 1) % SEGS, k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function paint(g: THREE.BufferGeometry, pick: (p: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const data = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = pick(v);
    data.set([k.r, k.g, k.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

/** Marks how far each vertex is up the fin (0 elsewhere), so the shader
 *  can raise the fin per instance. */
function finLift(g: THREE.BufferGeometry, base: number): void {
  const p = g.getAttribute('position');
  const data = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) data[i] = Math.max(0, p.getY(i) - base);
  g.setAttribute('aFinUp', new THREE.BufferAttribute(data, 1));
}

export function orcaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const b = body();
  finLift(b, Infinity);
  parts.push(b);

  // Dorsal fin: a female's falcate fin; per instance it's stretched up
  const base = BACK_AT_FIN * L - 0.02 * L;
  const h = FIN_HEIGHT * L + 0.02 * L;
  const fin = new THREE.Shape();
  fin.moveTo(-0.07 * L, 0);
  fin.quadraticCurveTo(-0.03 * L, h * 0.55, 0.03 * L, h);
  fin.quadraticCurveTo(0.02 * L, h * 0.4, 0.07 * L, 0);
  fin.lineTo(-0.07 * L, 0);
  const finGeo = new THREE.ExtrudeGeometry(fin, { depth: 0.012 * L, bevelEnabled: false, curveSegments: 8 })
    .translate(0, 0, -0.006 * L)
    .rotateY(-Math.PI / 2)
    .translate(0, base, (FIN_AT - 0.5) * L);
  paint(finGeo, () => BLACK);
  finLift(finGeo, base);
  parts.push(finGeo);

  // Flippers: big rounded paddles, low behind the head
  for (const side of [-1, 1]) {
    const f = new THREE.SphereGeometry(1, 12, 8)
      .scale(0.075 * L, 0.012 * L, 0.05 * L)
      .rotateZ(side * -0.55)
      .rotateY(side * 0.35)
      .translate(side * 0.11 * L, -0.06 * L, -0.24 * L);
    paint(f, () => BLACK);
    finLift(f, Infinity);
    parts.push(f);
  }

  // Flukes: black above, white beneath
  const fl = new THREE.Shape();
  fl.moveTo(0, 0);
  fl.quadraticCurveTo(0.07 * L, 0.0, 0.13 * L, 0.07 * L);
  fl.quadraticCurveTo(0.09 * L, 0.085 * L, 0.015 * L, 0.075 * L);
  fl.lineTo(0, 0.06 * L);
  fl.lineTo(0, 0);
  for (const side of [-1, 1]) {
    const top = new THREE.ShapeGeometry(fl, 6).rotateX(Math.PI / 2).scale(side, 1, 1).translate(0, 0.003 * L, 0.45 * L);
    paint(top, () => BLACK);
    finLift(top, Infinity);
    const under = new THREE.ShapeGeometry(fl, 6).rotateX(Math.PI / 2).scale(side, 1, 1).translate(0, -0.003 * L, 0.45 * L);
    paint(under, () => WHITE);
    finLift(under, Infinity);
    parts.push(top, under);
  }

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color', 'aFinUp'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
  }
  const merged = mergeGeometries(flat)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function orcaMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aOrca;\nattribute float aFinUp;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Taller fin per instance (a bull's stands nearly twice as high)
        transformed.y += aFinUp * (aOrca.z - 1.0);
        // Fluke stroke: up and down, growing toward the tail
        float along = clamp((position.z + ${(0.05 * L).toFixed(3)}) / ${(0.55 * L).toFixed(3)}, 0.0, 1.0);
        transformed.y += sin(aOrca.x - position.z * 0.55) * along * along * aOrca.y * ${(0.05 * L).toFixed(3)};`,
      );
  };
  m.customProgramCacheKey = () => 'orca';
  return m;
}
