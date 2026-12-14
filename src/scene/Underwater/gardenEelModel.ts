import * as THREE from 'three';
import { litLikeSeafloor, seafloorLightUniforms } from './seafloorLight';

/**
 * gardenEelModel — one InstancedMesh for the whole garden eel colony.
 *
 * Each eel is a thin tube whose centreline is built on the GPU. The
 * geometry is a unit template: position.y is the place along the body
 * (0 at the burrow mouth, 1 at the snout) and position.xz the direction
 * round it. The shader lays that along a curve that rises out of the sand
 * and bends forward into the current at the top, the classic question-
 * mark stance, so one draw call poses every eel.
 *
 * Per instance, `aEel` = (out, height, sway, phase):
 *   out     0 … 1, how far out of the burrow. As it falls the tube gets
 *           shorter, from the burrow up, so the eel slides down into the
 *           sand head last, and straightens as it goes.
 *   height  standing length when fully out, metres.
 *   sway    extra lean with the pulse of the current, radians.
 *   phase   for a small side-to-side wiggle of its own.
 *
 * Skin: pale cream peppered with small dark spots, with a dark eye, lit
 * by the same caustic sunlight as the sand they stand in.
 */

const RINGS = 26;
const SIDES = 7;
/** Body radius, metres (a touch larger than life, like the length). */
export const EEL_RADIUS = 0.028;
/** Forward bend at the top of a fully-out eel, radians. */
const BEND = 1.4;

export function gardenEelGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= RINGS; r++) {
    // Rings packed toward the snout, so the rounded head has a shape
    const s = 1 - Math.pow(1 - r / RINGS, 2.2);
    for (let k = 0; k <= SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      pos.push(Math.cos(a), s, Math.sin(a));
    }
  }
  const row = SIDES + 1;
  for (let r = 0; r < RINGS; r++)
    for (let k = 0; k < SIDES; k++) {
      const a = r * row + k;
      const b = a + row;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Normals are rebuilt in the shader; this just satisfies the material
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.slice(), 3));
  g.setIndex(idx);
  return g;
}

const BODY_GLSL = /* glsl */ `
  attribute vec4 aEel; // out, height, sway, phase
  uniform float uTime;
  varying vec2 vSkin; // along the body (m from the snout), round it
  varying float vHead;
  varying vec3 vFloorWorld;
  vec3 eelPos;
  vec3 eelNormal;

  void poseEel() {
    float s = position.y;
    float H = aEel.y;
    float L = H * aEel.x;            // standing length now
    float u = s * L / H;             // fraction of the full body
    // Upright below, hooking over at the top: theta(u) = k u^3, leaning
    // toward -Z. The series below integrate sin and cos of it up the body.
    float k = (${BEND.toFixed(3)} + aEel.z * 3.0) * aEel.x;
    float th = k * u * u * u;
    float fwd = H * (k * pow(u, 4.0) / 4.0 - k * k * k * pow(u, 10.0) / 60.0);
    float up = H * (u - k * k * pow(u, 7.0) / 14.0);
    // A slow side-to-side weave of its own, strongest at the top
    float side = 0.05 * H * u * u * sin(uTime * 0.7 + aEel.w);
    vec3 c = vec3(side, up, -fwd);
    // Round the body: a rounded snout over the last few centimetres
    float r = ${EEL_RADIUS.toFixed(3)};
    float toHead = (1.0 - s) * L;    // metres from the snout
    r *= sqrt(clamp(toHead / r, 0.0, 1.0) * (2.0 - clamp(toHead / r, 0.0, 1.0)));
    r = max(r, 0.002);
    vec3 X = vec3(1.0, 0.0, 0.0);
    vec3 B = vec3(0.0, sin(th), cos(th)); // perpendicular to the tangent in YZ
    eelNormal = normalize(position.x * X + position.z * B);
    // Close the snout: the normal turns to the tangent at the very tip
    vec3 T = vec3(0.0, cos(th), -sin(th));
    eelNormal = normalize(mix(T, eelNormal, clamp(toHead / r, 0.0, 1.0)));
    eelPos = c + (position.x * X + position.z * B) * r;
    vSkin = vec2(toHead, atan(position.z, position.x));
    vHead = toHead;
  }
`;

const SKIN_GLSL = /* glsl */ `
  varying vec2 vSkin;
  varying float vHead;

  float eelHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  vec3 eelSkin() {
    vec3 col = vec3(0.86, 0.83, 0.72);
    // Small dark spots: one per cell, jittered, not every cell
    vec2 g = vec2(vSkin.x * 48.0, (vSkin.y + 3.14159265) * 1.5915494); // 10 cells round
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = eelHash(cell);
    vec2 o = vec2(eelHash(cell + 7.3), eelHash(cell + 3.1)) - 0.5;
    float d = length(f - o * 0.5);
    col = mix(col, vec3(0.1, 0.09, 0.08), step(0.35, h) * smoothstep(0.26, 0.17, d));
    // Dark eye on each side of the head
    float da = min(abs(vSkin.y), 3.14159265 - abs(vSkin.y)); // from either side
    float eye = smoothstep(0.011, 0.007, length(vec2(vHead - 0.05, da * ${EEL_RADIUS.toFixed(3)})));
    col = mix(col, vec3(0.03), eye);
    return col;
  }
`;

export interface GardenEelUniforms {
  uTime: THREE.IUniform<number>;
}

export function createGardenEelUniforms(): GardenEelUniforms {
  return { uTime: { value: 0 } };
}

export function gardenEelMaterial(
  uniforms: GardenEelUniforms,
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BODY_GLSL}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        poseEel();
        objectNormal = eelNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = eelPos;
        vFloorWorld = (modelMatrix * instanceMatrix * vec4(eelPos, 1.0)).xyz;`,
      );
    shader.fragmentShader = litLikeSeafloor(shader.fragmentShader, SKIN_GLSL).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
        diffuseColor.rgb = eelSkin();`,
    );
  };
  m.customProgramCacheKey = () => 'garden-eel';
  return m;
}
