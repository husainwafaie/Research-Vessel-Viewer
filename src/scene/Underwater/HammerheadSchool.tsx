import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { createSchool, hammerheadPoseAt, HAMMERHEAD_LENGTH } from './hammerheadMill';
import { hammerheadGeometry } from './hammerheadModel';
import { sharkMaterial } from './sharkModel';
import { SHARK_LENGTH } from './sharkSwim';

/**
 * HammerheadSchool — scalloped hammerheads milling in a loose stream
 * (paths in hammerheadMill.ts). One InstancedMesh; the geometry is
 * built at the whitetip's length so it shares sharkMaterial's tail sweep,
 * and instances scale it down. Underwater only; low quality halves it.
 */

const COUNT = { high: 12, low: 6 } as const;
const BEATS_PER_SPEED = 0.5;

export function HammerheadSchool() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <School key={quality} count={COUNT[quality]} />;
}

function School({ count }: { count: number }) {
  const school = useMemo(() => createSchool(count), [count]);
  const geometry = useMemo(() => {
    const g = hammerheadGeometry();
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
      phase: Float32Array.from(school, (h) => h.phase * 3),
      dummy: new THREE.Object3D(),
    }),
    [school],
  );

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const swim = geometry.getAttribute('aSwim') as THREE.InstancedBufferAttribute;
    const { phase, dummy } = sim;

    school.forEach((h, i) => {
      const p = hammerheadPoseAt(h, t);
      dummy.position.set(...p.position);
      dummy.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
      dummy.scale.setScalar((HAMMERHEAD_LENGTH / SHARK_LENGTH) * h.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      phase[i] += dt * Math.PI * 2 * BEATS_PER_SPEED * p.speed;
      swim.setXY(i, phase[i], 0.8);
    });
    mesh.instanceMatrix.needsUpdate = true;
    swim.needsUpdate = true;
  });

  // Bounds are one shark's, not the school's: never cull
  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      frustumCulled={false}
    />
  );
}
