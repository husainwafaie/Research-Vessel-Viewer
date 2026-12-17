import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { alarmStep, cloudsAt, loopAt, retreatStep, type Vec3 } from './cuttleDisplay';
import { createCuttleUniforms, cuttlefishGeometry, cuttlefishMaterial } from './cuttlefishModel';

/**
 * Cuttlefish — a cuttlefish hovering over the sand near the dive tour's
 * seafloor stop (behaviour in cuttleDisplay.ts, body and skin in
 * cuttlefishModel.ts). It patrols a slow loop with its fin skirt rippling,
 * now and then rolling "passing clouds" over its back; come close and it
 * blanches, flashes eye-spots, raises its arms and backs away from you,
 * facing you as it goes. Underwater only.
 */

/** Fin ripple, radians a second, calm and alarmed. */
const FIN_RATE = 5;
const FIN_RATE_ALARM = 14;
/** Turns to face the camera while alarmed, at this rate. */
const TURN = 2.5;

export function Cuttlefish() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Animal />;
}

function Animal() {
  const uniforms = useMemo(() => createCuttleUniforms(), []);
  const geometry = useMemo(() => cuttlefishGeometry(), []);
  const material = useMemo(() => cuttlefishMaterial(uniforms), [uniforms]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const ref = useRef<THREE.Mesh>(null);
  const state = useRef({ offset: [0, 0, 0] as Vec3, alarm: 0, heading: null as number | null });

  useFrame(({ clock, camera }, rawDelta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const s = state.current;
    const cam = camera.position.toArray();

    const loop = loopAt(t);
    const here: Vec3 = [
      loop.position[0] + s.offset[0],
      loop.position[1] + s.offset[1],
      loop.position[2] + s.offset[2],
    ];
    const d = camera.position.distanceTo(new THREE.Vector3(...here));
    s.alarm = alarmStep(s.alarm, d, dt);
    s.offset = retreatStep(s.offset, t, cam, s.alarm, dt);

    // Face along its loop, or toward the camera while alarmed
    const toCam = Math.atan2(-(cam[0] - here[0]), -(cam[2] - here[2]));
    const want = s.alarm > 0.3 ? toCam : loop.heading;
    if (s.heading === null) s.heading = want;
    let dh = want - s.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    s.heading += dh * (1 - Math.exp(-TURN * dt));

    mesh.position.set(
      loop.position[0] + s.offset[0],
      loop.position[1] + s.offset[1],
      loop.position[2] + s.offset[2],
    );
    mesh.rotation.set(0, s.heading, 0);

    uniforms.uTime.value = t;
    uniforms.uFinRate.value += dt * (FIN_RATE + (FIN_RATE_ALARM - FIN_RATE) * s.alarm);
    uniforms.uClouds.value = cloudsAt(t);
    uniforms.uAlarm.value = THREE.MathUtils.smootherstep(s.alarm, 0, 1);
  });

  return <mesh ref={ref} geometry={geometry} material={material} />;
}
