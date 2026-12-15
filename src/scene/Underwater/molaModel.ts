import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOLA_LENGTH } from './molaDrift';
import { paint, verticalFin } from './sharkModel';

/**
 * molaModel — a procedural ocean sunfish, head toward −Z.
 *
 * A tall, laterally flattened disc that looks cut off behind: the tail is
 * a scalloped fringe (the clavus) between a long dorsal fin and a matching
 * anal fin, which do all the swimming. Small eye and puckered mouth, a
 * tiny pectoral. Mottled silver-grey, darker on the back and the fins.
 *
 * The dorsal and anal fins scull side to side together, both toward the
 * same side at once (their beat is synchronous, mirrored about the body
 * like a bird's wings): `aFin` is each vertex's lever out along a fin,
 * and the uScull / uPhase uniforms drive the sweep; the clavus ripples
 * gently with them.
 */

const L = MOLA_LENGTH;

const BACK = new THREE.Color('#6a7275');
const SIDE = new THREE.Color('#a1a9ab');
const BELLY = new THREE.Color('#cdd3d3');
const FIN = new THREE.Color('#545b5d');
const DARK = new THREE.Color('#141617');
const PALE = new THREE.Color('#d9dcda');

const shade = new THREE.Color();

/** Cheap 3D value hash for the mottling, in [0, 1). */
function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
/** Smooth-ish blotches: trilinear value noise at a coarse cell size. */
function blotch(p: THREE.Vector3): number {
  const c = L * 0.09;
  const x = p.x / c, y = p.y / c, z = p.z / c;
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  let v = 0;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let k = 0; k < 2; k++) {
    const w = (a ? sx : 1 - sx) * (b ? sy : 1 - sy) * (k ? sz : 1 - sz);
    v += w * hash3(ix + a, iy + b, iz + k);
  }
  return v;
}

function bodyColour(p: THREE.Vector3, ny: number): THREE.Color {
  shade.copy(BELLY).lerp(SIDE, THREE.MathUtils.smoothstep(ny, -0.6, -0.1));
  shade.lerp(BACK, THREE.MathUtils.smoothstep(ny, 0.2, 0.8));
  // Pale blotches over the flanks, as sunfish are mottled
  const m = THREE.MathUtils.smoothstep(blotch(p), 0.55, 0.75);
  return shade.lerp(PALE, m * 0.45);
}

/** Lever attribute: 0 on the body, rising out along a fin to `lever`. */
function withFin(g: THREE.BufferGeometry, leverAt: (p: THREE.Vector3) => number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const fin = new Float32Array(pos.count);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    fin[i] = leverAt(p);
  }
  g.setAttribute('aFin', new THREE.BufferAttribute(fin, 1));
  return g;
}

export function molaGeometry(): THREE.BufferGeometry {
  // Body: a flattened ellipsoid, the rear cut short into the clavus
  const body = new THREE.SphereGeometry(1, 32, 22);
  const pos = body.getAttribute('position');
  const v = new THREE.Vector3();
  const cut = L * 0.22;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.set(v.x * L * 0.15, v.y * L * 0.42, v.z * L * 0.5);
    // Blunt behind: compress everything past the cut
    if (v.z > cut) v.z = cut + (v.z - cut) * 0.3;
    // Thin toward the rim, as the body is a disc rather than an egg
    const rim = Math.hypot(v.y / (L * 0.42), v.z / (L * 0.5));
    v.x *= 1 - 0.35 * rim * rim;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  body.computeVertexNormals();
  paint(body, bodyColour);
  withFin(body, () => 0);

  // Dorsal fin: tall, swept back, the tip rounded. Shape x runs tailward
  const root = L * 0.3;
  const df = new THREE.Shape();
  df.moveTo(0, 0);
  df.quadraticCurveTo(L * 0.06, L * 0.36, L * 0.17, L * 0.62);
  df.quadraticCurveTo(L * 0.23, L * 0.7, L * 0.27, L * 0.6);
  df.quadraticCurveTo(L * 0.27, L * 0.3, L * 0.3, 0);
  df.lineTo(0, 0);
  const finLever = (p: THREE.Vector3) => Math.max(0, (Math.abs(p.y) - root) / (L * 0.65));
  const dorsal = verticalFin(df).translate(0, root, -L * 0.02);
  paint(dorsal, () => FIN);
  withFin(dorsal, finLever);
  const anal = verticalFin(df).scale(1, -1, 1).translate(0, -root, -L * 0.02);
  paint(anal, () => FIN);
  withFin(anal, finLever);

  // Clavus: a fringe of rounded scallops across the blunt rear
  const cl = new THREE.Shape();
  const top = L * 0.34;
  cl.moveTo(0, -top);
  const lobes = 7;
  for (let k = 0; k < lobes; k++) {
    const y0 = -top + (2 * top * k) / lobes;
    const y1 = -top + (2 * top * (k + 1)) / lobes;
    cl.quadraticCurveTo(L * 0.1, (y0 + y1) / 2, 0, y1);
  }
  cl.lineTo(-L * 0.05, top);
  cl.lineTo(-L * 0.05, -top);
  cl.lineTo(0, -top);
  const clavus = verticalFin(cl).translate(0, 0, cut + L * 0.07);
  paint(clavus, () => FIN);
  withFin(clavus, (p) => Math.max(0, (p.z - cut - L * 0.05) / (L * 0.1)) * 0.25);

  // Pectoral: small and rounded, behind the eye, both sides
  const pecs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const s = new THREE.Shape();
    s.absellipse(0, 0, L * 0.05, L * 0.03, 0, Math.PI * 2, false, 0);
    const g = new THREE.ShapeGeometry(s, 10)
      .rotateY(side * (Math.PI / 2 - 0.5))
      .translate(side * L * 0.13, L * 0.02, -L * 0.14);
    paint(g, () => FIN);
    withFin(g, () => 0);
    pecs.push(g);
  }

  // Eye with a pale ring, and the small round mouth
  const bits: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(L * 0.028, 10, 8).translate(side * L * 0.095, L * 0.08, -L * 0.33);
    paint(eye, () => DARK);
    const ring = new THREE.SphereGeometry(L * 0.04, 10, 8).scale(0.5, 1, 1).translate(side * L * 0.085, L * 0.08, -L * 0.33);
    paint(ring, () => PALE);
    bits.push(eye, ring);
  }
  const mouth = new THREE.SphereGeometry(L * 0.03, 10, 8).scale(1, 1, 0.6).translate(0, L * 0.01, -L * 0.495);
  paint(mouth, () => DARK);
  bits.push(mouth);
  for (const b of bits) withFin(b, () => 0);

  const parts = [body, dorsal, anal, clavus, ...pecs, ...bits].map((g) =>
    g.index ? g.toNonIndexed() : g,
  );
  for (const g of parts) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color', 'aFin'].includes(name)) g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export interface MolaUniforms {
  uPhase: { value: number };
  uScull: { value: number };
}

export function molaMaterial(): THREE.MeshStandardMaterial & { userData: { uniforms: MolaUniforms } } {
  const uniforms: MolaUniforms = { uPhase: { value: 0 }, uScull: { value: 1 } };
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  m.userData.uniforms = uniforms;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aFin;\nuniform float uPhase;\nuniform float uScull;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Both fins sweep to the same side together, the tips furthest,
        // a little behind the root so the sweep travels out the fin
        float sweep = sin(uPhase - aFin * 0.9) * uScull;
        transformed.x += sweep * aFin * ${(L * 0.38).toFixed(3)};`,
      );
  };
  m.customProgramCacheKey = () => 'mola';
  return m as THREE.MeshStandardMaterial & { userData: { uniforms: MolaUniforms } };
}
