import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MANTLE } from './squidEncounter';

/**
 * giantSquidModel — a giant squid, procedural. Head at the origin, mantle
 * toward −Z, arms toward +Z.
 *
 * A long tapering mantle with two small rounded fins at its tip; the head
 * with the largest eyes in the animal kingdom; eight thick arms tapering
 * to points and two long feeding tentacles ending in broadened clubs.
 * Pinkish red, paler beneath.
 *
 * Every arm and tentacle vertex carries `aArm` = (angle round the head,
 * distance along it, tentacle?), and the vertex shader poses them from
 * three uniforms: uWrap curls the arms over and back as if gripping,
 * uFlail sets them writhing, uBundle draws them together into a trailing
 * bundle for jetting.
 */

export const ARM_LENGTH = 2.6;
export const TENTACLE_LENGTH = 6.5;
/** Arms leave the head on a ring this far out, at this z. */
const ARM_RING = 0.15;
const ARM_BASE = 0.35;

// Pinkish, silvery red: a deep brick red would reflect almost none of the
// blue light down here and read black
const RED = new THREE.Color('#cf8f84');
const PALE = new THREE.Color('#f0d8cd');
const EYE = new THREE.Color('#121316');
const c = new THREE.Color();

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

function armData(g: THREE.BufferGeometry, angle: number, tentacle: boolean): void {
  const pos = g.getAttribute('position');
  const data = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    data.set([angle, Math.max(0, pos.getZ(i) - ARM_BASE), tentacle ? 1 : 0], i * 3);
  }
  g.setAttribute('aArm', new THREE.BufferAttribute(data, 3));
}

function noArm(g: THREE.BufferGeometry): void {
  const n = g.getAttribute('position').count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data[i * 3 + 1] = -1;
  g.setAttribute('aArm', new THREE.BufferAttribute(data, 3));
}

/** Belly paler than back. */
const shade = (p: THREE.Vector3) => c.copy(RED).lerp(PALE, THREE.MathUtils.smoothstep(-p.y, -0.05, 0.25) * 0.7);

export function giantSquidGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Mantle: lathed along +Y, then turned to run back along −Z
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const r = 0.3 * Math.sin(Math.PI * Math.min(1, 0.35 + u * 0.75)) * (1 - u * 0.85) + 0.02;
    prof.push(new THREE.Vector2(r, u * MANTLE));
  }
  const mantle = new THREE.LatheGeometry(prof, 18).rotateX(-Math.PI / 2);
  paint(mantle, shade);
  noArm(mantle);
  parts.push(mantle);

  // Fins at the tip, flat, rounded
  for (const side of [-1, 1]) {
    const fin = new THREE.CircleGeometry(0.32, 14)
      .scale(1, 1.4, 1)
      .rotateX(-Math.PI / 2)
      .translate(side * 0.2, 0, -MANTLE + 0.42);
    paint(fin, () => RED);
    noArm(fin);
    parts.push(fin);
  }

  // Head, and the huge eyes
  const head = new THREE.SphereGeometry(0.26, 16, 12).scale(1, 0.9, 1.2).translate(0, 0, 0.12);
  paint(head, shade);
  noArm(head);
  parts.push(head);
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.11, 12, 10).translate(side * 0.23, 0.02, 0.1);
    paint(eye, () => EYE);
    noArm(eye);
    parts.push(eye);
  }

  // Eight arms round the mouth, and two long tentacles with clubs
  const limb = (angle: number, length: number, root: number, tip: number, tentacle: boolean) => {
    const g = new THREE.CylinderGeometry(1, 1, length, 7, tentacle ? 40 : 18, true)
      .translate(0, length / 2, 0)
      .rotateX(Math.PI / 2);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getZ(i) / length;
      let r = root + (tip - root) * u;
      // The tentacle's club: broadened toward the end
      if (tentacle) r = Math.max(r, 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.82) / 0.18))));
      pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) * r, pos.getZ(i));
    }
    g.translate(Math.cos(angle) * ARM_RING, Math.sin(angle) * ARM_RING, ARM_BASE);
    g.computeVertexNormals();
    paint(g, (p) => c.copy(RED).lerp(PALE, THREE.MathUtils.smoothstep(p.z, ARM_BASE + length * 0.6, ARM_BASE + length) * 0.5));
    armData(g, angle, tentacle);
    return g;
  };
  for (let k = 0; k < 8; k++) parts.push(limb(((k + 0.5) / 8) * Math.PI * 2, ARM_LENGTH, 0.075, 0.008, false));
  for (const a of [0.1, Math.PI - 0.1]) parts.push(limb(a, TENTACLE_LENGTH, 0.035, 0.012, true));

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color', 'aArm'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
  }
  const merged = mergeGeometries(flat)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export interface SquidUniforms {
  uTime: THREE.IUniform<number>;
  uWrap: THREE.IUniform<number>;
  uFlail: THREE.IUniform<number>;
  uBundle: THREE.IUniform<number>;
}

export function createSquidUniforms(): SquidUniforms {
  return { uTime: { value: 0 }, uWrap: { value: 1 }, uFlail: { value: 0.5 }, uBundle: { value: 0 } };
}

export function giantSquidMaterial(u: SquidUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aArm;
        uniform float uTime;
        uniform float uWrap;
        uniform float uFlail;
        uniform float uBundle;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aArm.y >= 0.0) {
          float s = aArm.y;              // distance out along the limb
          float tent = aArm.z;
          vec2 dir = vec2(cos(aArm.x), sin(aArm.x));
          vec2 side = vec2(-dir.y, dir.x);
          vec2 base = dir * ${ARM_RING.toFixed(3)};
          vec2 local = transformed.xy - base; // the limb's own cross-section
          // Fanned out, gripping (curled in and back), writhing, bundled
          float spread = mix(mix(0.45, 0.55, tent), 0.03, uBundle);
          float curl = uWrap * mix(0.2, 0.03, tent);
          float radial = s * spread - s * s * curl;
          float back = uWrap * s * s * mix(0.07, 0.01, tent);
          float w1 = sin(uTime * 2.3 + aArm.x * 3.0 + s * mix(2.2, 0.9, tent));
          float w2 = cos(uTime * 1.7 + aArm.x * 2.0 - s * mix(1.6, 0.7, tent));
          float amp = uFlail * mix(0.18, 0.3, tent) + 0.03;
          radial += w1 * s * amp;
          float across = w2 * s * amp;
          transformed.xy = base + dir * radial + side * across + local * (1.0 - 0.3 * uBundle);
          transformed.z -= back;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'giant-squid';
  return m;
}
