import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { whaleSharkPoseAt } from './whaleSharkSwim';
import { whaleSharkGeometry, whaleSharkMaterial } from './whaleSharkModel';

/**
 * WhaleShark — a ten-metre whale shark cruising slowly round the ship at
 * mid-water, remoras riding its belly (path in whaleSharkSwim.ts, body in
 * whaleSharkModel.ts). One draw call. Underwater only.
 */

/** Tail beats per second per m/s: a long, slow sweep. */
const BEATS_PER_SPEED = 0.2;

export function WhaleShark() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Body />;
}

function Body() {
  const geometry = useMemo(() => whaleSharkGeometry(), []);
  const { material, uniforms } = useMemo(() => whaleSharkMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const phase = useRef(0);

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const p = whaleSharkPoseAt(clock.elapsedTime);
    mesh.position.set(...p.position);
    mesh.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
    phase.current += dt * Math.PI * 2 * BEATS_PER_SPEED * p.speed;
    uniforms.uSwim.value.set(phase.current, 0.8);
  });

  return <mesh ref={meshRef} geometry={geometry} material={material} />;
}
