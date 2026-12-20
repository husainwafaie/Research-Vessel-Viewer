import * as THREE from 'three';
import { VERTEX_SILVER, silverGlint } from './fishMaterial';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BARRACUDA_LENGTH as L } from './barracudaMill';

/**
 * barracudaModel — a chevron barracuda, procedural, head toward −Z.
 *
 * A long, slim, round body drawn out to a pointed snout with a jutting
 * lower jaw; gunmetal back, bright silver flanks crossed by dark chevron
 * bars (the V pointing forward), white belly; two small dorsal fins set
 * far apart, and a dark forked tail. Made for an InstancedMesh: the
 * per-fish `aPhase` and the shared uTime drive a gentle travelling wave
 * down the body, a slow cruise rather than a beat.
 */

const BACK = new THREE.Color('#3b4650');
const SILVER = new THREE.Color('#c3ccd3');
const BELLY = new THREE.Color('#eef1f3');
const BAR = new THREE.Color('#2a3138');
const FIN = new THREE.Color('#323a42');
const c = new THREE.Color();

/** Body half-height at u (0 snout, 1 tail fork). */
function bodyRadius(u: number): number {
  if (u < 0.14) return 0.055 * Math.sqrt(u / 0.14) + 0.002;
  if (u < 0.55) return 0.055;
  return Math.max(0.012, 0.055 * (1 - ((u - 0.55) / 0.4) ** 1.2));
}

function paint(g: THREE.BufferGeometry, pick: (p: THREE.Vector3) => THREE.Color): void {
  const pos = g.getAttribute('position');
  const data = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = pick(v.fromBufferAttribute(pos, i));
    data.set([k.r, k.g, k.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
}

function finShape(points: [number, number][], color: THREE.Color): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ShapeGeometry(shape, 3).rotateY(-Math.PI / 2);
  paint(g, () => color);
  return g;
}

export function barracudaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const zAt = (u: number) => (u - 0.5) * L;

  const body = new THREE.CylinderGeometry(1, 1, L, 10, 44, false).rotateX(-Math.PI / 2);
  const pos = body.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getZ(i) / L + 0.5;
    const r = bodyRadius(u) * L;
    let y = pos.getY(i) * r;
    // The lower jaw juts past the upper
    if (u < 0.08 && y < 0) y -= (0.08 - u) * 0.06 * L;
    pos.setXYZ(i, pos.getX(i) * r * 0.85, y, pos.getZ(i));
  }
  paint(body, (p) => {
    const u = p.z / L + 0.5;
    const r = bodyRadius(u) * L;
    const h = p.y / Math.max(r, 1e-3);
    let col = h > 0.45 ? c.copy(BACK) : c.copy(SILVER).lerp(BELLY, THREE.MathUtils.smoothstep(-h, 0.2, 0.8));
    // Chevrons: bars down the flank, bent forward into a V at mid-height
    if (u > 0.2 && u < 0.82 && h > -0.45) {
      const bar = Math.sin((u + Math.abs(h - 0.1) * 0.035) * Math.PI * 2 * 9);
      if (bar > 0.55) col = c.copy(col).lerp(BAR, 0.75);
    }
    return col;
  });
  parts.push(body);

  // Two small dorsals, far apart; anal fin under the second
  parts.push(finShape([[zAt(0.33), 0.045 * L], [zAt(0.37), 0.1 * L], [zAt(0.42), 0.045 * L]], FIN));
  parts.push(finShape([[zAt(0.62), 0.035 * L], [zAt(0.66), 0.08 * L], [zAt(0.7), 0.03 * L]], FIN));
  parts.push(finShape([[zAt(0.62), -0.035 * L], [zAt(0.66), -0.075 * L], [zAt(0.7), -0.03 * L]], FIN));
  // Forked tail
  parts.push(
    finShape(
      [
        [zAt(0.93), 0],
        [zAt(1.04), 0.09 * L],
        [zAt(1.0), 0.02 * L],
        [zAt(0.99), 0],
        [zAt(1.0), -0.02 * L],
        [zAt(1.04), -0.09 * L],
      ],
      FIN,
    ),
  );

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'color') g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(flat)!;
  merged.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  return merged;
}

export function barracudaMaterial(uTime: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.25,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPhase;\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // A slow wave down the body, growing toward the tail
        float along = clamp((position.z + ${(0.3 * L).toFixed(3)}) / ${(0.8 * L).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(uTime * 4.0 + aPhase - position.z * 4.5) * along * along * ${(0.05 * L).toFixed(3)};`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>\n${silverGlint(VERTEX_SILVER, 0.8)}`,
    );
  };
  m.customProgramCacheKey = () => 'barracuda';
  return m;
}
