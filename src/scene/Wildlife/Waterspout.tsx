import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { FIRST_DELAY, nextGap, planSpout, spoutAt, type Spout } from './waterspout';
import {
  cloudGeometry,
  cloudMaterial,
  createSpoutUniforms,
  funnelGeometry,
  funnelMaterial,
  sprayGeometry,
  sprayMaterial,
} from './waterspoutModel';

/**
 * Waterspout — every couple of minutes a waterspout forms out on the
 * horizon, off to one side of wherever the camera is looking (life in
 * waterspout.ts, the funnel, cloud and spray in waterspoutModel.ts). It
 * lowers from a dark patch of cloud, raises a ring of spray where it
 * meets the sea, creeps along for most of a minute, then ropes out and
 * lifts away. Three draw calls while one is up, none otherwise. Above
 * water only; low quality throws less spray.
 */

const SPRAY = { high: 700, low: 300 } as const;
const rand = Math.random;

export function Waterspout() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (isUnderwater) return null;
  return <Spouts key={quality} spray={SPRAY[quality]} />;
}

function Spouts({ spray }: { spray: number }) {
  const uniforms = useMemo(() => createSpoutUniforms(), []);
  const parts = useMemo(
    () => ({
      funnel: { geometry: funnelGeometry(), material: funnelMaterial(uniforms) },
      cloud: { geometry: cloudGeometry(), material: cloudMaterial(uniforms) },
      spray: { geometry: sprayGeometry(spray, rand), material: sprayMaterial(uniforms) },
    }),
    [uniforms, spray],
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
  const state = useRef<{ spout: Spout | null; start: number; next: number }>({
    spout: null,
    start: 0,
    next: -1,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock, gl }) => {
    const group = groupRef.current;
    if (!group) return;
    const t = clock.elapsedTime;
    const s = state.current;
    if (s.next < 0) s.next = t + FIRST_DELAY;
    if (t >= s.next) {
      camera.getWorldDirection(forward);
      s.spout = planSpout(
        [camera.position.x, camera.position.y, camera.position.z],
        [forward.x, forward.y, forward.z],
        rand,
      );
      s.start = t;
      s.next = t + nextGap(rand);
    }
    const st = s.spout ? spoutAt(s.spout, t - s.start) : null;
    if (!s.spout || !st || st.phase === 'gone') {
      group.visible = false;
      return;
    }
    group.visible = true;
    uniforms.uTime.value = t;
    uniforms.uTop.value.set(...st.top);
    uniforms.uFoot.value.set(...st.foot);
    uniforms.uReach.value = st.reach;
    uniforms.uGirth.value = st.girth;
    uniforms.uOpacity.value = st.opacity;
    uniforms.uSpray.value = st.spray;
    uniforms.uPhase.value = s.spout.phase;
    uniforms.uScale.value = gl.domElement.height / 2;
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Cloud first, then the funnel in front of it, the spray last */}
      <mesh {...parts.cloud} frustumCulled={false} renderOrder={1} />
      <mesh {...parts.funnel} frustumCulled={false} renderOrder={2} />
      <points {...parts.spray} frustumCulled={false} renderOrder={3} />
    </group>
  );
}
