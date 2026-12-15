import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { helicopterAt } from './helicopterFlight';
import {
  MAIN_ROTOR,
  TAIL_ROTOR,
  discMaterial,
  helicopterBody,
  helicopterMaterial,
  mainRotor,
  rotorDisc,
  tailRotor,
} from './helicopterModel';

/**
 * Helicopter — a crew-change helicopter that flies in from the haze, lands
 * on the helideck, sits with its rotors running and flies off again, every
 * other drone mission (flight in helicopterFlight.ts, aircraft in
 * helicopterModel.ts). It shares the deck with the survey drone by only
 * coming while the drone is out over its survey box. Above water only.
 */

/** Rotor speeds, rad/s: slower than real, so the blades read as turning
 *  rather than strobing at screen frame rates. */
const MAIN_SPIN = 26;
const TAIL_SPIN = 47;

export function Helicopter() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Aircraft />;
}

function Aircraft() {
  const parts = useMemo(
    () => ({
      body: helicopterBody(),
      rotor: mainRotor(),
      disc: rotorDisc(),
      tail: tailRotor(),
      material: helicopterMaterial(),
      discMaterial: discMaterial(),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const p of Object.values(parts)) p.dispose();
    },
    [parts],
  );

  const groupRef = useRef<THREE.Group>(null);
  const rotorRef = useRef<THREE.Group>(null);
  const tailRef = useRef<THREE.Group>(null);
  const sim = useMemo(
    () => ({
      ship: new THREE.Quaternion(),
      air: new THREE.Quaternion(),
      euler: new THREE.Euler(),
    }),
    [],
  );

  useFrame(({ clock }, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const h = helicopterAt(clock.elapsedTime);
    group.visible = h.visible;
    if (!h.visible) return;
    group.position.set(...h.position);
    sim.ship.setFromEuler(sim.euler.set(h.shipPitch, 0, h.shipRoll, 'XYZ'));
    sim.air.setFromEuler(sim.euler.set(h.pitch, h.yaw, h.roll, 'YXZ'));
    group.quaternion.copy(sim.ship).multiply(sim.air);
    const dt = Math.min(delta, 0.1);
    if (rotorRef.current) rotorRef.current.rotation.y += MAIN_SPIN * dt;
    if (tailRef.current) tailRef.current.rotation.x += TAIL_SPIN * dt;
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh geometry={parts.body} material={parts.material} castShadow />
      <group position={MAIN_ROTOR}>
        <group ref={rotorRef}>
          <mesh geometry={parts.rotor} material={parts.material} />
        </group>
        <mesh geometry={parts.disc} material={parts.discMaterial} position={[0, 0.02, 0]} />
      </group>
      <group position={TAIL_ROTOR} ref={tailRef}>
        <mesh geometry={parts.tail} material={parts.material} />
      </group>
    </group>
  );
}
