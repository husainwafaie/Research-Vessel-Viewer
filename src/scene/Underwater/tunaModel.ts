import * as THREE from 'three';
import { VERTEX_SILVER, silverGlint } from './fishMaterial';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TUNA_LENGTH as L } from './tunaRun';

/**
 * tunaModel — a yellowfin tuna, procedural, head toward −Z.
 *
 * A deep torpedo body pinched to a narrow keeled tail stalk; dark
 * metallic blue back, a faint golden stripe along the flank, silver
 * sides and a white belly. Long yellow sickle second-dorsal and anal
 * fins, rows of yellow finlets to the tail, and a tall stiff lunate
 * tail. Made for an InstancedMesh: the per-fish `aPhase` attribute and
 * the shared uTime drive the beat, almost all in the tail stalk and tail
 * as in a real tuna, the body held stiff.
 */

const NAVY = new THREE.Color('#14244a');
const STRIPE = new THREE.Color('#b9a24a');
const SILVER = new THREE.Color('#aab6c2');
const BELLY = new THREE.Color('#e6ebef');
const YELLOW = new THREE.Color('#e6c12a');
const FIN = new THREE.Color('#40465a');
const c = new THREE.Color();

/** Body half-height at u (0 snout, 1 tail fork). */
function bodyRadius(u: number): number {
  // The snout ring's u comes out a hair under 0 in floating point
  u = Math.min(1, Math.max(0, u));
  if (u < 0.08) return 0.11 * Math.sqrt(u / 0.08) + 0.004;
  if (u < 0.45) return 0.11 + 0.02 * Math.sin(((u - 0.08) / 0.37) * Math.PI * 0.5);
  return Math.max(0.012, 0.13 * (1 - ((u - 0.45) / 0.47) ** 1.4));
}

function paint(g: THREE.BufferGeometry, pick: (p: THREE.Vector3) => THREE.Color): void {
  const pos = g.getAttribute('position');
  const data = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = pick(v);
    data.set([k.r, k.g, k.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
}

/** A flat fin in the body's mid-plane from an outline in (z, y). */
function finShape(points: [number, number][]): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  // ShapeGeometry lies in XY: turn so shape x runs along z
  return new THREE.ShapeGeometry(shape, 4).rotateY(-Math.PI / 2);
}

export function tunaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const zAt = (u: number) => (u - 0.5) * L;

  // Body
  const seg = 30;
  const body = new THREE.CylinderGeometry(1, 1, L, 12, seg, false).rotateX(-Math.PI / 2);
  const pos = body.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getZ(i) / L + 0.5;
    const r = bodyRadius(u) * L;
    // Deep and narrow, more so at the stalk
    const w = u > 0.7 ? 0.55 : 0.72;
    pos.setXYZ(i, pos.getX(i) * r * w, pos.getY(i) * r, pos.getZ(i));
  }
  paint(body, (p) => {
    const u = p.z / L + 0.5;
    const r = bodyRadius(u) * L;
    const h = p.y / Math.max(r, 1e-3);
    if (h > 0.35) return c.copy(NAVY);
    if (h > 0.18) return c.copy(STRIPE).lerp(NAVY, 0.25);
    return c.copy(SILVER).lerp(BELLY, THREE.MathUtils.smoothstep(-h, 0.1, 0.7));
  });
  parts.push(body);

  // First dorsal, low; second dorsal and anal: long yellow sickles
  parts.push(paintAll(finShape([[zAt(0.3), 0.1 * L], [zAt(0.36), 0.2 * L], [zAt(0.47), 0.12 * L], [zAt(0.47), 0.1 * L]]), FIN));
  parts.push(paintAll(finShape([[zAt(0.52), 0.1 * L], [zAt(0.58), 0.32 * L], [zAt(0.6), 0.1 * L]]), YELLOW));
  parts.push(paintAll(finShape([[zAt(0.54), -0.1 * L], [zAt(0.6), -0.3 * L], [zAt(0.62), -0.1 * L]]), YELLOW));

  // Finlets, top and bottom, to the tail
  for (let k = 0; k < 7; k++) {
    const u = 0.64 + k * 0.035;
    const r = bodyRadius(u) * L;
    for (const s of [1, -1]) {
      parts.push(paintAll(finShape([[zAt(u), s * r * 0.9], [zAt(u + 0.03), s * (r + 0.03 * L)], [zAt(u + 0.03), s * r * 0.9]]), YELLOW));
    }
  }

  // Lunate tail: a tall, stiff crescent
  const tail: [number, number][] = [];
  for (let k = 0; k <= 10; k++) {
    const a = -1 + (2 * k) / 10;
    tail.push([zAt(0.92) + 0.16 * L * Math.abs(a) ** 1.3, a * 0.27 * L]);
  }
  for (let k = 10; k >= 0; k--) {
    const a = -1 + (2 * k) / 10;
    tail.push([zAt(0.92) + 0.04 * L + 0.06 * L * Math.abs(a) ** 0.7, a * 0.22 * L]);
  }
  parts.push(paintAll(finShape(tail), FIN));

  // Pectorals: long, thin, swept back
  for (const s of [1, -1]) {
    const pec = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(s * 0.06 * L, 0.01 * L, zAt(0.24)),
      new THREE.Vector3(s * 0.2 * L, -0.05 * L, zAt(0.5)),
      new THREE.Vector3(s * 0.06 * L, -0.02 * L, zAt(0.3)),
    ]);
    parts.push(paintAll(pec, FIN));
  }

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'color'].includes(name)) g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(flat)!;
  merged.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  return merged;
}

function paintAll(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  paint(g, () => color);
  return g;
}

export const tunaUniforms = { uTime: { value: 0 } };

export function tunaMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.15,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = tunaUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPhase;\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Thunniform: the body held stiff, the beat in the stalk and tail
        float along = clamp((position.z - ${(0.05 * L).toFixed(3)}) / ${(0.45 * L).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(uTime * 15.0 + aPhase - position.z * 2.2) * along * along * ${(0.09 * L).toFixed(3)};`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>\n${silverGlint(VERTEX_SILVER, 0.3)}`,
    );
  };
  m.customProgramCacheKey = () => 'tuna';
  return m;
}
