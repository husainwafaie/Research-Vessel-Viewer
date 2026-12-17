import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MANTLE_LENGTH as L } from './cuttleDisplay';
import { litLikeSeafloor, seafloorLightUniforms } from './seafloorLight';

/**
 * cuttlefishModel — a cuttlefish, procedural, head and arms toward −Z.
 *
 * A broad, flattened oval mantle edged all round by a thin fin skirt; a
 * blunt head with two raised eyes; eight short arms gathered into a point.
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

/** Mantle half-width at z (from −0.2L at the head end to +0.3L behind). */
function mantleHalfWidth(z: number): number {
  const u = (z + 0.2 * L) / (0.5 * L); // 0…1 along the mantle
  return 0.24 * L * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, u)))));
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

  // Mantle: flattened, a little domed on top
  const mantle = new THREE.SphereGeometry(1, 24, 14);
  const mp = mantle.getAttribute('position');
  for (let i = 0; i < mp.count; i++) {
    const z = 0.05 * L + mp.getZ(i) * 0.25 * L;
    const w = mantleHalfWidth(z) / (0.24 * L);
    const y = mp.getY(i);
    mp.setXYZ(i, mp.getX(i) * 0.22 * L * Math.max(w, 0.05), y * (y > 0 ? 0.13 : 0.09) * L, z);
  }
  mantle.computeVertexNormals();
  parts.push(tag(mantle, 0));

  // Fin skirt: a thin strip all round the mantle's edge, each side
  const N = 40;
  for (const s of [-1, 1]) {
    const pos: number[] = [];
    const fin: number[] = [];
    const point = (k: number, out: number): [number, number, number] => {
      const z = -0.17 * L + (k / N) * 0.45 * L;
      const w = mantleHalfWidth(z) * 0.92;
      const width = 0.05 * L * Math.sin(Math.PI * (k / N)) ** 0.5;
      return [s * (w + out * width), -0.005 * L, z];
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

  // Head
  const head = new THREE.SphereGeometry(1, 16, 10).scale(0.15 * L, 0.11 * L, 0.13 * L).translate(0, 0.01 * L, -0.25 * L);
  parts.push(tag(head, 0));

  // Eyes, raised on the sides of the head
  for (const s of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.045 * L, 10, 8).translate(s * 0.13 * L, 0.05 * L, -0.25 * L);
    parts.push(tag(eye, 3));
  }

  // Arms: eight short tapering cones gathered to a point ahead of the head
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const len = 0.22 * L;
    const g = new THREE.ConeGeometry(0.03 * L, len, 5, 4, true)
      .rotateX(-Math.PI / 2)
      .translate(Math.cos(a) * 0.045 * L, Math.sin(a) * 0.03 * L - 0.01 * L, -0.36 * L - len / 2 + 0.03 * L);
    // Lean the tips together
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const u = (-0.36 * L + 0.03 * L - p.getZ(i)) / len;
      p.setX(i, p.getX(i) * (1 - 0.6 * u));
      p.setY(i, p.getY(i) * (1 - 0.6 * u));
    }
    g.computeVertexNormals();
    const n = g.toNonIndexed();
    const pz = n.getAttribute('position');
    const along = new Float32Array(pz.count);
    for (let i = 0; i < pz.count; i++) along[i] = Math.max(0, (-0.33 * L - pz.getZ(i)) / len);
    parts.push(tag(n, 2, (i) => [along[i], 0]));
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
          transformed.y += sin(aFin.x * 18.0 - uFinRate) * aFin.y * ${(0.035 * L).toFixed(4)} * (1.0 + uAlarm);
        }
        if (aPart > 1.5 && aPart < 2.5) {
          // Arms: raised and parted in alarm
          transformed.y += aFin.x * aFin.x * uAlarm * ${(0.12 * L).toFixed(4)};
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
          float band = smoothstep(0.35, 0.85, sin(q.y * 26.0 + uTime * 7.0));
          col = mix(col, vec3(0.1, 0.07, 0.05), band * uClouds * top * 0.85 * (1.0 - uAlarm));
          // Alarm: blanched, a pair of dark eye-spots on the mantle,
          // dark fin edges
          vec3 pale = vec3(0.9, 0.88, 0.82);
          col = mix(col, pale, uAlarm * 0.85);
          vec2 spot = vec2(abs(q.x) - 0.11, q.y - 0.07);
          float eye = 1.0 - smoothstep(0.035, 0.05, length(spot * vec2(1.0, 0.8)));
          float ring = smoothstep(0.03, 0.045, length(spot)) * (1.0 - smoothstep(0.06, 0.075, length(spot)));
          if (vPart < 0.5) {
            col = mix(col, vec3(0.04, 0.03, 0.03), eye * top * uAlarm);
            col = mix(col, vec3(0.95, 0.9, 0.7), ring * top * uAlarm * 0.6);
          }
          if (vPart > 0.5 && vPart < 1.5) col = mix(col, vec3(0.08, 0.06, 0.05), smoothstep(0.6, 0.9, vFin.y) * uAlarm);
          // Eyes: golden below, the dark W of the pupil across the top
          if (vPart > 2.5) col = mix(vec3(0.55, 0.45, 0.2), vec3(0.04, 0.035, 0.03), smoothstep(0.035, 0.06, vLocal.y / ${L.toFixed(3)}));
          diffuseColor.rgb = col;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'cuttlefish';
  return m;
}
