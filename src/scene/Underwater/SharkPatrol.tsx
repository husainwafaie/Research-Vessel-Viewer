import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { createSharks, sharkPoseAt } from './sharkSwim';
import { sharkGeometry, sharkMaterial } from './sharkModel';

/**
 * SharkPatrol — oceanic whitetips circling in the deep water below the
 * mantas (paths in sharkSwim.ts). One InstancedMesh for all of them; the
 * tail beats faster the faster each one swims. Underwater only; low
 * quality keeps one.
 */

const COUNT = { high: 2, low: 1 } as const;
/** Tail beats per second per m/s of speed (a slow, easy cruise). */
const BEATS_PER_SPEED = 0.45;

export function SharkPatrol() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Sharks key={quality} count={COUNT[quality]} />;
}

function Sharks({ count }: { count: number }) {
  const sharks = useMemo(() => createSharks(count), [count]);
  const geometry = useMemo(() => {
    const g = sharkGeometry();
    g.setAttribute(
      'aSwim',
      new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2),
    );
    return g;
  }, [count]);
  const material = useMemo(() => sharkMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const sim = useMemo(
    () => ({
      phase: Float32Array.from(sharks, (s) => s.phase * 4),
      dummy: new THREE.Object3D(),
    }),
    [sharks],
  );

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const swim = geometry.getAttribute('aSwim') as THREE.InstancedBufferAttribute;
    const { phase, dummy } = sim;

    sharks.forEach((s, i) => {
      const p = sharkPoseAt(s, t);
      dummy.position.set(...p.position);
      dummy.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      phase[i] += dt * Math.PI * 2 * BEATS_PER_SPEED * p.speed;
      swim.setXY(i, phase[i], 0.7 + 0.15 * p.speed);
    });
    mesh.instanceMatrix.needsUpdate = true;
    swim.needsUpdate = true;
  });

  // Bounds are one shark's, not the patrol's: never cull
  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      frustumCulled={false}
    />
  );
}
