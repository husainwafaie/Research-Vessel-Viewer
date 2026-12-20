import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { claimHorizon, RETRY } from './horizonWeather';
import { FIRST_DELAY, LIFE, nextGap, planSquall, squallAt, type Squall } from './squallLife';
import {
  cloudMaterial,
  createSquallUniforms,
  rainMaterial,
  rainbowMaterial,
  squallQuad,
} from './squallModel';

/**
 * RainSquall — every few minutes a rain squall crosses the horizon about a
 * kilometre out, off to one side of wherever the camera is looking (life
 * in squallLife.ts, cloud and rain in squallModel.ts). A dark shower cloud
 * builds, a slanting curtain of rain lowers out of it to the sea, the cell
 * drifts across the view, then the rain lifts and the cloud fades. Where
 * the rain stands opposite the sun it wears a rainbow. Three draw calls
 * while one is up, none otherwise. Above water only.
 */

const rand = Math.random;

export function RainSquall() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Squalls />;
}

function Squalls() {
  const uniforms = useMemo(() => createSquallUniforms(), []);
  const parts = useMemo(
    () => ({
      cloud: { geometry: squallQuad(), material: cloudMaterial(uniforms) },
      rain: { geometry: squallQuad(), material: rainMaterial(uniforms) },
      bow: { geometry: squallQuad(), material: rainbowMaterial(uniforms) },
    }),
    [uniforms],
  );
  useEffect(
    () => () => {
      for (const p of Object.values(parts)) {
        p.geometry.dispose();
        p.material.dispose();
      }
    },
    [parts],
  );

  const groupRef = useRef<THREE.Group>(null);
  const state = useRef<{ squall: Squall | null; start: number; next: number }>({
    squall: null,
    start: 0,
    next: -1,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock }) => {
    const group = groupRef.current;
    if (!group) return;
    const t = clock.elapsedTime;
    const s = state.current;
    if (s.next < 0) s.next = t + FIRST_DELAY;
    if (t >= s.next && !claimHorizon('squall', t, t + LIFE)) s.next = t + RETRY;
    if (t >= s.next) {
      camera.getWorldDirection(forward);
      s.squall = planSquall(
        [camera.position.x, camera.position.y, camera.position.z],
        [forward.x, forward.y, forward.z],
        rand,
      );
      s.start = t;
      s.next = t + nextGap(rand);
    }
    const st = s.squall ? squallAt(s.squall, t - s.start) : null;
    if (!s.squall || !st || st.phase === 'gone') {
      group.visible = false;
      return;
    }
    group.visible = true;
    uniforms.uTime.value = t;
    uniforms.uCentre.value.set(...st.centre);
    uniforms.uWind.value.set(s.squall.dx, s.squall.dz);
    uniforms.uCloud.value = st.cloud;
    uniforms.uReach.value = st.reach;
    uniforms.uRain.value = st.rain;
    uniforms.uPhase.value = s.squall.phase;
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Rain first, so the cloud's dark base sits over the top of it */}
      <mesh {...parts.rain} frustumCulled={false} renderOrder={1} />
      {/* A rainbow on the rain, when the curtain stands opposite the sun */}
      <mesh {...parts.bow} frustumCulled={false} renderOrder={1} />
      <mesh {...parts.cloud} frustumCulled={false} renderOrder={2} />
    </group>
  );
}
