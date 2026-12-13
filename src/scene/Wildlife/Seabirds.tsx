import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import {
  albatrossPose,
  createAlbatrosses,
  createGulls,
  gullPose,
  type BirdPose,
} from './birdFlight';
import { ALBATROSS, birdGeometry, birdMaterial, GULL, type BirdSpec } from './birdModel';

/**
 * Seabirds — gulls kiting around the ship above the mast, and an albatross
 * or two skimming the swell further out (flight paths in birdFlight.ts).
 * One InstancedMesh per species. Hidden underwater, where the sea surface
 * would hide them anyway; low render quality flies fewer birds.
 */

const COUNTS = {
  high: { gulls: 9, albatrosses: 2 },
  low: { gulls: 5, albatrosses: 1 },
} as const;

/** Wingbeats per second, flapping. */
const GULL_BEAT = 2.8;

export function Seabirds() {
  const quality = useUIStore((s) => s.quality);
  const { gulls, albatrosses } = COUNTS[quality];
  const gullFlock = useMemo(() => createGulls(gulls), [gulls]);
  const albatrossFlock = useMemo(() => createAlbatrosses(albatrosses), [albatrosses]);
  return (
    <>
      <Flock
        key={`gull-${gulls}`}
        spec={GULL}
        count={gulls}
        poseAt={(i, t) => gullPose(gullFlock[i], t)}
      />
      <Flock
        key={`albatross-${albatrosses}`}
        spec={ALBATROSS}
        count={albatrosses}
        poseAt={(i, t) => albatrossPose(albatrossFlock[i], t)}
        overSea
      />
    </>
  );
}

interface FlockProps {
  spec: BirdSpec;
  count: number;
  poseAt: (index: number, t: number) => BirdPose;
  /** Pose heights are above the local sea surface, not absolute. */
  overSea?: boolean;
}

function Flock({ spec, count, poseAt, overSea = false }: FlockProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = birdGeometry(spec);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2));
    return g;
  }, [spec, count]);
  const material = useMemo(() => birdMaterial(spec), [spec]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const sim = useMemo(
    () => ({ phase: new Float32Array(count), dummy: new THREE.Object3D() }),
    [count],
  );

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.visible = !useSceneStore.getState().isSubmerged;
    if (!mesh.visible) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    const { phase, dummy } = sim;

    for (let i = 0; i < count; i++) {
      const p = poseAt(i, t);
      const [x, y, z] = p.position;
      dummy.position.set(x, overSea ? y + waveHeight(x, z, t) : y, z);
      dummy.rotation.set(p.pitch, p.heading, p.bank, 'YXZ');
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      phase[i] += dt * Math.PI * 2 * GULL_BEAT;
      flap.setXY(i, phase[i], p.flap);
    }
    mesh.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
  });

  // Bounds are one bird's, not the flock's: never cull
  return <instancedMesh ref={meshRef} args={[geometry, material, count]} frustumCulled={false} />;
}
