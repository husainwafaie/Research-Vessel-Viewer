import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { TROPICBIRD, birdGeometry, birdMaterial } from './birdModel';
import {
  DURATION,
  FIRST_DELAY,
  nextGap,
  planPair,
  tropicbirdState,
  type PairPlan,
} from './tropicbirdFlight';

/**
 * Tropicbirds — now and then a pair of white-tailed tropicbirds comes in
 * and courts round the ship above the mast (tropicbirdFlight.ts): flying
 * in tandem, the upper bird's wings bowed down and the lower's raised in
 * each display glide, streamers trailing, between bursts of quick beats.
 *
 * The beat and the held display pose are blended as vectors of the wing
 * shader's (phase, strength), so the wings settle into a display and back
 * out of it without a jump. Hidden underwater; vessel operations hold it.
 */

const rand = Math.random;
/** Their quick wingbeats, radians per second. */
const BEAT = 22;

export function Tropicbirds() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const geometry = useMemo(() => {
    const g = birdGeometry(TROPICBIRD);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(4), 2));
    return g;
  }, []);
  const material = useMemo(() => birdMaterial(TROPICBIRD), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const state = useRef({ plan: null as PairPlan | null, t: 0, wait: FIRST_DELAY, beats: [0, 1.3] });
  useEffect(() => {
    state.current = { plan: null, t: 0, wait: FIRST_DELAY, beats: [0, 1.3] };
  }, [isUnderwater, operation]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((_, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    if (useSceneStore.getState().isSubmerged) {
      mesh.visible = false;
      return;
    }
    const dt = Math.min(rawDelta, 0.05);
    const s = state.current;
    if (!s.plan) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      s.plan = planPair(rand);
      s.t = 0;
    }
    s.t += dt;
    if (s.t >= DURATION) {
      s.plan = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    for (const k of [0, 1] as const) {
      const b = tropicbirdState(s.plan, k, s.t);
      dummy.position.set(...b.position);
      dummy.rotation.set(b.pitch, b.heading, b.bank, 'YXZ');
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      s.beats[k] += dt * BEAT * b.flap;
      // Blend (cos, sin) of the beat with that of the held pose
      const held = Math.asin(b.hold);
      const x = b.flap * Math.cos(s.beats[k]) + b.display * Math.cos(held);
      const y = b.flap * Math.sin(s.beats[k]) + b.display * Math.sin(held);
      flap.setXY(k, Math.atan2(y, x), Math.min(1, Math.hypot(x, y)) * (0.85 + 0.15 * b.flap));
    }
    flap.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = true;
  });

  return <instancedMesh ref={meshRef} args={[geometry, material, 2]} visible={false} frustumCulled={false} />;
}
