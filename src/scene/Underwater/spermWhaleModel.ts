import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPERM_WHALE_LENGTH } from './spermWhaleDive';
import { paint } from './sharkModel';

/**
 * spermWhaleModel — a procedural sperm whale, head toward −Z.
 *
 * Lofted from cross-sections along the body, each a superellipse with its
 * own width, top and bottom heights and squareness: the front third is
 * the huge, blunt, box-like head, the body behind rounds and tapers to a
 * tall, narrow tail stock, a low hump two-thirds back with a row of
 * knuckles behind it. A narrow underslung lower jaw with pale lips, small
 * paddle flippers, broad triangular flukes. Dark brown-grey, the head
 * scarred pale by squid; the skin behind the head wrinkled (shader).
 *
 * The vertex shader fluke-strokes it with a vertical travelling wave,
 * growing toward the tail (uSwim phase, uStroke strength).
 */

const L = SPERM_WHALE_LENGTH;

const SKIN = new THREE.Color('#57534d');
const BELLY = new THREE.Color('#6d6962');
const SCAR = new THREE.Color('#9c9a94');
const LIP = new THREE.Color('#d9d7d1');
const EYE = new THREE.Color('#0d0d0c');

const shade = new THREE.Color();

const gauss = (x: number, m: number, w: number) => Math.exp(-(((x - m) / w) ** 2));

/** Interpolate a profile [s, value][] at s. */
function profile(table: [number, number][], s: number): number {
  for (let i = 1; i < table.length; i++) {
    if (s <= table[i][0]) {
      const [s0, v0] = table[i - 1];
      const [s1, v1] = table[i];
      const u = (s - s0) / (s1 - s0);
      const k = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * k;
    }
  }
  return table[table.length - 1][1];
}

// Profiles, snout (0) to tail (1), as fractions of L
const HALF_WIDTH: [number, number][] = [
  [0, 0.05], [0.03, 0.068], [0.25, 0.074], [0.4, 0.077], [0.58, 0.066],
  [0.75, 0.04], [0.88, 0.018], [1, 0.01],
];
const TOP: [number, number][] = [
  [0, 0.08], [0.03, 0.097], [0.3, 0.1], [0.38, 0.088], [0.52, 0.084],
  [0.7, 0.065], [0.85, 0.038], [1, 0.015],
];
const BOTTOM: [number, number][] = [
  [0, 0.06], [0.04, 0.08], [0.3, 0.095], [0.45, 0.09], [0.6, 0.075],
  [0.75, 0.05], [0.88, 0.03], [1, 0.012],
];
/** Squareness: boxy head, round body. */
const POWER: [number, number][] = [[0, 4], [0.28, 3.4], [0.42, 2.2], [1, 2]];

function hump(s: number): number {
  // The low dorsal hump and the knuckles behind it, on the back only
  let h = gauss(s, 0.64, 0.035) * 0.018;
  for (const k of [0.71, 0.75, 0.79, 0.83]) h += gauss(s, k, 0.01) * 0.006;
  return h;
}

function bodyGeometry(): THREE.BufferGeometry {
  const RINGS = 90;
  const SEGS = 28;
  const positions: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= RINGS; r++) {
    const s = r / RINGS;
    const w = profile(HALF_WIDTH, s) * L;
    const top = (profile(TOP, s) + hump(s)) * L;
    const bot = profile(BOTTOM, s) * L;
    const p = profile(POWER, s);
    const z = -L / 2 + s * L;
    for (let k = 0; k < SEGS; k++) {
      const a = (k / SEGS) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = w * Math.sign(c) * Math.pow(Math.abs(c), 2 / p);
      const y = (sn >= 0 ? top : bot) * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / p);
      positions.push(x, y, z);
      // Belly a shade lighter; squid scars across the head
      shade.copy(BELLY).lerp(SKIN, THREE.MathUtils.smoothstep(sn, -0.5, 0.1));
      if (s < 0.33) {
        const scar = Math.sin(x * 9.1 + y * 3.3 + z * 2.1) * Math.sin(x * 2.7 - z * 7.9 + y * 5.3);
        shade.lerp(SCAR, THREE.MathUtils.smoothstep(scar, 0.72, 0.9) * 0.6);
      }
      colors.push(shade.r, shade.g, shade.b);
    }
  }
  for (let r = 0; r < RINGS; r++) {
    for (let k = 0; k < SEGS; k++) {
      const a = r * SEGS + k;
      const b = r * SEGS + ((k + 1) % SEGS);
      const c = a + SEGS;
      const d = b + SEGS;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Close the blunt face and the tail end with fans
  const front = positions.length / 3;
  positions.push(0, 0.01 * L, -L / 2 - 0.005 * L);
  colors.push(SKIN.r, SKIN.g, SKIN.b);
  const back = front + 1;
  positions.push(0, 0, L / 2);
  colors.push(SKIN.r, SKIN.g, SKIN.b);
  for (let k = 0; k < SEGS; k++) {
    const k1 = (k + 1) % SEGS;
    idx.push(front, k, k1);
    idx.push(back, RINGS * SEGS + k1, RINGS * SEGS + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function spermWhaleGeometry(): THREE.BufferGeometry {
  const body = bodyGeometry();

  // Lower jaw: a long narrow rod under the head, lips pale
  const jaw = new THREE.CapsuleGeometry(L * 0.016, L * 0.24, 4, 10)
    .rotateX(Math.PI / 2)
    .scale(1, 0.7, 1)
    .translate(0, -L * 0.088, -L * 0.33);
  paint(jaw, (_, ny) => shade.copy(LIP).lerp(SKIN, THREE.MathUtils.smoothstep(ny, -0.2, 0.6) * 0.4));

  // Flippers: small paddles low on the sides behind the head
  const flippers: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const f = new THREE.SphereGeometry(1, 10, 6)
      .scale(L * 0.05, L * 0.008, L * 0.025)
      .rotateY(side * 0.5)
      .rotateZ(side * -0.5)
      .translate(side * L * 0.085, -L * 0.06, -L * 0.13);
    paint(f, () => SKIN);
    flippers.push(f);
  }

  // Eyes, small, low and far back on the head
  const eyes: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const e = new THREE.SphereGeometry(L * 0.007, 8, 6).translate(side * L * 0.072, -L * 0.045, -L * 0.18);
    paint(e, () => EYE);
    eyes.push(e);
  }

  // Flukes: broad triangles with a notch, horizontal
  const fl = new THREE.Shape();
  fl.moveTo(0, 0);
  fl.quadraticCurveTo(L * 0.08, L * 0.02, L * 0.16, L * 0.06);
  fl.quadraticCurveTo(L * 0.12, L * 0.08, L * 0.02, L * 0.09);
  fl.lineTo(0, L * 0.075);
  fl.lineTo(0, 0);
  const flukes: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.ShapeGeometry(fl, 6)
      .rotateX(Math.PI / 2)
      .scale(side, 1, 1)
      .translate(0, 0, L / 2 - L * 0.05);
    paint(g, () => SKIN);
    flukes.push(g);
  }

  const parts = [body, jaw, ...flippers, ...eyes, ...flukes].map((g) =>
    g.index ? g.toNonIndexed() : g,
  );
  for (const g of parts) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export const spermWhaleUniforms = {
  uSwim: { value: 0 },
  uStroke: { value: 1 },
};

export function spermWhaleMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, spermWhaleUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSwim;\nuniform float uStroke;\nvarying vec3 vObj;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = position;
        // Fluke stroke: a vertical wave down the back half, widest at the
        // flukes; the head holds steady
        float along = clamp((position.z + ${(L * 0.05).toFixed(3)}) / ${(L * 0.55).toFixed(3)}, 0.0, 1.0);
        transformed.y += sin(uSwim - position.z * 0.35) * along * along * uStroke * ${(L * 0.045).toFixed(3)};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Wrinkled skin behind the head: fine ridges running round the
        // body, broken up so they don't read as stripes
        float s = (vObj.z + ${(L / 2).toFixed(3)}) / ${L.toFixed(3)};
        float zone = smoothstep(0.34, 0.42, s) * (1.0 - smoothstep(0.8, 0.9, s));
        float ridge = sin(vObj.z * 7.0 + sin(vObj.x * 3.0 + vObj.y * 2.0) * 2.0);
        diffuseColor.rgb *= 1.0 - zone * 0.16 * smoothstep(0.3, 1.0, ridge);`,
      );
  };
  m.customProgramCacheKey = () => 'sperm-whale';
  return m;
}
