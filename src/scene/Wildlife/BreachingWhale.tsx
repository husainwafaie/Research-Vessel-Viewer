import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { whaleGeometry, whaleMaterial, WHALE_LENGTH } from '@scene/Underwater/whaleModel';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import {
  AIRBORNE,
  FIRST_DELAY,
  RUN,
  breachBodyPoint,
  breachPose,
  nextGap,
  planBreach,
  planDuration,
  type BreachPlan,
} from './whaleBreach';

/**
 * BreachingWhale — every few minutes at the surface a humpback breaches
 * within sight of the ship, sometimes twice (motion in whaleBreach.ts).
 *
 * Water sheets off the body where it bursts through the surface on the
 * way up; when it slams back down on its side the whole length of it
 * throws up a wall of spray that hangs and falls back. Hidden (and any
 * breach dropped) underwater; vessel operations hold breaches.
 */

const POOL = 3200;
const SPRAY_SIZE = 1.5;
const GRAVITY = 9.81;
/** Exit spray per second while the body cuts up through the surface. */
const EXIT_RATE = 700;
/** The slam: spray per second over its half-second. */
const SLAM_RATE = 4800;
const SLAM_FROM = -0.12;
const SLAM_TO = 0.4;
const SWELL_DEPTH = 4;

const rand = Math.random;

export function BreachingWhale() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const geometry = useMemo(() => whaleGeometry(), []);
  const material = useMemo(() => whaleMaterial(), []);
  const spray = useMemo(() => new SprayPool(POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(SPRAY_SIZE), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      spray.dispose();
      sprayMaterial.dispose();
    },
    [geometry, material, spray, sprayMaterial],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const sprayRef = useRef<THREE.Points>(null);
  const state = useRef<{ plan: BreachPlan | null; t: number; wait: number; credit: number }>({
    plan: null,
    t: 0,
    wait: FIRST_DELAY,
    credit: 0,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    state.current = { plan: null, t: 0, wait: FIRST_DELAY, credit: 0 };
  }, [isUnderwater, operation]);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    const points = sprayRef.current;
    if (!mesh || !points) return;
    const submerged = useSceneStore.getState().isSubmerged;
    points.visible = !submerged;
    if (submerged) {
      mesh.visible = false;
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, GRAVITY, 0.6, surfaceAt);

    const s = state.current;
    if (!s.plan) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.plan = planBreach(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.credit = 0;
    }

    s.t += dt;
    if (s.t >= planDuration(s.plan)) {
      s.plan = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    const pose = breachPose(s.plan, s.t);
    const [x, y, z] = pose.position;
    const swell = surfaceAt(x, z) * Math.max(0, Math.min(1, 1 + y / SWELL_DEPTH));
    mesh.visible = pose.phase !== 'gone';
    mesh.position.set(x, y + swell, z);
    mesh.rotation.set(pose.pitch, pose.heading, pose.roll, 'YXZ');

    const { local } = pose;
    const slam = local - RUN - AIRBORNE;
    if (pose.phase === 'run' || (pose.phase === 'leap' && local < RUN + AIRBORNE * 0.45)) {
      // On the way up: water sheeting off where the body cuts the surface
      const cut = waterline(pose);
      if (!cut) return;
      s.credit += EXIT_RATE * dt;
      while (s.credit >= 1) {
        s.credit -= 1;
        const a = rand() * Math.PI * 2;
        const out = 1.5 + rand() * 3;
        spray.spawn(
          cut[0] + Math.cos(a) * 1.2,
          surfaceAt(cut[0], cut[2]),
          cut[2] + Math.sin(a) * 1.2,
          Math.cos(a) * out,
          4 + rand() * 6,
          Math.sin(a) * out,
          1.4 + rand() * 1.2,
        );
      }
    } else if (slam > SLAM_FROM && slam < SLAM_TO) {
      // The slam: the whole length of it, flat on the water, throws up a
      // wall of spray, highest in the middle, flung out to the sides
      s.credit += SLAM_RATE * dt;
      const side = new THREE.Vector3();
      while (s.credit >= 1) {
        s.credit -= 1;
        const along = (rand() - 0.5) * WHALE_LENGTH * 0.95;
        const p = breachBodyPoint(pose, [0, 0, along]);
        const mid = 1 - Math.abs(along) / (WHALE_LENGTH / 2);
        // Out from the spine, across its line of travel
        side.set(-s.plan.dz, 0, s.plan.dx).multiplyScalar(rand() < 0.5 ? -1 : 1);
        const out = 2 + rand() * 5;
        const a = (rand() - 0.5) * 1.2;
        spray.spawn(
          p[0] + side.x * 1.5,
          surfaceAt(p[0], p[2]),
          p[2] + side.z * 1.5,
          (side.x * Math.cos(a) - side.z * Math.sin(a)) * out,
          5 + rand() * 6 + 5 * mid,
          (side.x * Math.sin(a) + side.z * Math.cos(a)) * out,
          2 + rand() * 1.6,
        );
      }
    } else {
      s.credit = 0;
    }
  });

  return (
    <>
      <mesh ref={meshRef} geometry={geometry} material={material} visible={false} />
      <points ref={sprayRef} geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}

/** Where the spine crosses the surface, if it does (y relative to it). */
function waterline(pose: ReturnType<typeof breachPose>): [number, number, number] | null {
  let prev = breachBodyPoint(pose, [0, 0, -WHALE_LENGTH / 2]);
  const N = 24;
  for (let i = 1; i <= N; i++) {
    const p = breachBodyPoint(pose, [0, 0, (i / N - 0.5) * WHALE_LENGTH]);
    if ((prev[1] > 0) !== (p[1] > 0)) {
      const k = prev[1] / (prev[1] - p[1]);
      return [prev[0] + (p[0] - prev[0]) * k, 0, prev[2] + (p[2] - prev[2]) * k];
    }
    prev = p;
  }
  return null;
}
