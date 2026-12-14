import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { floorProximity } from './seafloorHeight';
import {
  CURRENT_HEADING,
  layoutColony,
  stepEel,
  swayAt,
  type EelState,
} from './eelColony';
import {
  createGardenEelUniforms,
  gardenEelGeometry,
  gardenEelMaterial,
} from './gardenEelModel';

/**
 * GardenEels — a colony of spotted garden eels standing out of the sand
 * near the octopus (behaviour in eelColony.ts, body in gardenEelModel.ts).
 *
 * They lean into the current and sway with it. Bring the camera close and
 * they sink into their burrows, nearest first, leaving a patch of holes;
 * move off and they come back up, slowly, one by one. One draw call for
 * the eels and one for the burrows. Underwater only; low quality thins
 * the colony.
 */

const COUNT = { high: 44, low: 24 } as const;
/** Each eel faces the current, give or take a little. */
const HEADING_SPREAD = 0.35;

export function GardenEels() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Colony key={quality} count={COUNT[quality]} />;
}

function Colony({ count }: { count: number }) {
  const eels = useMemo(() => layoutColony(count), [count]);
  const uniforms = useMemo(() => createGardenEelUniforms(), []);
  const geometry = useMemo(() => {
    const g = gardenEelGeometry();
    g.setAttribute(
      'aEel',
      new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4),
    );
    return g;
  }, [count]);
  const material = useMemo(() => gardenEelMaterial(uniforms), [uniforms]);
  const holeGeometry = useMemo(
    () => new THREE.CircleGeometry(0.07, 10).rotateX(-Math.PI / 2),
    [],
  );
  const holeMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#15130f',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      holeGeometry.dispose();
      holeMaterial.dispose();
    },
    [geometry, material, holeGeometry, holeMaterial],
  );

  const eelRef = useRef<THREE.InstancedMesh>(null);
  const holeRef = useRef<THREE.InstancedMesh>(null);
  // Start the colony all up, and settled as if the camera had long gone
  const states = useRef<EelState[]>(eels.map(() => ({ out: 1, clear: 100 })));

  // Placement never changes: set both meshes' matrices once
  useEffect(() => {
    const eelMesh = eelRef.current;
    const holeMesh = holeRef.current;
    if (!eelMesh || !holeMesh) return;
    const d = new THREE.Object3D();
    eels.forEach((e, i) => {
      d.position.set(e.burrow[0], e.burrow[1], e.burrow[2]);
      d.rotation.set(0, CURRENT_HEADING + Math.sin(e.phase * 3.7) * HEADING_SPREAD, 0);
      d.updateMatrix();
      eelMesh.setMatrixAt(i, d.matrix);
      d.position.y += 0.02;
      d.updateMatrix();
      holeMesh.setMatrixAt(i, d.matrix);
    });
    eelMesh.instanceMatrix.needsUpdate = true;
    holeMesh.instanceMatrix.needsUpdate = true;
  }, [eels]);

  useFrame(({ camera, clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    uniforms.uTime.value = t;
    const attr = geometry.getAttribute('aEel') as THREE.InstancedBufferAttribute;
    const a = attr.array as Float32Array;
    const c = camera.position;
    eels.forEach((e, i) => {
      const d = floorProximity([c.x, c.y, c.z], e.burrow);
      const s = stepEel(e, states.current[i], d, dt);
      states.current[i] = s;
      // Ease the motion: a quick start down, a slow settle at the top
      const out = s.out * s.out * (3 - 2 * s.out);
      a[i * 4] = out;
      a[i * 4 + 1] = e.height;
      a[i * 4 + 2] = swayAt(e, t);
      a[i * 4 + 3] = e.phase;
    });
    attr.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={eelRef}
        args={[geometry, material, count]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={holeRef}
        args={[holeGeometry, holeMaterial, count]}
        frustumCulled={false}
        renderOrder={1}
      />
    </>
  );
}
