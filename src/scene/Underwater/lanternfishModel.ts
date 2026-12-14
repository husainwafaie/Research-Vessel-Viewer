import * as THREE from 'three';
import { createFishGeometry } from './fishGeometry';

/**
 * lanternfishModel — small dark fish with rows of glowing photophores
 * along the belly and one by the eye, for the diel migration.
 *
 * Geometry is the shared open-water fish at unit length, head toward +Z,
 * scaled per instance. Per instance: `aPhase` (tail-beat phase) and
 * `aGlow` (0 … 1: fade times twinkle), so the lights die with the fish as
 * it fades out of view. The photophores are drawn in the fragment shader
 * as emissive dots bright enough to clear the underwater bloom threshold:
 * in the dark of the twilight zone the wave reads first as a rising
 * shimmer of blue sparks, then as fish.
 */

/** Body height relative to length. */
const HEIGHT = 0.26;
const HALF_H = HEIGHT / 2;

const PHOTOPHORE = [0.12, 0.5, 1.0];
const PHOTOPHORE_STRENGTH = 2.6;

export function lanternfishGeometry(count: number): THREE.BufferGeometry {
  const g = createFishGeometry(1, HEIGHT);
  g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  return g;
}

export function lanternfishMaterial(): {
  material: THREE.MeshStandardMaterial;
  uniforms: { uTime: { value: number } };
} {
  const uniforms = { uTime: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({
    color: '#1b232b',
    roughness: 0.45,
    metalness: 0.35,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        attribute float aPhase;
        attribute float aGlow;
        varying vec3 vLocal;
        varying float vGlow;
        varying float vFar;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLocal = position;
        vGlow = aGlow;
        // Quick small tail beats, the wave travelling to the tail
        float tailWeight = 1.0 - smoothstep(-0.5, 0.35, position.z);
        transformed.x += sin(uTime * 11.0 + aPhase + position.z * 5.0) * tailWeight * 0.07;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        // Far off, single photophores are smaller than a pixel and vanish;
        // the whole belly band takes up their light instead
        vFar = smoothstep(5.0, 18.0, -mvPosition.z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLocal;
        varying float vGlow;
        varying float vFar;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float h = vLocal.y / ${HALF_H.toFixed(3)};
          // Two rows of dots down the belly, from behind the head to the tail stem
          float along = step(-0.32, vLocal.z) * step(vLocal.z, 0.3);
          float dots = 1.0 - smoothstep(0.16, 0.3, abs(fract(vLocal.z * 16.0) - 0.5));
          float rows = max(
            1.0 - smoothstep(0.08, 0.16, abs(h + 0.75)),
            (1.0 - smoothstep(0.08, 0.16, abs(h + 0.35))) * 0.8
          );
          // One bright photophore by the eye
          float eye = 1.0 - smoothstep(0.025, 0.04, length(vec2(vLocal.z - 0.36, vLocal.y + 0.01)));
          float band = (1.0 - smoothstep(0.2, 0.5, abs(h + 0.55))) * along;
          float glow = max(mix(dots * rows * along, band, vFar), eye);
          totalEmissiveRadiance += vec3(${PHOTOPHORE.join(', ')}) * ${PHOTOPHORE_STRENGTH.toFixed(2)} * glow * vGlow;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'lanternfish';
  return { material: m, uniforms };
}
