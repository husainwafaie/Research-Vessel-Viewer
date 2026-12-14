import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { DRONE_SCALE, droneAt } from './droneMission';
import { vesselMotionAt } from './seaKeeping';

/**
 * SurveyDrone — the ship's quadcopter flying an aerial photo survey from
 * the helideck and back (mission in droneMission.ts).
 *
 * A dark carbon frame with four motors, a camera gimbal slung underneath
 * and landing skids. Rotor blades turn at the mission's rotor speed and
 * blur into faint discs at speed. Aviation lights run while it's powered:
 * red to port, green to starboard, and a white anti-collision strobe that
 * double-flashes, bright enough to bloom, so the drone can be picked out
 * against the sky from across the water.
 *
 * In the air it tilts into its acceleration and against its drag, as a
 * multirotor must to move at all; parked, it rolls with the deck. A
 * surface sight: hidden underwater.
 */

const ARM = 0.6; // centre to motor
const ROTOR_RADIUS = 0.3;
/** Rotor speed at flying speed, rad/s (visual: fast enough to read as a blur). */
const ROTOR_SPIN = 70;
/** How far it leans per m/s² of acceleration, and per m/s of airspeed. */
const ACCEL_TILT = 0.06;
const DRAG_TILT = 0.018;
const MAX_TILT = 0.45;

const FRAME = '#26292d';
const ACCENT = '#e8792b';

export function SurveyDrone() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Drone />;
}

function Drone() {
  const groupRef = useRef<THREE.Group>(null);
  const rotorRefs = useRef<(THREE.Group | null)[]>([]);
  const strobeRef = useRef<THREE.MeshBasicMaterial>(null);
  const navRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const parts = useMemo(() => {
    const frame = new THREE.MeshStandardMaterial({
      color: FRAME,
      roughness: 0.45,
      metalness: 0.3,
    });
    const accent = new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.5 });
    const blade = new THREE.MeshStandardMaterial({ color: '#16181a', roughness: 0.6 });
    // One shared blur disc, faded in with rotor speed
    const discMaterial = new THREE.MeshBasicMaterial({
      color: '#1a1c1f',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return {
      frame,
      accent,
      blade,
      discMaterial,
      body: new THREE.BoxGeometry(0.42, 0.14, 0.32),
      shell: new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(
        1,
        0.45,
        1.2,
      ),
      arm: new THREE.BoxGeometry(ARM, 0.04, 0.05).translate(ARM / 2, 0, 0),
      motor: new THREE.CylinderGeometry(0.05, 0.055, 0.08, 12),
      blades: new THREE.BoxGeometry(ROTOR_RADIUS * 2, 0.008, 0.045),
      disc: new THREE.CircleGeometry(ROTOR_RADIUS, 24).rotateX(-Math.PI / 2),
      leg: new THREE.CylinderGeometry(0.012, 0.012, 0.26, 6),
      skid: new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6).rotateX(Math.PI / 2),
      gimbal: new THREE.SphereGeometry(0.075, 14, 10),
      lens: new THREE.CircleGeometry(0.035, 12),
      light: new THREE.SphereGeometry(0.03, 8, 6),
    };
  }, []);
  useEffect(
    () => () =>
      Object.values(parts).forEach((p) =>
        (p as THREE.BufferGeometry | THREE.Material).dispose(),
      ),
    [parts],
  );

  const sim = useMemo(
    () => ({
      spin: 0,
      up: new THREE.Vector3(),
      shipUp: new THREE.Vector3(),
      qYaw: new THREE.Quaternion(),
      qTilt: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      Y: new THREE.Vector3(0, 1, 0),
    }),
    [],
  );

  useFrame(({ clock }, rawDelta) => {
    const group = groupRef.current;
    if (!group) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const d = droneAt(t);
    group.position.set(...d.position);

    // Velocity and acceleration from the mission, for the lean
    const h = 0.05;
    const a = droneAt(t - h).position;
    const b = droneAt(t + h).position;
    const vx = (b[0] - a[0]) / (2 * h);
    const vz = (b[2] - a[2]) / (2 * h);
    const ax = (b[0] - 2 * d.position[0] + a[0]) / (h * h);
    const az = (b[2] - 2 * d.position[2] + a[2]) / (h * h);
    let tx = ax * ACCEL_TILT + vx * DRAG_TILT;
    let tz = az * ACCEL_TILT + vz * DRAG_TILT;
    const tilt = Math.hypot(tx, tz);
    if (tilt > MAX_TILT) {
      tx *= MAX_TILT / tilt;
      tz *= MAX_TILT / tilt;
    }
    sim.up.set(tx, 1, tz).normalize();
    // On the deck: the deck's own up
    if (d.onShip > 0) {
      const { pitch, roll } = vesselMotionAt(t);
      sim.shipUp.set(0, 1, 0).applyEuler(sim.euler.set(pitch, 0, roll));
      sim.up.lerp(sim.shipUp, d.onShip).normalize();
    }
    sim.qYaw.setFromAxisAngle(sim.Y, d.yaw);
    sim.qTilt.setFromUnitVectors(sim.Y, sim.up);
    group.quaternion.copy(sim.qTilt).multiply(sim.qYaw);

    // Rotors: turning blades, blurring to a disc at speed
    sim.spin += dt * ROTOR_SPIN * d.rotor;
    rotorRefs.current.forEach((r, i) => {
      if (r) r.rotation.y = sim.spin * (i % 2 === 0 ? 1 : -1) + i;
    });
    parts.discMaterial.opacity = 0.18 * THREE.MathUtils.smoothstep(d.rotor, 0.5, 1);

    // Lights: on while powered; the strobe double-flashes every 1.3 s
    const powered = d.rotor > 0.02 || d.phase === 'spin-up';
    const c = t % 1.3;
    const flash = powered && (c < 0.06 || (c > 0.18 && c < 0.24));
    if (strobeRef.current) strobeRef.current.color.setScalar(flash ? 30 : 0.05);
    navRefs.current.forEach((m, i) => {
      if (!m) return;
      const base = i === 0 ? [6, 0.2, 0.2] : [0.2, 6, 0.6];
      const k = powered ? 1 : 0.02;
      m.color.setRGB(base[0] * k, base[1] * k, base[2] * k);
    });
  });

  // Motors on the diagonals; front pair (toward −Z) accented
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx, sz] as const));
  const k = ARM / Math.SQRT2;
  return (
    <group ref={groupRef} scale={DRONE_SCALE}>
      <mesh geometry={parts.body} material={parts.frame} castShadow />
      <mesh geometry={parts.shell} material={parts.frame} position={[0, 0.07, 0]} />
      {corners.map(([sx, sz], i) => (
        <group key={i}>
          <mesh
            geometry={parts.arm}
            material={sz < 0 ? parts.accent : parts.frame}
            rotation={[0, -Math.atan2(sz, sx), 0]}
          />
          <group position={[sx * k, 0.05, sz * k]}>
            <mesh geometry={parts.motor} material={parts.frame} />
            <group ref={(r) => (rotorRefs.current[i] = r)} position={[0, 0.05, 0]}>
              <mesh geometry={parts.blades} material={parts.blade} />
            </group>
            <mesh
              geometry={parts.disc}
              material={parts.discMaterial}
              position={[0, 0.05, 0]}
            />
          </group>
        </group>
      ))}
      {/* Landing gear: two legs a side into a skid */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh
            key={`${sx}${sz}`}
            geometry={parts.leg}
            material={parts.frame}
            position={[sx * 0.15, -0.18, sz * 0.12]}
            rotation={[0, 0, sx * 0.3]}
          />
        )),
      )}
      {[-1, 1].map((sx) => (
        <mesh
          key={sx}
          geometry={parts.skid}
          material={parts.frame}
          position={[sx * 0.19, -0.31, 0]}
        />
      ))}
      {/* Survey camera on its gimbal, looking down and ahead */}
      <mesh geometry={parts.gimbal} material={parts.frame} position={[0, -0.13, -0.08]} />
      <mesh
        geometry={parts.lens}
        position={[0, -0.16, -0.14]}
        rotation={[Math.PI * 0.62, 0, 0]}
      >
        <meshStandardMaterial color="#0b1a2a" roughness={0.1} metalness={0.8} />
      </mesh>
      {/* Aviation lights: port red, starboard green, white strobe on top */}
      {[-1, 1].map((side, i) => (
        <mesh key={side} geometry={parts.light} position={[side * k, 0.0, -k]}>
          <meshBasicMaterial ref={(m) => (navRefs.current[i] = m)} toneMapped={false} />
        </mesh>
      ))}
      <mesh geometry={parts.light} position={[0, 0.13, 0.05]}>
        <meshBasicMaterial ref={strobeRef} toneMapped={false} />
      </mesh>
    </group>
  );
}
