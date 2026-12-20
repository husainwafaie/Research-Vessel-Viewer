import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MANTLE_LENGTH as L } from './cuttleDisplay';
import { litLikeSeafloor, seafloorLightUniforms } from './seafloorLight';

/**
 * cuttlefishModel — a cuttlefish, procedural, head and arms toward −Z.
 *
 * A long, flattened oval mantle edged all along by a thin fin skirt, one
 * smooth loft with the slightly narrower head; two bulging eyes; eight
 * tapering arms gathered into a loose, drooping point.
 * The skin is all shader: every vertex carries `aPart` (0 body, 1 fin,
 * 2 arms, 3 eyes) and `aFin` (place along the skirt, 0 at its root → 1 at
 * its edge), and three uniforms drive it:
 *
 *   uTime    the fin skirt's ripple, and the bands' travel
 *   uClouds  "passing clouds": dark bands rolling forward over the back
 *   uAlarm   blanched pale, a pair of dark eye-spots on the mantle,
 *            dark-edged fins, arms raised, fins rippling hard
 *
 * Underneath that, a sand-coloured mottle with a pale fin line, so at rest
 * it sits camouflaged over the sand, lit by the same caustic sunlight.
 */

/**
 * The body's outline, rear tip to the front of the head (units of L, z
 * toward the tail): half-width, and height above and below the midline.
 * The mantle is a long flattened oval about 2.3 times as long as wide,
 * the head a little narrower, a slight waist between.
 */
const BODY: [z: number, w: number, top: number, bot: number][] = [
  [0.49, 0.0, 0.0, 0.0],
  [0.455, 0.075, 0.04, 0.032],
  [0.37, 0.15, 0.085, 0.06],
  [0.19, 0.2, 0.12, 0.078],
  [0.0, 0.215, 0.13, 0.082],
  [-0.19, 0.205, 0.125, 0.08],
  [-0.33, 0.17, 0.105, 0.074],
  [-0.39, 0.142, 0.09, 0.07],
  [-0.44, 0.137, 0.096, 0.073],
  [-0.5, 0.13, 0.092, 0.07],
  [-0.55, 0.1, 0.07, 0.055],
  [-0.58, 0.0, 0.0, 0.0],
];
/** The mantle (and the fin along it) ends here; the head is in front. */
const MANTLE_FRONT = -0.39;

/** Catmull-Rom through BODY by key index (u = 0 … BODY.length − 1). */
function bodyAt(u: number): { z: number; w: number; top: number; bot: number } {
  const n = BODY.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(u)));
  const f = Math.min(1, Math.max(0, u - i));
  const key = (k: number) => BODY[Math.min(n, Math.max(0, k))];
  const cr = (c: number) => {
    const p0 = key(i - 1)[c];
    const p1 = key(i)[c];
    const p2 = key(i + 1)[c];
    const p3 = key(i + 2)[c];
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  };
  return { z: cr(0), w: Math.max(0, cr(1)), top: Math.max(0, cr(2)), bot: Math.max(0, cr(3)) };
}

/** Half-width of the body at z (units of L), by search along the keys. */
function halfWidthAt(z: number): number {
  let lo = 0;
  let hi = BODY.length - 1;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (bodyAt(mid).z > z) lo = mid;
    else hi = mid;
  }
  return bodyAt((lo + hi) / 2).w;
}

function tag(g: THREE.BufferGeometry, part: number, fin?: (i: number) => [number, number]): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(flat.attributes)) {
    if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
  }
  const n = flat.getAttribute('position').count;
  flat.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  const f = new Float32Array(n * 2);
  if (fin) for (let i = 0; i < n; i++) f.set(fin(i), i * 2);
  flat.setAttribute('aFin', new THREE.BufferAttribute(f, 2));
  return flat;
}

export function cuttlefishGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Body: mantle and head in one loft, a flattened, slightly boxy
  // section (a superellipse), domed more above than below
  const RINGS = 56;
  const SEG = 28;
  const body: number[] = [];
  const ring = (r: number) => {
    const b = bodyAt((r / RINGS) * (BODY.length - 1));
    const pts: [number, number, number][] = [];
    for (let k = 0; k < SEG; k++) {
      const th = (k / SEG) * Math.PI * 2;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      const sx = Math.sign(c) * Math.abs(c) ** 0.8;
      const sy = Math.sign(sn) * Math.abs(sn) ** 0.8;
      pts.push([sx * b.w * L, sy * (sn > 0 ? b.top : b.bot) * L, b.z * L]);
    }
    return pts;
  };
  let prev = ring(0);
  for (let r = 1; r <= RINGS; r++) {
    const cur = ring(r);
    for (let k = 0; k < SEG; k++) {
      const k1 = (k + 1) % SEG;
      body.push(...prev[k], ...prev[k1], ...cur[k1], ...prev[k], ...cur[k1], ...cur[k]);
    }
    prev = cur;
  }
  const bodyGeom = new THREE.BufferGeometry();
  bodyGeom.setAttribute('position', new THREE.Float32BufferAttribute(body, 3));
  bodyGeom.computeVertexNormals();
  parts.push(tag(bodyGeom, 0));

  // Fin skirt: a thin strip all along each side of the mantle, set out
  // square to the outline, widest along the middle, the two meeting
  // behind the rear tip
  const N = 48;
  for (const s of [-1, 1]) {
    const pos: number[] = [];
    const fin: number[] = [];
    const point = (k: number, out: number): [number, number, number] => {
      const u = k / N; // 0 at the front of the mantle, 1 at the rear
      const z = MANTLE_FRONT + u * (0.485 - MANTLE_FRONT);
      const w = halfWidthAt(z) * 0.97;
      const dz = 0.004;
      const slope = (halfWidthAt(z + dz) - halfWidthAt(z - dz)) / (2 * dz);
      // Outward, square to the outline in plan
      const nx = 1 / Math.hypot(1, slope);
      const nz = -slope / Math.hypot(1, slope);
      const width = 0.085 * Math.min(1, (u / 0.12) ** 0.7) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 1.05)));
      return [s * (w + out * width * nx) * L, -0.004 * L, (z + out * width * nz) * L];
    };
    for (let k = 0; k < N; k++) {
      const a = point(k, 0);
      const b = point(k + 1, 0);
      const c = point(k + 1, 1);
      const d = point(k, 1);
      for (const [p, along, out] of [
        [a, k, 0], [b, k + 1, 0], [c, k + 1, 1],
        [a, k, 0], [c, k + 1, 1], [d, k, 1],
      ] as const) {
        pos.push(...p);
        fin.push(along / N, out);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    parts.push(tag(g, 1, (i) => [fin[i * 2], fin[i * 2 + 1]]));
  }

  // Eyes, bulging from the upper sides of the head
  for (const s of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.05 * L, 12, 9).scale(0.8, 1, 1.1).translate(s * 0.118 * L, 0.058 * L, -0.465 * L);
    parts.push(tag(eye, 3));
  }

  // Arms: eight tapering arms out of the front of the head, gathered into
  // a loose drooping point, the outer pair longest
  const ARM = 0.27;
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const len = ARM * (0.8 + 0.2 * Math.abs(Math.cos(a)));
    const baseX = Math.cos(a) * 0.075;
    const baseY = Math.sin(a) * 0.045 - 0.005;
    const tip: [number, number, number] = [Math.cos(a) * 0.035, -0.055 + Math.sin(a) * 0.02, -0.53 - len];
    const SEGS = 8;
    const SIDES = 6;
    const pos: number[] = [];
    const along: number[] = [];
    const centre = (u: number): THREE.Vector3 =>
      new THREE.Vector3(
        baseX + (tip[0] - baseX) * u,
        baseY + (tip[1] - baseY) * u * u,
        -0.52 + (tip[2] + 0.52) * u,
      ).multiplyScalar(L);
    const radius = (u: number) => 0.036 * L * (1 - 0.88 * u ** 0.8);
    const at = (u: number, j: number) => {
      const th = (j / SIDES) * Math.PI * 2;
      return centre(u).add(new THREE.Vector3(Math.cos(th) * radius(u), Math.sin(th) * radius(u) * 0.8, 0));
    };
    for (let i = 0; i < SEGS; i++) {
      for (let j = 0; j < SIDES; j++) {
        const u0 = i / SEGS;
        const u1 = (i + 1) / SEGS;
        const quad = [at(u0, j), at(u0, j + 1), at(u1, j + 1), at(u0, j), at(u1, j + 1), at(u1, j)];
        const us = [u0, u0, u1, u0, u1, u1];
        quad.forEach((v, q) => {
          pos.push(v.x, v.y, v.z);
          along.push(us[q]);
        });
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    parts.push(tag(g, 2, (i) => [along[i], 0]));
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  // Zero-area triangles (the skirt's pointed ends, the mantle's pinched
  // poles) get NaN normals, and one NaN pixel blacks out the frame through
  // bloom: give them a plain up normal
  const nrm = merged.getAttribute('normal');
  for (let i = 0; i < nrm.count; i++) {
    const x = nrm.getX(i);
    const y = nrm.getY(i);
    const z = nrm.getZ(i);
    if (!Number.isFinite(x + y + z) || x * x + y * y + z * z < 1e-8) nrm.setXYZ(i, 0, 1, 0);
  }
  return merged;
}

export interface CuttleUniforms {
  uTime: THREE.IUniform<number>;
  uClouds: THREE.IUniform<number>;
  uAlarm: THREE.IUniform<number>;
  uFinRate: THREE.IUniform<number>;
}

export function createCuttleUniforms(): CuttleUniforms {
  return { uTime: { value: 0 }, uClouds: { value: 0 }, uAlarm: { value: 0 }, uFinRate: { value: 0 } };
}

export function cuttlefishMaterial(u: CuttleUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPart;
        attribute vec2 aFin;
        uniform float uTime;
        uniform float uAlarm;
        uniform float uFinRate;
        varying vec3 vLocal;
        varying float vPart;
        varying vec2 vFin;
        varying vec3 vFloorWorld;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLocal = position;
        vPart = aPart;
        vFin = aFin;
        if (aPart > 0.5 && aPart < 1.5) {
          // Fin skirt: waves running back along it, bigger at its edge
          transformed.y += sin(aFin.x * 26.0 - uFinRate) * aFin.y * ${(0.03 * L).toFixed(4)} * (1.0 + uAlarm);
        }
        if (aPart > 1.5 && aPart < 2.5) {
          // Arms: raised and parted in alarm
          transformed.y += aFin.x * aFin.x * uAlarm * ${(0.16 * L).toFixed(4)};
          transformed.x *= 1.0 + aFin.x * uAlarm * 0.9;
        }
        vFloorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = litLikeSeafloor(shader.fragmentShader)
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uClouds;
        uniform float uAlarm;
        varying vec3 vLocal;
        varying float vPart;
        varying vec2 vFin;
        float cuttleHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float cuttleNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(cuttleHash(i), cuttleHash(i + vec2(1, 0)), f.x),
                     mix(cuttleHash(i + vec2(0, 1)), cuttleHash(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 q = vLocal.xz / ${L.toFixed(3)};
          float top = smoothstep(-0.02, 0.04, vLocal.y / ${L.toFixed(3)});
          // Sandy mottle, darker blotches and pale flecks
          float n = cuttleNoise(q * 14.0) * 0.6 + cuttleNoise(q * 34.0) * 0.4;
          vec3 sand = mix(vec3(0.42, 0.34, 0.24), vec3(0.72, 0.64, 0.5), n);
          vec3 col = mix(vec3(0.82, 0.78, 0.7), sand, top);
          // Pale line along the fin's root, as on real cuttlefish
          if (vPart > 0.5 && vPart < 1.5) col = mix(vec3(0.88, 0.85, 0.75), col * 0.8, smoothstep(0.1, 0.35, vFin.y));
          // Passing clouds: dark bands rolling forward (−z) over the back
          float band = smoothstep(0.35, 0.85, sin(q.y * 22.0 + uTime * 7.0)) * step(${MANTLE_FRONT.toFixed(2)}, q.y);
          col = mix(col, vec3(0.1, 0.07, 0.05), band * uClouds * top * 0.85 * (1.0 - uAlarm));
          // Alarm: blanched, a pair of dark eye-spots on the mantle,
          // dark fin edges
          vec3 pale = vec3(0.9, 0.88, 0.82);
          col = mix(col, pale, uAlarm * 0.85);
          vec2 spot = vec2(abs(q.x) - 0.1, q.y + 0.02);
          float eye = 1.0 - smoothstep(0.035, 0.05, length(spot * vec2(1.0, 0.8)));
          float ring = smoothstep(0.03, 0.045, length(spot)) * (1.0 - smoothstep(0.06, 0.075, length(spot)));
          if (vPart < 0.5) {
            col = mix(col, vec3(0.04, 0.03, 0.03), eye * top * uAlarm);
            col = mix(col, vec3(0.95, 0.9, 0.7), ring * top * uAlarm * 0.6);
          }
          if (vPart > 0.5 && vPart < 1.5) col = mix(col, vec3(0.08, 0.06, 0.05), smoothstep(0.6, 0.9, vFin.y) * uAlarm);
          // Eyes: golden below, the dark W of the pupil across the top
          if (vPart > 2.5) col = mix(vec3(0.55, 0.45, 0.2), vec3(0.04, 0.035, 0.03), smoothstep(0.06, 0.085, vLocal.y / ${L.toFixed(3)}));
          diffuseColor.rgb = col;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'cuttlefish';
  return m;
}
