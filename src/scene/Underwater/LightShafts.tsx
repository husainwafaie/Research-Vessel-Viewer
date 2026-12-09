import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { mulberry32 } from '@lib/random';
import { UNDERWATER_LIGHT_DIRECTION } from '@scene/Environment/sunConfig';

/**
 * LightShafts — crepuscular rays ("god rays") under the surface.
 *
 * Real underwater rays are sunlight focused by surface waves, so they share
 * three properties this field reproduces:
 *   - all parallel, along the sun's REFRACTED direction (Snell's law bends
 *     a 50°-elevation sun to ~29° from vertical) — not individually tilted
 *   - faint, and absorbed exponentially with depth as light travels down
 *   - fading to nothing with distance, like everything else in the fog
 *
 * One InstancedMesh of open cylinders (single draw call), placed once from a
 * seeded PRNG. Additive blending: each ray only adds light, and distance
 * fade multiplies by fog VISIBILITY — blending toward the fog colour, as
 * opaque objects do, would make distant additive rays brighter, not dimmer.
 */

const RAY_COUNT = 40;
const RAY_LENGTH = 70;
const FIELD_RADIUS_MIN = 6;
const FIELD_RADIUS_MAX = 70;
/** Per-unit-depth absorption: brightness × e^(y · k), y ≤ 0. */
const DEPTH_ATTENUATION = 0.045;

const RAY_VERT = /* glsl */ `
  attribute float aIntensity;

  varying float vIntensity;
  varying float vWorldY;
  varying vec3  vNormalW;
  varying vec3  vViewDirW;

  #include <fog_pars_vertex>

  void main() {
    mat4 world = modelMatrix * instanceMatrix;
    vec4 worldPos = world * vec4(position, 1.0);
    vWorldY = worldPos.y;
    // Instances scale x/z equally, so mat3(world) keeps radial normals radial
    vNormalW = normalize(mat3(world) * normal);
    vViewDirW = normalize(cameraPosition - worldPos.xyz);
    vIntensity = aIntensity;

    vec4 mvPosition = viewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;

    #include <fog_vertex>
  }
`;

const RAY_FRAG = /* glsl */ `
  uniform vec3  uColor;
  uniform float uAttenuation;

  varying float vIntensity;
  varying float vWorldY;
  varying vec3  vNormalW;
  varying vec3  vViewDirW;

  #include <fog_pars_fragment>

  void main() {
    // |n·v| approximates the ray's path length through the beam: bright
    // through the middle, zero at the silhouette edge
    float thickness = abs(dot(normalize(vNormalW), normalize(vViewDirW)));

    // Absorbed on the way down; softened where it leaves the surface
    float depthFade = exp(vWorldY * uAttenuation);
    float entryFade = 1.0 - smoothstep(-2.0, 0.0, vWorldY);

    #if defined( USE_FOG ) && defined( FOG_EXP2 )
      float fogVisibility = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogVisibility = 1.0;
    #endif

    float alpha = vIntensity * thickness * depthFade * entryFade * fogVisibility;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

interface RayField {
  matrices: THREE.Matrix4[];
  intensities: Float32Array;
}

/** Deterministic ray layout: surface entry points + per-ray brightness. */
function buildRayField(): RayField {
  const rand = mulberry32(0x6a7e5a1f);
  const dir = UNDERWATER_LIGHT_DIRECTION;
  // Cylinder axis is local Y; point its bottom (−Y) along the light
  const orient = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    dir,
  );

  const matrices: THREE.Matrix4[] = [];
  const intensities = new Float32Array(RAY_COUNT);

  for (let i = 0; i < RAY_COUNT; i++) {
    const angle = rand() * Math.PI * 2;
    const r =
      FIELD_RADIUS_MIN + Math.sqrt(rand()) * (FIELD_RADIUS_MAX - FIELD_RADIUS_MIN);
    const entry = new THREE.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);
    // Centre the cylinder half its length down the light path
    const centre = entry.clone().addScaledVector(dir, RAY_LENGTH / 2);
    const width = 0.5 + rand() * 1.4;

    matrices.push(
      new THREE.Matrix4().compose(centre, orient, new THREE.Vector3(width, 1, width)),
    );
    intensities[i] = 0.05 + rand() * 0.07;
  }

  return { matrices, intensities };
}

const RAY_FIELD = buildRayField();

export function LightShafts() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => {
    // Slight taper: wave-focused beams spread a little with depth
    const geo = new THREE.CylinderGeometry(0.8, 1, RAY_LENGTH, 12, 1, true);
    geo.setAttribute(
      'aIntensity',
      new THREE.InstancedBufferAttribute(RAY_FIELD.intensities, 1),
    );
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RAY_VERT,
        fragmentShader: RAY_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uColor: { value: new THREE.Color('#9fdcff') },
            uAttenuation: { value: DEPTH_ATTENUATION },
          },
        ]),
      }),
    [],
  );

  // R3F only calls InstancedMesh.dispose() on unmount — free the
  // args-passed geometry/material explicitly to avoid a per-dive GPU leak
  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    RAY_FIELD.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
  }, [isUnderwater]); // re-place after each remount (self-gate below)

  if (!isUnderwater) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, RAY_COUNT]}
      // Instances span the whole field — the origin-centred bounding
      // sphere would wrongly cull them
      frustumCulled={false}
    />
  );
}
