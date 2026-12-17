import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { createFishGeometry } from '@scene/Underwater/fishGeometry';
import { BROWN_BOOBY, FRIGATEBIRD, birdGeometry, birdMaterial } from './birdModel';
import {
  CATCH_AT,
  DROP_AT,
  DURATION,
  FIRST_DELAY,
  boobyState,
  fishAt,
  frigateState,
  nextGap,
  planPiracy,
  type BirdState,
  type PiracyPlan,
} from './piracyFlight';

/**
 * FrigatePiracy — now and then at the surface, two frigatebirds rob a
 * brown booby of its fish in mid-air (piracyFlight.ts): a stoop out of
 * their high circle, a twisting tail-chase, the dropped fish snatched as
 * it falls.
 *
 * The birds share the procedural seabird (birdModel.ts): the frigatebirds
 * black, fork-tailed and foldable for the stoop, the booby brown and
 * white. The fish is a small silver body, carried crosswise in a bill and
 * tumbling as it falls. Hidden underwater; vessel operations hold it.
 */

const FISH_LENGTH = 0.32;
const rand = Math.random;

export function FrigatePiracy() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const frigateGeom = useMemo(() => {
    const g = birdGeometry(FRIGATEBIRD);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(4), 2));
    g.setAttribute('aFold', new THREE.InstancedBufferAttribute(new Float32Array(2), 1));
    return g;
  }, []);
  const frigateMat = useMemo(() => birdMaterial(FRIGATEBIRD, true), []);
  const boobyGeom = useMemo(() => {
    const g = birdGeometry(BROWN_BOOBY);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(2), 2));
    return g;
  }, []);
  const boobyMat = useMemo(() => birdMaterial(BROWN_BOOBY), []);
  const fishGeom = useMemo(() => createFishGeometry(FISH_LENGTH, FISH_LENGTH * 0.24), []);
  const fishMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#cdd8de', metalness: 0.55, roughness: 0.3 }),
    [],
  );
  useEffect(
    () => () => {
      [frigateGeom, frigateMat, boobyGeom, boobyMat, fishGeom, fishMat].forEach((d) => d.dispose());
    },
    [frigateGeom, frigateMat, boobyGeom, boobyMat, fishGeom, fishMat],
  );

  const frigatesRef = useRef<THREE.InstancedMesh>(null);
  const boobyRef = useRef<THREE.InstancedMesh>(null);
  const fishRef = useRef<THREE.Mesh>(null);
  const state = useRef<{ plan: PiracyPlan | null; t: number; wait: number; beats: number[] }>({
    plan: null,
    t: 0,
    wait: FIRST_DELAY,
    beats: [0, 0, 0],
  });
  const tmp = useMemo(() => ({ forward: new THREE.Vector3(), dummy: new THREE.Object3D(), q: new THREE.Quaternion() }), []);

  useEffect(() => {
    state.current = { plan: null, t: 0, wait: FIRST_DELAY, beats: [0, 0, 0] };
  }, [isUnderwater, operation]);

  useFrame(({ camera }, rawDelta) => {
    const frigates = frigatesRef.current;
    const booby = boobyRef.current;
    const fish = fishRef.current;
    if (!frigates || !booby || !fish) return;
    const s = state.current;
    const hide = () => {
      frigates.visible = false;
      booby.visible = false;
      fish.visible = false;
    };
    if (useSceneStore.getState().isSubmerged) return hide();
    const dt = Math.min(rawDelta, 0.05);

    if (!s.plan) {
      hide();
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(tmp.forward);
      s.plan = planPiracy(camera.position.toArray(), tmp.forward.toArray(), rand);
      s.t = 0;
    }
    s.t += dt;
    const { plan, t } = s;
    if (t >= DURATION) {
      s.plan = null;
      s.wait = nextGap(rand);
      return hide();
    }

    const { dummy } = tmp;
    const place = (mesh: THREE.InstancedMesh, k: number, b: BirdState, beat: number) => {
      dummy.position.set(...b.position);
      dummy.rotation.set(b.pitch, b.heading, b.bank, 'YXZ');
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      s.beats[beat] += dt * (4 + 7 * b.flap);
      (mesh.geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute).setXY(k, s.beats[beat], b.flap);
    };

    const birds = [frigateState(plan, 0, t), frigateState(plan, 1, t)];
    birds.forEach((b, k) => place(frigates, k, b, k));
    const fold = frigateGeom.getAttribute('aFold') as THREE.InstancedBufferAttribute;
    birds.forEach((b, k) => fold.setX(k, b.fold));
    fold.needsUpdate = true;
    frigateGeom.getAttribute('aFlap').needsUpdate = true;
    frigates.instanceMatrix.needsUpdate = true;
    frigates.visible = true;

    const bb = boobyState(plan, t);
    place(booby, 0, bb, 2);
    boobyGeom.getAttribute('aFlap').needsUpdate = true;
    booby.instanceMatrix.needsUpdate = true;
    booby.visible = true;

    // The fish: crosswise in a bill, tumbling while it falls
    const f = fishAt(plan, t);
    fish.visible = true;
    fish.position.set(...f.position);
    if (f.holder === 'air') {
      const s2 = t - DROP_AT;
      fish.rotation.set(s2 * 9, s2 * 4, s2 * 6);
    } else {
      const holder = f.holder === 'booby' ? bb : frigateState(plan, 0, Math.max(t, CATCH_AT));
      fish.rotation.set(holder.pitch, holder.heading, holder.bank, 'YXZ');
      // Held across the bill, nose to one side, the tail flapping
      tmp.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 + 0.25 * Math.sin(t * 14));
      fish.quaternion.multiply(tmp.q);
    }
  });

  return (
    <>
      <instancedMesh ref={frigatesRef} args={[frigateGeom, frigateMat, 2]} visible={false} frustumCulled={false} />
      <instancedMesh ref={boobyRef} args={[boobyGeom, boobyMat, 1]} visible={false} frustumCulled={false} />
      <mesh ref={fishRef} geometry={fishGeom} material={fishMat} visible={false} />
    </>
  );
}
