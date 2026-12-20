import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { COUNT_HIGH, COUNT_LOW, barracudaAt, createSchool } from './barracudaMill';
import { barracudaGeometry, barracudaMaterial } from './barracudaModel';

/**
 * BarracudaTornado — a school of chevron barracuda milling in a tall slow
 * column in the deep water near the floor (motion in barracudaMill.ts),
 * one InstancedMesh. Bring the camera in and the school opens round it,
 * closing again behind. Underwater only; 140 fish, 70 on low quality.
 */

export function BarracudaTornado() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <School key={quality} count={quality === 'low' ? COUNT_LOW : COUNT_HIGH} />;
}

function School({ count }: { count: number }) {
  const school = useMemo(() => createSchool(count), [count]);
  const uTime = useMemo(() => ({ value: 0 }), []);
  const geometry = useMemo(() => {
    const g = barracudaGeometry();
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from(school, (b) => b.phase), 1));
    return g;
  }, [school]);
  const material = useMemo(() => barracudaMaterial(uTime), [uTime]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock, camera }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const t = clock.elapsedTime;
    uTime.value = t;
    const cam = camera.position.toArray();
    school.forEach((b, i) => {
      const p = barracudaAt(b, t, cam);
      dummy.position.set(...p.position);
      dummy.rotation.set(0, p.heading, 0);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[geometry, material, school.length]} frustumCulled={false} />
  );
}
