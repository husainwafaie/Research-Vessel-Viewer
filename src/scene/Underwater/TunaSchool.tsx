import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { DURATION, FIRST_DELAY, nextGap, planRun, tunaAt, type TunaRun } from './tunaRun';
import { tunaGeometry, tunaMaterial, tunaUniforms } from './tunaModel';

/**
 * TunaSchool — now and then a school of yellowfin tuna tears through the
 * water ahead: out of the blue on one side, swerving across the view in a
 * tight, banking pack at 9 m/s, gone into the blue on the other in under
 * half a minute (motion in tunaRun.ts). One InstancedMesh; 40 fish, 20 on
 * low quality. Underwater only; vessel operations hold it.
 */

const rand = Math.random;
const COUNT = { high: 40, low: 20 } as const;

export function TunaSchool() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <School key={quality} count={COUNT[quality]} />;
}

function School({ count }: { count: number }) {
  const geometry = useMemo(() => {
    const g = tunaGeometry();
    g.setAttribute(
      'aPhase',
      new THREE.InstancedBufferAttribute(new Float32Array(count).map(() => rand() * Math.PI * 2), 1),
    );
    return g;
  }, [count]);
  const material = useMemo(() => tunaMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const state = useRef({ run: null as TunaRun | null, t: 0, wait: FIRST_DELAY });
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    state.current.run = null;
    state.current.wait = FIRST_DELAY;
  }, [operation]);

  const dummy = useMemo(() => {
    const o = new THREE.Object3D();
    o.rotation.order = 'YXZ';
    return o;
  }, []);
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const s = state.current;
    if (!s.run) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.run = planRun(camera.position.toArray(), forward.toArray(), count, rand);
      s.t = 0;
    }
    s.t += dt;
    const run = s.run;
    if (s.t >= DURATION) {
      s.run = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    tunaUniforms.uTime.value += dt;
    mesh.count = run.offsets.length;
    for (let i = 0; i < run.offsets.length; i++) {
      const p = tunaAt(run, i, s.t);
      dummy.position.set(...p.position);
      dummy.rotation.set(p.pitch, p.heading, p.bank);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, count]}
      visible={false}
      frustumCulled={false}
    />
  );
}
