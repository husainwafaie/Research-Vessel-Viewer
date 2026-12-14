import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import {
  aircraftAt,
  FIRST_DELAY,
  LIFE,
  nextGap,
  PASS,
  planFlight,
  type Flight,
} from './airlinerPass';
import {
  aircraftGeometry,
  contrailGeometry,
  contrailMaterial,
  createContrailUniforms,
} from './contrailModel';

/**
 * Contrail — every couple of minutes an airliner crosses the sky far off,
 * across wherever the camera is looking, drawing a twin contrail that
 * spreads, merges, drifts downwind and fades (flight in airlinerPass.ts, the
 * ribbons in contrailModel.ts). Two draw calls while one is up. Above
 * water only.
 */

const rand = Math.random;
const AIRCRAFT_SCALE = 1.6; // reads as a speck at 3 km, not a pixel

export function Contrail() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Flights />;
}

function Flights() {
  const uniforms = useMemo(() => createContrailUniforms(), []);
  const trailGeometry = useMemo(() => contrailGeometry(), []);
  const trailMaterial = useMemo(() => contrailMaterial(uniforms), [uniforms]);
  const planeGeometry = useMemo(() => aircraftGeometry(), []);
  const planeMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.4, fog: false }),
    [],
  );
  useEffect(
    () => () => {
      trailGeometry.dispose();
      trailMaterial.dispose();
      planeGeometry.dispose();
      planeMaterial.dispose();
    },
    [trailGeometry, trailMaterial, planeGeometry, planeMaterial],
  );

  const trailRef = useRef<THREE.Mesh>(null);
  const planeRef = useRef<THREE.Mesh>(null);
  const state = useRef<{ flight: Flight | null; start: number; next: number }>({
    flight: null,
    start: 0,
    next: -1,
  });
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock }) => {
    const trail = trailRef.current;
    const plane = planeRef.current;
    if (!trail || !plane) return;
    const t = clock.elapsedTime;
    const s = state.current;
    if (s.next < 0) s.next = t + FIRST_DELAY;
    if (t >= s.next) {
      camera.getWorldDirection(forward);
      s.flight = planFlight(
        [camera.position.x, camera.position.y, camera.position.z],
        [forward.x, forward.y, forward.z],
        rand,
      );
      s.start = t;
      s.next = t + nextGap(rand);
    }
    const tau = t - s.start;
    const f = s.flight;
    trail.visible = !!f && tau < LIFE;
    plane.visible = !!f && tau < PASS;
    if (!f || !trail.visible) return;
    uniforms.uTau.value = tau;
    uniforms.uOrigin.value.set(...f.origin);
    uniforms.uDir.value.set(...f.dir);
    if (plane.visible) {
      const p = aircraftAt(f, tau);
      plane.position.set(...p);
      plane.lookAt(p[0] + f.dir[0], p[1], p[2] + f.dir[2]);
    }
  });

  return (
    <>
      <mesh
        ref={trailRef}
        geometry={trailGeometry}
        material={trailMaterial}
        frustumCulled={false}
        visible={false}
      />
      <mesh
        ref={planeRef}
        geometry={planeGeometry}
        material={planeMaterial}
        scale={AIRCRAFT_SCALE}
        frustumCulled={false}
        visible={false}
      />
    </>
  );
}
