import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import {
  canStartWave,
  createMigrants,
  LANTERNFISH_LENGTH,
  migrantAt,
  waveCentre,
} from './lanternfishRise';
import { lanternfishGeometry, lanternfishMaterial } from './lanternfishModel';

/**
 * DielMigration — whenever the camera settles down in the twilight zone, a
 * wave of lanternfish rises out of the dark in front of it, belly lights
 * glowing, spiralling up and fading as they climb (wave in
 * lanternfishRise.ts, fish in lanternfishModel.ts). One draw call; nothing
 * moves between waves. Underwater only; low quality sends half as many.
 */

const COUNT = { high: 320, low: 160 } as const;

export function DielMigration() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Wave key={quality} count={COUNT[quality]} />;
}

function Wave({ count }: { count: number }) {
  const fish = useMemo(() => createMigrants(count), [count]);
  const geometry = useMemo(() => {
    const g = lanternfishGeometry(count);
    const phase = g.getAttribute('aPhase') as THREE.InstancedBufferAttribute;
    fish.forEach((m, i) => phase.setX(i, m.twinkle * 3));
    return g;
  }, [count, fish]);
  const { material, uniforms } = useMemo(() => lanternfishMaterial(), []);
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
      start: -Infinity,
      centre: [0, 0] as [number, number],
      lastCam: new THREE.Vector3(),
      hasLast: false,
      idle: false,
      dummy: new THREE.Object3D(),
      forward: new THREE.Vector3(),
      ahead: new THREE.Vector3(),
    }),
    [],
  );

  useFrame(({ clock, camera }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.max(Math.min(rawDelta, 0.1), 1e-3);
    const t = clock.elapsedTime;
    uniforms.uTime.value = t;

    const cam = camera.position;
    const speed = sim.hasLast ? cam.distanceTo(sim.lastCam) / dt : Infinity;
    sim.lastCam.copy(cam);
    sim.hasLast = true;
    if (canStartWave(cam.y, speed, t - sim.start)) {
      camera.getWorldDirection(sim.forward);
      sim.start = t;
      sim.centre = waveCentre([cam.x, cam.y, cam.z], [sim.forward.x, sim.forward.y, sim.forward.z]);
    }

    const tw = t - sim.start;
    const glow = geometry.getAttribute('aGlow') as THREE.InstancedBufferAttribute;
    const { dummy, ahead } = sim;
    let shown = 0;
    fish.forEach((m, i) => {
      const p = migrantAt(m, sim.centre, tw);
      if (p.fade <= 0) {
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        glow.setX(i, 0);
        return;
      }
      shown++;
      dummy.position.set(...p.position);
      ahead.set(
        p.position[0] + p.heading[0],
        p.position[1] + p.heading[1],
        p.position[2] + p.heading[2],
      );
      dummy.lookAt(ahead);
      // Shrink in and out as well as dimming, so no fish pops
      dummy.scale.setScalar(LANTERNFISH_LENGTH * m.scale * (0.4 + 0.6 * p.fade));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      glow.setX(i, p.fade * (0.75 + 0.25 * Math.sin(t * 2.3 + m.twinkle)));
    });
    // Between waves nothing changes: skip the uploads after one clear
    if (shown === 0 && sim.idle) return;
    sim.idle = shown === 0;
    mesh.instanceMatrix.needsUpdate = true;
    glow.needsUpdate = true;
  });

  // Bounds are one fish's, not the column's: never cull
  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      frustumCulled={false}
    />
  );
}
