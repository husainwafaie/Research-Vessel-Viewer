import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { createMantas, mantaPoseAt } from './mantaSwim';
import { mantaGeometry, mantaMaterial } from './mantaModel';

/**
 * MantaRays — giant mantas wheeling round the ship in mid-water, banking
 * through their turns and now and then turning a slow somersault (paths in
 * mantaSwim.ts). One InstancedMesh for all of them.
 *
 * The wings beat slowly, the way mantas "fly": deep, unhurried strokes
 * that fade to a near-glide and come back, each animal on its own rhythm,
 * and beat harder to drive round a somersault. Underwater only; low
 * quality keeps two.
 */

const COUNT = { high: 3, low: 2 } as const;
/** Wing beats per second, cruising and somersaulting. */
const BEAT_RATE = 0.3;
const LOOP_BEAT_RATE = 0.5;

export function MantaRays() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Mantas key={quality} count={COUNT[quality]} />;
}

function Mantas({ count }: { count: number }) {
  const mantas = useMemo(() => createMantas(count), [count]);
  const geometry = useMemo(() => {
    const g = mantaGeometry();
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2));
    return g;
  }, [count]);
  const material = useMemo(() => mantaMaterial(), []);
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
      phase: Float32Array.from(mantas, (m) => m.phase * 3),
      strength: new Float32Array(count).fill(0.6),
      dummy: new THREE.Object3D(),
    }),
    [mantas, count],
  );

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    const { phase, strength, dummy } = sim;

    mantas.forEach((m, i) => {
      const pose = mantaPoseAt(m, t);
      dummy.position.set(...pose.position);
      dummy.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
      dummy.scale.setScalar(m.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Cruising: strokes swell and fade toward a glide. Looping: full power
      const cruise = 0.25 + 0.6 * Math.sin(t * 0.11 + m.phase * 5) ** 2;
      const target = pose.looping ? 1.1 : cruise;
      strength[i] += (target - strength[i]) * Math.min(1, dt * 1.5);
      phase[i] += dt * Math.PI * 2 * (pose.looping ? LOOP_BEAT_RATE : BEAT_RATE);
      flap.setXY(i, phase[i], strength[i]);
    });
    mesh.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      // Bounds are the model's, not the paths': never cull
      frustumCulled={false}
    />
  );
}
