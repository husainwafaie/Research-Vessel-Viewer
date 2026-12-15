import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { underwaterAudio } from '@lib/underwaterAudio';
import {
  FIRST_DELAY, nextGap, planDive, spermWhalePoseAt, type SpermWhaleDive,
} from './spermWhaleDive';
import { spermWhaleGeometry, spermWhaleMaterial, spermWhaleUniforms } from './spermWhaleModel';
import { spermWhaleTraffic } from './spermWhaleTraffic';

/**
 * SpermWhale — now and then a sperm whale dives past the diver's view
 * (path in spermWhaleDive.ts), echolocating as it goes: a slow, regular
 * train of clicks through the soundscape, louder and sharper the nearer it
 * is. The first dive of each visit underwater comes after FIRST_DELAY;
 * surfacing drops a dive in progress, and vessel operations hold them, as
 * with the humpback.
 */

const rand = Math.random;
/** Fluke strokes per second: slow and powerful. */
const STROKE_RATE = 0.16;
/** Clicks: one every ~0.5–1 s, the "usual clicks" of a foraging dive. */
const CLICK_MIN = 0.55;
const CLICK_MAX = 1.0;
/** Beyond this the clicks fade out. */
const HEARING = 120;

export function SpermWhale() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);

  const geometry = useMemo(() => spermWhaleGeometry(), []);
  const material = useMemo(() => spermWhaleMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const fresh = () => ({ dive: null as SpermWhaleDive | null, t: 0, wait: FIRST_DELAY, nextClick: 0 });
  const state = useRef(fresh());
  const forward = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    state.current = fresh();
    spermWhaleTraffic.dive = false;
  }, [isUnderwater]);

  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    if (operation) {
      state.current = fresh();
      spermWhaleTraffic.dive = false;
    }
  }, [operation]);

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.1);
    const s = state.current;
    spermWhaleUniforms.uSwim.value += dt * Math.PI * 2 * STROKE_RATE;

    if (!s.dive) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      // Busy fighting a squid elsewhere: look again shortly
      if (spermWhaleTraffic.encounter) {
        s.wait = 10;
        return;
      }
      camera.getWorldDirection(forward);
      spermWhaleTraffic.dive = true;
      s.dive = planDive(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.nextClick = 1;
    }

    s.t += dt;
    if (s.t >= s.dive.duration) {
      s.dive = null;
      spermWhaleTraffic.dive = false;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    const pose = spermWhalePoseAt(s.dive, s.t);
    mesh.visible = true;
    mesh.position.set(...pose.position);
    mesh.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    // Gliding down the steepest part of the dive, it strokes less
    spermWhaleUniforms.uStroke.value = 1 - 0.6 * Math.min(1, Math.abs(pose.pitch) / 0.6);

    s.nextClick -= dt;
    if (s.nextClick <= 0) {
      s.nextClick = CLICK_MIN + rand() * (CLICK_MAX - CLICK_MIN);
      const dist = camera.position.distanceTo(mesh.position);
      const near = 1 - Math.min(dist / HEARING, 1);
      if (near > 0) underwaterAudio.click(near);
    }
  });

  if (!isUnderwater) return null;
  return <mesh ref={meshRef} geometry={geometry} material={material} visible={false} />;
}
