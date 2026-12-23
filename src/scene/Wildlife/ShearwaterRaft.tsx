import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import { SHEARWATER, birdGeometry, birdMaterial } from './birdModel';
import {
  COUNT,
  DURATION,
  FIRST_DELAY,
  nextGap,
  planRaft,
  shearwaterState,
  type RaftPlan,
} from './shearwaterFlight';

/**
 * ShearwaterRaft — now and then a raft of shearwaters sits on the sea off
 * to one side, riding the swell, and lifts: head of the raft first, each
 * bird pattering across the water into the wind and away low over the
 * waves, banking from wingtip to wingtip (shearwaterFlight.ts).
 *
 * One instanced mesh of the bird model, wings folded on the water; each
 * footfall of the take-off run kicks up a splash. Hidden underwater;
 * vessel operations hold it; half the birds at low quality.
 */

const POOL = 900;
const rand = Math.random;

export function ShearwaterRaft() {
  const quality = useUIStore((s) => s.quality);
  return <Raft key={quality} count={COUNT[quality]} />;
}

function Raft({ count }: { count: number }) {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const geometry = useMemo(() => {
    const g = birdGeometry(SHEARWATER);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2));
    g.setAttribute('aFold', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
    return g;
  }, [count]);
  const material = useMemo(() => birdMaterial(SHEARWATER, true), []);
  const spray = useMemo(() => new SprayPool(POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(0.35), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      spray.dispose();
      sprayMaterial.dispose();
    },
    [geometry, material, spray, sprayMaterial],
  );

  const birdsRef = useRef<THREE.InstancedMesh>(null);
  const sprayRef = useRef<THREE.Points>(null);
  const fresh = () => ({
    plan: null as RaftPlan | null,
    t: 0,
    wait: FIRST_DELAY,
    beats: Float32Array.from({ length: count }, () => rand() * Math.PI * 2),
  });
  const state = useRef(fresh());
  useEffect(() => {
    state.current = fresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUnderwater, operation, count]);
  const tmp = useMemo(() => ({ forward: new THREE.Vector3(), dummy: new THREE.Object3D() }), []);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const birds = birdsRef.current;
    const points = sprayRef.current;
    if (!birds || !points) return;
    const submerged = useSceneStore.getState().isSubmerged;
    points.visible = !submerged;
    if (submerged) {
      birds.visible = false;
      return;
    }
    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, 9.81, 0.6, surfaceAt);

    const s = state.current;
    if (!s.plan) {
      birds.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(tmp.forward);
      s.plan = planRaft(camera.position.toArray(), tmp.forward.toArray(), count, rand);
      s.t = 0;
    }
    s.t += dt;
    const { plan, t } = s;
    if (t >= DURATION) {
      s.plan = null;
      s.wait = nextGap(rand);
      birds.visible = false;
      return;
    }

    const { dummy } = tmp;
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    const fold = geometry.getAttribute('aFold') as THREE.InstancedBufferAttribute;
    plan.birds.forEach((b, k) => {
      const st = shearwaterState(plan, b, t);
      const [x, y, z] = st.position;
      const sea = surfaceAt(x, z);
      dummy.position.set(x, y + sea, z);
      if (st.phase === 'rest') {
        // Riding the swell: tilted with the local slope of the sea
        const sx = surfaceAt(x + 0.4, z) - sea;
        const sz = surfaceAt(x, z + 0.4) - sea;
        dummy.rotation.set(0, st.heading, 0, 'YXZ');
        dummy.rotateOnWorldAxis(_x, Math.atan2(-sz, 0.4) * 0.8);
        dummy.rotateOnWorldAxis(_z, Math.atan2(sx, 0.4) * 0.8);
      } else {
        dummy.rotation.set(st.pitch, st.heading, st.bank, 'YXZ');
      }
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      birds.setMatrixAt(k, dummy.matrix);
      s.beats[k] += dt * (st.phase === 'rest' ? 0 : 6 + 9 * st.flap);
      flap.setXY(k, s.beats[k], st.phase === 'rest' ? 0 : st.flap);
      fold.setX(k, st.fold);

      // The patter of the run: a splash at each footfall, the last as it lifts
      if (st.phase === 'run' && rand() < dt * 14) {
        spray.spawn(
          x + (rand() - 0.5) * 0.2,
          sea,
          z + (rand() - 0.5) * 0.2,
          (rand() - 0.5) * 0.6,
          0.8 + rand() * 1.2,
          (rand() - 0.5) * 0.6,
          0.4 + rand() * 0.4,
        );
      }
    });
    for (let k = plan.birds.length; k < count; k++) {
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      birds.setMatrixAt(k, dummy.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
    fold.needsUpdate = true;
    birds.visible = true;
  });

  return (
    <>
      <instancedMesh
        ref={birdsRef}
        args={[geometry, material, count]}
        visible={false}
        frustumCulled={false}
      />
      <points ref={sprayRef} geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}

const _x = new THREE.Vector3(1, 0, 0);
const _z = new THREE.Vector3(0, 0, 1);
