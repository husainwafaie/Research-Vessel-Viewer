import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { createInkMaterial, InkPool } from './inkCloud';
import {
  anchorFor,
  COOLDOWN,
  crawlAt,
  HOME,
  JET_TIME,
  jetAt,
  planJet,
  spooked,
  type Jet,
  type Vec2,
} from './octopusLife';
import { createOctopusUniforms, octopusGeometry, octopusMaterial } from './octopusModel';

/**
 * Octopus — an octopus on the floor in front of the dive tour's seafloor
 * stop (behaviour in octopusLife.ts, arms and skin in octopusModel.ts).
 *
 * Left alone it creeps about its patch, arms splayed and curling, its skin
 * shifting between mottles. Bring the camera within a few metres and it
 * blanches, squirts a cloud of ink and jets away mantle-first, arms
 * streamlined and flushed alarm red, then settles a few metres off and
 * fades back to camouflage. The ink hangs and spreads in the water,
 * thinning over several seconds. Underwater only.
 */

const BODY_LIFT = 0.2; // the web sits this far above the sand
const INK_POOL = 260;
const INK_LIFE = 9;
const rand = Math.random;

export function Octopus() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Animal />;
}

function Animal() {
  const uniforms = useMemo(() => createOctopusUniforms(), []);
  const geometry = useMemo(() => octopusGeometry(), []);
  const material = useMemo(() => octopusMaterial(uniforms), [uniforms]);
  const ink = useMemo(() => new InkPool(INK_POOL, INK_LIFE), []);
  const inkMaterial = useMemo(() => createInkMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      ink.dispose();
      inkMaterial.dispose();
    },
    [geometry, material, ink, inkMaterial],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const state = useRef<{
    anchor: Vec2;
    jet: Jet | null;
    jetT: number;
    cooldown: number;
    yaw: number;
  }>({ anchor: HOME, jet: null, jetT: 0, cooldown: 2, yaw: 0 });
  const tmp = useMemo(
    () => ({
      Y: new THREE.Vector3(0, 1, 0),
      up: new THREE.Vector3(),
      qYaw: new THREE.Quaternion(),
      qTilt: new THREE.Quaternion(),
    }),
    [],
  );

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const s = state.current;
    uniforms.uTime.value = t;

    let position: [number, number, number];
    let targetYaw: number;
    let streamline = 0;
    let velocity: [number, number, number] | null = null;

    if (s.jet) {
      s.jetT += dt;
      const p = jetAt(s.jet, s.jetT / JET_TIME);
      position = p.position;
      streamline = p.streamline;
      velocity = p.velocity;
      targetYaw = Math.atan2(
        -(s.jet.to[0] - s.jet.from[0]),
        -(s.jet.to[1] - s.jet.from[1]),
      );
      // Ink pours out over the first moments of the burst
      if (s.jetT < 0.5) for (let k = 0; k < 9; k++) ink.spawn(position, rand);
      if (p.done) {
        s.anchor = anchorFor(s.jet.to, t);
        s.jet = null;
        s.cooldown = COOLDOWN;
      }
    } else {
      const c = crawlAt(s.anchor, t);
      position = c.position;
      targetYaw = c.yaw;
      s.cooldown -= dt;
      const cam: [number, number, number] = [
        camera.position.x,
        camera.position.y,
        camera.position.z,
      ];
      if (s.cooldown <= 0 && spooked(position, cam)) {
        s.jet = planJet([position[0], position[2]], cam, rand);
        s.jetT = 0;
        uniforms.uBlanch.value = 1;
      }
    }

    // Turn toward the heading, never snapping
    let dy = (targetYaw - s.yaw) % (Math.PI * 2);
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    s.yaw += dy * Math.min(1, dt * (s.jet ? 8 : 1.5));

    // Mantle leads in a jet: tip the body's up toward the direction of travel
    tmp.up.set(0, 1, 0);
    if (velocity) tmp.up.lerp(tmp.up.clone().set(...velocity), streamline).normalize();
    tmp.qYaw.setFromAxisAngle(tmp.Y, s.yaw);
    tmp.qTilt.setFromUnitVectors(tmp.Y, tmp.up);
    mesh.quaternion.copy(tmp.qTilt).multiply(tmp.qYaw);
    mesh.position.set(position[0], position[1] + BODY_LIFT, position[2]);
    uniforms.uStreamline.value = streamline;

    // Colour: blanch fades fast, the alarm flush holds through the jet
    uniforms.uBlanch.value = Math.max(0, uniforms.uBlanch.value - dt * 1.4);
    const flushTarget = s.jet ? 1 : 0;
    uniforms.uFlush.value +=
      (flushTarget - uniforms.uFlush.value) * Math.min(1, dt * (s.jet ? 3 : 0.3));

    inkMaterial.uniforms.uScale.value = gl.domElement.height / 2;
    ink.step(dt);
  });

  return (
    <>
      <mesh ref={meshRef} geometry={geometry} material={material} frustumCulled={false} />
      <points geometry={ink.geometry} material={inkMaterial} frustumCulled={false} />
    </>
  );
}
