import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ANGLER_LENGTH, LURE } from './anglerfish';

/**
 * anglerModel — the parts of a deep-sea anglerfish, head toward +Z, sized
 * ANGLER_LENGTH. Anglerfish draws them in one group:
 *
 *   head   the globular body with its fins and the rod (illicium) arching
 *          forward over it, and the gaping maw on its front face
 *   jaw    the protruding lower jaw, hinged at the back so it swings down
 *          to gape; its needle teeth go with it
 *   lure   the glowing bulb (esca) on the rod's tip, and its halo
 *
 * The body material is lit by the lure as well as the scene: a little
 * cyan light falling on the head and jaws from the bulb, fading with
 * distance — down here it is the only light the fish ever sees.
 */

const L = ANGLER_LENGTH;
const SKIN = '#5a4a42';
const TOOTH = '#e8ecef';
export const LURE_COLOR = new THREE.Color('#8ff6ff');

/** Where the jaw hinges, in the fish's frame. */
export const JAW_HINGE: [number, number, number] = [0, -0.06 * L, 0.13 * L];

export interface AnglerUniforms {
  uLure: THREE.IUniform<THREE.Vector3>;
  uGlow: THREE.IUniform<number>;
}

export function createAnglerUniforms(): AnglerUniforms {
  return { uLure: { value: new THREE.Vector3() }, uGlow: { value: 1 } };
}

/** Skin that also takes the lure's light. */
export function anglerSkin(
  u: AnglerUniforms,
  color = SKIN,
  roughness = 0.75,
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uLureColor: { value: LURE_COLOR } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vAnglerWorld;\nvarying vec3 vAnglerNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vAnglerWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vAnglerNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLure;
        uniform float uGlow;
        uniform vec3 uLureColor;
        varying vec3 vAnglerWorld;
        varying vec3 vAnglerNormal;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 toLure = uLure - vAnglerWorld;
        float dLure = length(toLure);
        float facing = max(dot(normalize(vAnglerNormal), toLure / max(dLure, 1e-4)), 0.0);
        reflectedLight.directDiffuse += diffuseColor.rgb * uLureColor * uGlow * 6.0 *
          (0.2 + facing) / (1.0 + dLure * dLure * 5.0);`,
      );
  };
  m.customProgramCacheKey = () => `angler-${color}`;
  return m;
}

/** Needle teeth along an arc, pointing `up` (+1) or down (−1). */
function teeth(
  n: number,
  y: number,
  z: number,
  span: number,
  up: number,
  length: number,
) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - 0.5) * span;
    const len = length * (0.6 + 0.4 * Math.cos(a * 1.6)) * (i % 2 ? 0.75 : 1);
    const g = new THREE.ConeGeometry(0.009 * L, len, 5)
      .translate(0, len / 2, 0)
      .rotateX(up > 0 ? 0.25 : Math.PI - 0.25) // splayed a little forward
      .translate(Math.sin(a) * 0.16 * L, y, z - (1 - Math.cos(a)) * 0.12 * L);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export interface AnglerParts {
  body: THREE.BufferGeometry;
  maw: THREE.BufferGeometry;
  upperTeeth: THREE.BufferGeometry;
  jaw: THREE.BufferGeometry;
  lowerTeeth: THREE.BufferGeometry;
  rod: THREE.BufferGeometry;
  bulb: THREE.BufferGeometry;
}

export function anglerGeometry(): AnglerParts {
  // Body: a lumpy globe, a little longer than tall
  const globe = new THREE.SphereGeometry(0.32 * L, 28, 20).scale(0.85, 0.9, 1.15);
  const pos = globe.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const lump = 1 + 0.03 * Math.sin(v.x * 31) * Math.sin(v.y * 27 + v.z * 13);
    pos.setXYZ(i, v.x * lump, v.y * lump, v.z * lump);
  }
  globe.translate(0, 0, 0.05 * L);
  globe.computeVertexNormals();
  // Tail fan and a small dorsal
  const fan = new THREE.Shape();
  fan.moveTo(0, 0);
  fan.lineTo(0.2 * L, 0.12 * L);
  fan.quadraticCurveTo(0.24 * L, 0, 0.2 * L, -0.12 * L);
  fan.lineTo(0, 0);
  const tail = new THREE.ShapeGeometry(fan, 6)
    .rotateY(Math.PI / 2)
    .translate(0, 0, -0.3 * L);
  const dorsal = new THREE.ShapeGeometry(fan, 4)
    .scale(0.45, 0.5, 1)
    .rotateY(Math.PI / 2)
    .rotateX(-0.9)
    .translate(0, 0.2 * L, -0.2 * L);
  const pecs = [-1, 1].map((s) =>
    new THREE.CircleGeometry(0.07 * L, 10)
      .scale(1, 0.7, 1)
      .rotateY(s * 1.2)
      .translate(s * 0.27 * L, -0.08 * L, 0.0),
  );
  const fins = [tail, dorsal, ...pecs];
  for (const f of fins) {
    f.deleteAttribute('uv');
    f.computeVertexNormals();
  }
  globe.deleteAttribute('uv');
  const body = mergeGeometries([globe, ...fins])!;
  [globe, ...fins].forEach((g) => g.dispose());

  // The maw: a dark gullet on the front face, its top edge on the upper
  // lip (y = 0), so scaling it in y opens it downward with the gape
  const maw = new THREE.CircleGeometry(0.17 * L, 24)
    .scale(1, 0.75, 1)
    .translate(0, -0.1275 * L, 0.405 * L);

  // Lower jaw: the bottom of a shell, jutting forward (an underbite)
  const jaw = new THREE.SphereGeometry(
    0.2 * L,
    20,
    10,
    0,
    Math.PI * 2,
    Math.PI / 2,
    Math.PI / 2,
  )
    .scale(1.05, 0.65, 1.15)
    .translate(0, -0.07 * L, 0.27 * L)
    // Built about the hinge, so the group can swing it
    .translate(-JAW_HINGE[0], -JAW_HINGE[1], -JAW_HINGE[2]);
  const upperTeeth = teeth(11, 0, 0.42 * L, 2.2, -1, 0.09 * L);
  const lowerTeeth = teeth(9, -0.08 * L, 0.48 * L, 2.0, 1, 0.12 * L).translate(
    -JAW_HINGE[0],
    -JAW_HINGE[1],
    -JAW_HINGE[2],
  );

  // The rod: up from the brow, arching forward to the lure
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0.24 * L, 0.2 * L),
    new THREE.Vector3(0, 0.66 * L, 0.32 * L),
    new THREE.Vector3(...LURE),
  );
  const rod = new THREE.TubeGeometry(curve, 20, 0.008 * L, 5, false);
  const bulb = new THREE.SphereGeometry(0.035 * L, 12, 10);
  return { body, maw, upperTeeth, jaw, lowerTeeth, rod, bulb };
}

export const TOOTH_COLOR = TOOTH;
