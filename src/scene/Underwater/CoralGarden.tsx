import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { DERIVED_WAVES, getSeaScales } from '@scene/Environment/oceanWaves';
import { mulberry32 } from '@lib/random';
import { FLOOR_Y } from './seafloorHeight';
import { GARDEN_SWAY_GLSL, layoutGarden, swellReach, type GardenPlant, type GardenSpecies } from './seafloorGarden';
import { litLikeSeafloor, seafloorLightUniforms } from './seafloorLight';

/**
 * CoralGarden — the deep-water soft-coral patches on the dunes: branching
 * sea whips and feather-shaped sea pens, one InstancedMesh (one draw call)
 * per species.
 *
 * Each stalk bends in the vertex shader after its instance transform: the
 * sway (seafloorGarden.ts — bottom current, tide, flutter, the swell's tiny
 * share) is world-space, grows with height squared so bases stay rooted,
 * and dips the tip slightly so a stalk keeps roughly its length. They are
 * lit like the seafloor (sun, caustics, the ROV's lamps), so they catch the
 * same moving light as the sand they grow from.
 *
 * Layout is seeded and seated once; per frame only two uniforms change.
 */

const PALETTES: Record<GardenSpecies, string[]> = {
  // Gorgonians: orange, gold, deep red
  whip: ['#f07a3e', '#e8c45a', '#d24a55'],
  // Sea pens: cream, pale pink, sand
  pen: ['#f4e8d6', '#f2b8ae', '#e6d490'],
};

/** Unit-height stalk (y 0…1) with two side branches. */
function whipGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stalk = new THREE.CylinderGeometry(0.018, 0.05, 1, 5, 8, true).translate(0, 0.5, 0);
  parts.push(stalk);
  for (const [y0, len, tilt, yaw] of [
    [0.32, 0.45, 0.55, 0],
    [0.5, 0.38, -0.5, 2.1],
  ] as const) {
    const branch = new THREE.CylinderGeometry(0.012, 0.028, len, 4, 4, true)
      .translate(0, len / 2, 0)
      .rotateZ(tilt)
      .rotateY(yaw)
      .translate(0, y0, 0);
    parts.push(branch);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Unit-height sea pen: a stalk whose upper part carries paired leaflets
 *  angled upward, shortening toward the tip — the feather. */
function penGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.02, 0.04, 1, 5, 6, true).translate(0, 0.5, 0)];
  const PAIRS = 7;
  for (let i = 0; i < PAIRS; i++) {
    const u = i / (PAIRS - 1);
    const y = 0.38 + u * 0.56;
    const len = 0.24 * (1 - u * 0.65);
    for (const side of [-1, 1]) {
      parts.push(
        new THREE.BoxGeometry(len, 0.035, 0.03)
          .translate((side * len) / 2, 0, 0)
          .rotateZ(side * 0.75)
          .translate(0, y, 0),
      );
    }
  }
  // Boxes and the cylinder carry different attribute sets: drop uvs to merge
  parts.forEach((g) => g.deleteAttribute('uv'));
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

const gardenUniforms = {
  uGardenTime: { value: 0 },
  uSwellAtFloor: { value: 0 },
};

function gardenMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms, gardenUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPhase;
        uniform float uGardenTime;
        varying vec3 vFloorWorld;
        ${GARDEN_SWAY_GLSL}`,
      )
      .replace(
        '#include <project_vertex>',
        `// Bend in world space, after the instance transform: rooted at the
        // base, bending more toward the tip
        mat4 gModel = modelMatrix * instanceMatrix;
        vec4 gWorld = gModel * vec4(transformed, 1.0);
        vec3 gBase = gModel[3].xyz;
        float gHeight = length(gModel[1].xyz);
        float hN = clamp(position.y, 0.0, 1.0);
        vec2 sway = gardenSway(gBase.xz, aPhase, uGardenTime) * gHeight * hN * hN;
        gWorld.xz += sway;
        gWorld.y -= 0.5 * dot(sway, sway) / max(gHeight, 0.1);
        vFloorWorld = gWorld.xyz;
        vec4 mvPosition = viewMatrix * gWorld;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = litLikeSeafloor(shader.fragmentShader);
  };
  return m;
}

function seat(mesh: THREE.InstancedMesh, plants: GardenPlant[], species: GardenSpecies): void {
  const rand = mulberry32(species === 'whip' ? 0x51a1 : 0x9e17);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const phases = new Float32Array(plants.length);
  plants.forEach((p, i) => {
    // Thicker stalks on taller plants; pens a touch wider than tall-ish
    const girth = species === 'whip' ? 1.8 + p.height * 0.35 : 1.2 + p.height * 0.6;
    dummy.position.set(p.x, p.y - 0.1, p.z); // sunk a hair into the sand
    dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
    dummy.scale.set(girth, p.height, girth);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.set(PALETTES[species][p.tint]));
    phases[i] = p.phase;
  });
  mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

export function CoralGarden() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);

  const { whips, pens } = useMemo(() => {
    const all = layoutGarden();
    // Low quality keeps every other plant: same gardens, thinner
    const kept = quality === 'low' ? all.filter((_, i) => i % 2 === 0) : all;
    return {
      whips: kept.filter((p) => p.species === 'whip'),
      pens: kept.filter((p) => p.species === 'pen'),
    };
  }, [quality]);

  const whipGeo = useMemo(() => whipGeometry(), []);
  const penGeo = useMemo(() => penGeometry(), []);
  const material = useMemo(() => gardenMaterial(), []);
  useEffect(
    () => () => {
      whipGeo.dispose();
      penGeo.dispose();
      material.dispose();
    },
    [whipGeo, penGeo, material],
  );

  const whipRef = useRef<THREE.InstancedMesh>(null);
  const penRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (whipRef.current) seat(whipRef.current, whips, 'whip');
    if (penRef.current) seat(penRef.current, pens, 'pen');
  }, [whips, pens, isUnderwater]);

  useFrame(({ clock }) => {
    gardenUniforms.uGardenTime.value = clock.getElapsedTime();
    // The swell's true share at the garden's depth, at the live sea state
    gardenUniforms.uSwellAtFloor.value =
      swellReach(-FLOOR_Y - 4) * DERIVED_WAVES[0].a * getSeaScales().amplitude;
  });

  if (!isUnderwater) return null;

  return (
    <>
      <instancedMesh
        key={`whip-${whips.length}`}
        ref={whipRef}
        args={[whipGeo, material, whips.length]}
        frustumCulled={false}
      />
      <instancedMesh
        key={`pen-${pens.length}`}
        ref={penRef}
        args={[penGeo, material, pens.length]}
        frustumCulled={false}
      />
    </>
  );
}
