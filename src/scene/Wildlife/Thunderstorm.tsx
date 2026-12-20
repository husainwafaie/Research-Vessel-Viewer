import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { underwaterAudio } from '@lib/underwaterAudio';
import { useSceneStore } from '@store/scene.store';
import { claimHorizon, RETRY } from './horizonWeather';
import {
  FIRST_DELAY,
  LIFE,
  TOWER_WIDTH,
  flashAt,
  nextGap,
  planStorm,
  stormAt,
  thunderFor,
  type Storm,
  type Strike,
  type Thunder,
} from './stormLife';
import {
  boltGeometry,
  boltMaterial,
  createStormUniforms,
  layBolt,
  stormCloudMaterial,
  stormQuad,
  stormRainMaterial,
} from './stormModel';

/**
 * Thunderstorm — every several minutes a thunderstorm grows on the horizon
 * off to one side of the view (life in stormLife.ts, look in
 * stormModel.ts): the tower climbs and spreads its anvil, heavy rain
 * lowers beneath it, lightning flickers inside the cloud and now and then
 * strikes the sea, and each flash's thunder rolls in seconds later. Four
 * draw calls while one is up, none otherwise. Above water only.
 */

const rand = Math.random;

export function Thunderstorm() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Storms />;
}

function Storms() {
  const uniforms = useMemo(() => createStormUniforms(), []);
  const parts = useMemo(
    () => ({
      cloud: { geometry: stormQuad(), material: stormCloudMaterial(uniforms) },
      rain: { geometry: stormQuad(), material: stormRainMaterial(uniforms) },
      bolt: { geometry: boltGeometry(), material: boltMaterial() },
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
  const boltRef = useRef<THREE.Mesh>(null);
  const state = useRef<{
    storm: Storm | null;
    start: number;
    next: number;
    thunder: Thunder[];
    heard: number;
    bolt: Strike | null;
  }>({ storm: null, start: 0, next: -1, thunder: [], heard: 0, bolt: null });
  const tmp = useMemo(
    () => ({ forward: new THREE.Vector3(), foot: new THREE.Vector3(), facing: new THREE.Vector3() }),
    [],
  );

  useFrame(({ camera, clock }) => {
    const group = groupRef.current;
    const bolt = boltRef.current;
    if (!group || !bolt) return;
    const now = clock.elapsedTime;
    const s = state.current;
    if (s.next < 0) s.next = now + FIRST_DELAY;
    // Not while a rain squall stands on the horizon: wait for it to go
    if (now >= s.next && !claimHorizon('storm', now, now + LIFE)) s.next = now + RETRY;
    if (now >= s.next) {
      camera.getWorldDirection(tmp.forward);
      const cam = camera.position.toArray();
      s.storm = planStorm(cam, tmp.forward.toArray(), rand);
      s.thunder = s.storm.strikes.map((k) => thunderFor(s.storm!, k, cam));
      s.heard = 0;
      s.start = now;
      s.next = now + nextGap(rand);
    }
    const storm = s.storm;
    const t = now - s.start;
    const st = storm ? stormAt(storm, t) : null;
    if (!storm || !st || st.phase === 'gone') {
      group.visible = false;
      return;
    }
    group.visible = true;

    const flash = flashAt(storm, t);
    uniforms.uTime.value = now;
    uniforms.uCentre.value.set(...st.centre);
    uniforms.uWind.value.set(storm.dx, storm.dz);
    uniforms.uCloud.value = st.cloud;
    uniforms.uGrow.value = st.grow;
    uniforms.uReach.value = st.reach;
    uniforms.uRain.value = st.rain;
    uniforms.uPhase.value = storm.phase;
    uniforms.uFlash.value = flash.intensity * st.cloud;
    if (flash.strike) uniforms.uFlashAt.value.set(flash.strike.x, flash.strike.y);

    // The channel: laid out fresh for each ground strike, facing the camera
    if (flash.bolt && flash.strike) {
      if (s.bolt !== flash.strike) {
        s.bolt = flash.strike;
        tmp.facing.set(camera.position.x - st.centre[0], 0, camera.position.z - st.centre[2]).normalize();
        const across = (flash.strike.x * TOWER_WIDTH) / 2;
        tmp.foot
          .set(st.centre[0], 0, st.centre[2])
          .addScaledVector(new THREE.Vector3(-tmp.facing.z, 0, tmp.facing.x), across);
        layBolt(parts.bolt.geometry, tmp.foot, tmp.facing, flash.strike.seed);
      }
      parts.bolt.material.opacity = Math.min(1, flash.intensity * 1.4);
      bolt.visible = true;
    } else {
      bolt.visible = false;
    }

    // Thunder, as each flash's sound arrives
    while (s.heard < s.thunder.length && s.thunder[s.heard].at <= t) {
      underwaterAudio.thunder(s.thunder[s.heard].loudness);
      s.heard++;
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Rain first, so the cloud's dark base sits over the top of it */}
      <mesh {...parts.rain} frustumCulled={false} renderOrder={1} />
      <mesh ref={boltRef} {...parts.bolt} frustumCulled={false} renderOrder={2} visible={false} />
      <mesh {...parts.cloud} frustumCulled={false} renderOrder={3} />
    </group>
  );
}
