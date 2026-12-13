import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import {
  burstDuration,
  FIRST_DELAY,
  flightAt,
  flightXZ,
  nextGap,
  planBurst,
  type FlyingFish as Fish,
  type Phase,
} from './flyingFishFlight';
import { flyingFishGeometry, flyingFishMaterial } from './flyingFishModel';

/**
 * FlyingFish — now and then a school bursts out of the swell and glides
 * across the view, fins spread, skimming and relaunching before it drops
 * back in (flight in flyingFishFlight.ts).
 *
 * One InstancedMesh for the school; unused instances are scaled to zero.
 * Each fish throws a puff of spray as it breaks out, a smaller one where
 * its tail touches down, a fine wake while it sculls along the surface,
 * and a splash going back in. A surface sight: hidden, and any burst
 * dropped, once the camera goes under. Low quality flies a smaller school.
 */

const SCHOOL = { high: 12, low: 6 } as const;
const SPRAY_POOL = 600;
const DROPLET_SIZE = 0.16;
/** Tail beats per second while sculling (real fish: up to ~70). */
const SCULL_RATE = 9;
/** Depth over which a fish stops following the swell. */
const SWELL_DEPTH = 1.5;
const GRAVITY = 9.8;

const rand = Math.random;

export function FlyingFish() {
  const quality = useUIStore((s) => s.quality);
  return <School key={quality} count={SCHOOL[quality]} />;
}

function School({ count }: { count: number }) {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const sprayRef = useRef<THREE.Points>(null);

  const geometry = useMemo(() => {
    const g = flyingFishGeometry();
    g.setAttribute('aPose', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3));
    return g;
  }, [count]);
  const material = useMemo(() => flyingFishMaterial(), []);
  const spray = useMemo(() => new SprayPool(SPRAY_POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(DROPLET_SIZE), []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      spray.dispose();
      sprayMaterial.dispose();
    },
    [geometry, material, spray, sprayMaterial],
  );

  const state = useRef<{ school: Fish[]; t: number; end: number; wait: number }>({
    school: [],
    t: 0,
    end: 0,
    wait: FIRST_DELAY,
  });
  const sim = useMemo(
    () => ({
      spread: new Float32Array(count),
      phase: new Float32Array(count),
      last: new Array<Phase>(count).fill('done'),
      dummy: new THREE.Object3D(),
      forward: new THREE.Vector3(),
    }),
    [count],
  );

  // Back at the surface: a fresh wait before the first burst
  useEffect(() => {
    state.current = { school: [], t: 0, end: 0, wait: FIRST_DELAY };
  }, [isUnderwater]);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    const points = sprayRef.current;
    if (!mesh || !points) return;
    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, GRAVITY, 0.6, surfaceAt);

    const s = state.current;
    if (s.school.length === 0) {
      s.wait -= dt;
      if (s.wait > 0) {
        mesh.visible = false;
        return;
      }
      camera.getWorldDirection(sim.forward);
      s.school = planBurst(camera.position.toArray(), sim.forward.toArray(), count, rand);
      s.t = 0;
      s.end = burstDuration(s.school);
      sim.last.fill('done');
      sim.spread.fill(0);
    }

    s.t += dt;
    if (s.t >= s.end) {
      s.school = [];
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    const pose = geometry.getAttribute('aPose') as THREE.InstancedBufferAttribute;
    const { dummy, spread, phase, last } = sim;
    for (let i = 0; i < count; i++) {
      const f = s.school[i];
      if (!f) {
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const st = flightAt(f, s.t);
      const [x, z] = flightXZ(f, st);
      const surface = surfaceAt(x, z);
      const follow = st.y >= 0 ? 1 : Math.max(0, 1 + st.y / SWELL_DEPTH);

      dummy.position.set(x, surface * follow + st.y, z);
      dummy.rotation.set(Math.atan2(st.vy, st.speed), Math.atan2(-f.dx, -f.dz), 0, 'YXZ');
      // Not yet out of the run-up, or gone: nothing to draw
      dummy.scale.setScalar(st.phase === 'done' ? 0 : 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Fins open to glide, half-open to taxi, folded in the water
      const target = st.phase === 'glide' ? 1 : st.phase === 'taxi' ? 0.8 : 0;
      spread[i] += (target - spread[i]) * Math.min(1, dt * 14);
      const beat = st.phase === 'taxi' || st.phase === 'rise' ? 1 : 0;
      phase[i] += dt * Math.PI * 2 * SCULL_RATE * beat;
      pose.setXYZ(i, spread[i], phase[i], beat);

      // Spray where the fish meets the water
      const was = last[i];
      last[i] = st.phase;
      if (st.phase === 'taxi') {
        // A fine wake thrown off the sculling tail
        if (rand() < dt * 60) puff(x - f.dx * 0.3, surface, z - f.dz * 0.3, f, 2, 0.6);
      }
      if (was === st.phase) continue;
      if (was === 'rise' && st.phase === 'glide') puff(x, surface, z, f, 14, 1);
      else if (was === 'glide' && st.phase === 'taxi') puff(x, surface, z, f, 10, 0.7);
      else if (was === 'glide' && st.phase === 'dive') puff(x, surface, z, f, 18, 1.1);
    }
    mesh.instanceMatrix.needsUpdate = true;
    pose.needsUpdate = true;
  });

  /** `n` droplets thrown up from (x, y, z), carried a little forward. */
  function puff(x: number, y: number, z: number, f: Fish, n: number, strength: number) {
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2;
      const out = 0.2 + rand() * 0.7;
      spray.spawn(
        x,
        y,
        z,
        Math.cos(a) * out + f.dx * 2,
        (0.8 + rand() * 1.8) * strength,
        Math.sin(a) * out + f.dz * 2,
        0.4 + rand() * 0.5,
      );
    }
  }

  // A surface sight: below the waterline there's nothing of it to see
  if (isUnderwater) return null;

  return (
    <>
      <instancedMesh
        ref={meshRef}
        args={[geometry, material, count]}
        frustumCulled={false}
        visible={false}
      />
      <points ref={sprayRef} geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}
