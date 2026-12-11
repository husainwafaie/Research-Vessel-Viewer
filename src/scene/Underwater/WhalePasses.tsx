import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { underwaterAudio } from '@lib/underwaterAudio';
import {
  FIRST_PASS_DELAY,
  CLOSEST_MAX,
  nextGap,
  planPass,
  whalePoseAt,
  type WhalePass,
} from './whalePass';
import { whaleGeometry, whaleMaterial, whaleUniforms } from './whaleModel';

/**
 * WhalePasses — now and then a humpback swims across the diver's view.
 *
 * Every couple of minutes underwater, a pass is planned from wherever the
 * camera is looking (whalePass.ts) and the animal cruises across it, out of
 * the fog and back into it; fog does the fading at both ends. Halfway over
 * it sings, through the soundscape's own call voice, less muffled the
 * nearer it swims. Surfacing cancels a pass in progress and resets the
 * clock, so the first whale of each dive comes after a short wait; vessel
 * operations hold passes while they run.
 */

const rand = Math.random;

export function WhalePasses() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);

  const geometry = useMemo(() => whaleGeometry(), []);
  const material = useMemo(() => whaleMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const state = useRef<{
    pass: WhalePass | null;
    t: number;
    wait: number;
    sang: boolean;
  }>({
    pass: null,
    t: 0,
    wait: FIRST_PASS_DELAY,
    sang: false,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    // A new dive starts a fresh wait; leaving the water drops any pass
    state.current = { pass: null, t: 0, wait: FIRST_PASS_DELAY, sang: false };
  }, [isUnderwater]);

  // Operations fly the camera somewhere new, which can put it on a pass's
  // line: drop the pass as one starts (the flight hides it), and plan no
  // new one until it ends
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    if (operation) state.current = { pass: null, t: 0, wait: FIRST_PASS_DELAY, sang: false };
  }, [operation]);

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.1);
    const s = state.current;
    whaleUniforms.uSwimTime.value += dt;

    if (!s.pass) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.pass = planPass(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.sang = false;
    }

    s.t += dt;
    if (s.t >= s.pass.duration) {
      s.pass = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    const pose = whalePoseAt(s.pass, s.t);
    mesh.visible = true;
    mesh.position.set(...pose.position);
    mesh.rotation.set(0, pose.heading, 0);

    // Sing as it crosses the middle of the view
    if (!s.sang && s.t > s.pass.duration * 0.45) {
      s.sang = true;
      const dist = camera.position.distanceTo(mesh.position);
      underwaterAudio.sing(1 - Math.min(dist / (CLOSEST_MAX * 1.5), 1));
    }
  });

  if (!isUnderwater) return null;
  return <mesh ref={meshRef} geometry={geometry} material={material} visible={false} />;
}
