import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { mulberry32 } from '@lib/random';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import { SEAFLOOR_LIGHT_GLSL, seafloorLightUniforms } from './seafloorLight';
import { SONAR_GLSL, sonarUniforms } from './sonarSurvey';

const COUNT = 140;
// Scatter ring around the vessel (world units from origin)
const RADIUS_MIN = 30;
const RADIUS_MAX = 260;

/**
 * SeafloorScatter — instanced rocks and debris on the ocean bottom.
 *
 * One InstancedMesh (single draw call) of low-poly icosahedra, each with a
 * random squash/stretch and rotation so no two silhouettes read alike.
 * Positions are seeded (mulberry32, matching FishSchools) and seated on the
 * displaced terrain via the JS terrainHeight() mirror from seafloorHeight.ts
 * — each rock sits slightly sunk into its dune, never floating.
 *
 * Matrices are written once on mount (useLayoutEffect); there is no
 * per-frame work at all. The material adds the seafloor's refracted
 * sunlight and swell-focused caustics (seafloorLight.ts, updated by
 * Seafloor) on top of the standard lights, so rocks catch the same moving
 * light as the sand around them, and the bathymetry of a sonar survey.
 */

function addSeafloorLight(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms, sonarUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 floorWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          floorWorld = instanceMatrix * floorWorld;
        #endif
        vFloorWorld = (modelMatrix * floorWorld).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vFloorWorld;\n${SEAFLOOR_LIGHT_GLSL}\n${SONAR_GLSL}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // View-space normal back to world (row-vector multiply = transpose)
        vec3 floorNormal = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        // Same albedo × irradiance form as the sand, so both match
        reflectedLight.directDiffuse += diffuseColor.rgb *
          (seafloorSunlight(floorNormal, vFloorWorld) + seafloorLampLight(floorNormal, vFloorWorld));`,
      )
      .replace(
        '#include <fog_fragment>',
        `// Rocks show in the survey's bathymetry like the sand around them
        vec4 swath = sonarSwath(vFloorWorld, floorNormal);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, swath.rgb, swath.a);
        #include <fog_fragment>`,
      );
  };
}

export function SeafloorScatter() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: '#6a6a5c', // weathered grey, darker than the sand around it
      roughness: 0.95,
      metalness: 0.0,
      flatShading: true, // faceted silhouettes read as rock
    });
    addSeafloorLight(m);
    return m;
  }, []);

  // R3F only calls InstancedMesh.dispose() on unmount — free the
  // args-passed geometry/material explicitly to avoid a per-dive GPU leak
  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  // Seat every rock once — deterministic layout, zero per-frame cost
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const rand = mulberry32(0x5ea0f10e);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < COUNT; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = RADIUS_MIN + Math.sqrt(rand()) * (RADIUS_MAX - RADIUS_MIN);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      // Mostly small rubble with the occasional boulder
      const base = rand() < 0.12 ? 2.5 + rand() * 2.5 : 0.6 + rand() * 1.6;
      const sx = base * (0.7 + rand() * 0.6);
      const sy = base * (0.45 + rand() * 0.35); // squashed — settled look
      const sz = base * (0.7 + rand() * 0.6);

      // Seat on the displaced terrain, sunk ~30% of height into the sand
      const y = FLOOR_Y + terrainHeight(x, z) + sy * 0.7;

      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (rand() - 0.5) * 0.4,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.4,
      );
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  }, [isUnderwater]); // re-seat after each remount (self-gate below)

  if (!isUnderwater) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, COUNT]}
      // Instances sit far from the geometry's origin bounding sphere —
      // default frustum culling would wrongly hide them
      frustumCulled={false}
    />
  );
}
