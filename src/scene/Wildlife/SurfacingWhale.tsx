import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { whaleGeometry, whaleMaterial, whaleUniforms } from '@scene/Underwater/whaleModel';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import {
  BLOW_TIMES,
  BLOWHOLE,
  bodyPoint,
  DURATION,
  FIRST_DELAY,
  nextGap,
  planSurfacing,
  surfacingPose,
  type Surfacing,
} from './whaleSurfacing';

/**
 * SurfacingWhale — now and then, a humpback surfaces within sight of the
 * ship, blows twice and dives, flukes up (sequence in whaleSurfacing.ts).
 *
 * The blow is a bushy column of mist from the blowhole, rising ~5 m and
 * hanging there as it drifts downwind. The same humpback model and stroke
 * as the underwater passes; this is its life at the surface, so it is
 * hidden (and any surfacing dropped) once the camera goes under. Vessel
 * operations hold surfacings while they run, as they do the passes.
 */

const MIST_POOL = 700;
const MIST_SIZE = 1.3;
/** Seconds of exhalation per blow, and mist puffs per second during it. */
const BLOW_LENGTH = 0.9;
const BLOW_RATE = 330;
/** Mist rises fast and hangs: gravity on a light droplet cloud. */
const MIST_FALL = 3.2;
/** Drift of the blow on the breeze, m/s. */
const WIND = new THREE.Vector3(1.1, 0, 0.6);
/** Depth over which the animal stops riding the swell. */
const SWELL_DEPTH = 4;

const rand = Math.random;

export function SurfacingWhale() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const geometry = useMemo(() => whaleGeometry(), []);
  const material = useMemo(() => whaleMaterial(), []);
  const mist = useMemo(() => new SprayPool(MIST_POOL), []);
  const mistMaterial = useMemo(() => createSprayMaterial(MIST_SIZE), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      mist.dispose();
      mistMaterial.dispose();
    },
    [geometry, material, mist, mistMaterial],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const mistRef = useRef<THREE.Points>(null);
  const state = useRef<{ plan: Surfacing | null; t: number; wait: number; credit: number }>({
    plan: null,
    t: 0,
    wait: FIRST_DELAY,
    credit: 0,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  // Back at the surface, or an operation starting: a fresh wait
  useEffect(() => {
    state.current = { plan: null, t: 0, wait: FIRST_DELAY, credit: 0 };
  }, [isUnderwater, operation]);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    const points = mistRef.current;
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
    updateSprayScale(mistMaterial, gl.domElement);
    mist.step(dt, MIST_FALL, 0.42, surfaceAt);

    const s = state.current;
    if (!s.plan) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.plan = planSurfacing(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.credit = 0;
    }

    s.t += dt;
    if (s.t >= DURATION) {
      s.plan = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    // A lazier stroke than underwater cruising
    whaleUniforms.uSwimTime.value += dt * 0.6;

    const pose = surfacingPose(s.plan, s.t);
    const [x, y, z] = pose.position;
    const swell = surfaceAt(x, z) * Math.max(0, Math.min(1, 1 + y / SWELL_DEPTH));
    mesh.visible = true;
    mesh.position.set(x, y + swell, z);
    mesh.rotation.set(pose.pitch, pose.heading, 0, 'YXZ');

    // Blow: a burst of mist out of the blowhole, spreading as it rises
    const blowing = BLOW_TIMES.some((b) => s.t >= b && s.t < b + BLOW_LENGTH);
    if (!blowing) return;
    s.credit += BLOW_RATE * dt;
    const [bx, by, bz] = bodyPoint(pose, BLOWHOLE);
    while (s.credit >= 1) {
      s.credit -= 1;
      const a = rand() * Math.PI * 2;
      const spread = rand() * 1.4; // a humpback's blow is bushy, not a jet
      mist.spawn(
        bx,
        by + swell,
        bz,
        Math.cos(a) * spread + WIND.x,
        5 + rand() * 2.2,
        Math.sin(a) * spread + WIND.z,
        2.2 + rand() * 1.4,
      );
    }
  });

  return (
    <>
      <mesh ref={meshRef} geometry={geometry} material={material} visible={false} />
      <points ref={mistRef} geometry={mist.geometry} material={mistMaterial} frustumCulled={false} />
    </>
  );
}
