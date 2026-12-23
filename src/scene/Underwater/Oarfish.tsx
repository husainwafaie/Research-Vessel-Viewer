import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { oarfishPose } from './oarfishDrift';
import { createOarfishUniforms, oarfishGeometry, oarfishMaterial } from './oarfishModel';

/**
 * Oarfish — a giant oarfish hanging head-up in the deep mid-water, now
 * and then tipping over to glide (oarfishDrift.ts), its crimson back fin
 * rippling all the way down its silver length (oarfishModel.ts).
 * Underwater only.
 */

/** Fin ripple, radians per second, at rest and at full effort. */
const FIN_REST = 2.5;
const FIN_FULL = 9;

export function Oarfish() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Fish />;
}

function Fish() {
  const uniforms = useMemo(() => createOarfishUniforms(), []);
  const geometry = useMemo(() => oarfishGeometry(), []);
  const material = useMemo(() => oarfishMaterial(uniforms), [uniforms]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const p = oarfishPose(t);
    mesh.position.set(...p.head);
    mesh.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
    uniforms.uTime.value = t;
    uniforms.uFin.value += dt * (FIN_REST + (FIN_FULL - FIN_REST) * p.swim);
    uniforms.uSwim.value = 1 - p.upright;
  });

  return <mesh ref={meshRef} geometry={geometry} material={material} />;
}
