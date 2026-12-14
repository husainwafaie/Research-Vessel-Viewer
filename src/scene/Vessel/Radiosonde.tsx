import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BOX, LAUNCHER, launchAt } from './balloonLaunch';

/**
 * Radiosonde — the automatic weather-balloon launcher on the aft deck and
 * the balloons it sends up (timeline in balloonLaunch.ts).
 *
 * Two parts, because they live in different frames:
 *
 *   BalloonLauncher  the launcher itself: a white cabinet with a two-leaf
 *                    roof hatch and a GPS mast. Mounted inside VesselMotion,
 *                    so it rides the ship like the rest of the deck.
 *   WeatherBalloon   the balloon, its line and the radiosonde, in world
 *                    space: it rides the ship only until it is let go.
 */

const CABINET = '#e4e6e2';
const TRIM = '#3d6f9e';

export function BalloonLauncher() {
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const [w, h, d] = BOX;

  useFrame(({ clock }) => {
    const { hatch } = launchAt(clock.elapsedTime);
    // Each leaf swings up and out about its outer edge
    const a = hatch * 1.95;
    if (left.current) left.current.rotation.z = a;
    if (right.current) right.current.rotation.z = -a;
  });

  return (
    <group position={LAUNCHER}>
      {/* The cabinet */}
      <mesh position={[0, h / 2, 0]}>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={CABINET} roughness={0.6} />
      </mesh>
      {/* A painted band round it, as on the real units */}
      <mesh position={[0, h * 0.72, 0]}>
        <boxGeometry args={[w + 0.02, 0.22, d + 0.02]} />
        <meshStandardMaterial color={TRIM} roughness={0.5} />
      </mesh>
      {/* The dark well under the hatch */}
      <mesh position={[0, h + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w - 0.2, d - 0.2]} />
        <meshStandardMaterial color="#20242a" roughness={0.9} />
      </mesh>
      {/* Hatch leaves, hinged at the outer edges */}
      <group ref={left} position={[-w / 2, h, 0]}>
        <mesh position={[w / 4, 0.04, 0]}>
          <boxGeometry args={[w / 2, 0.08, d]} />
          <meshStandardMaterial color={CABINET} roughness={0.55} />
        </mesh>
      </group>
      <group ref={right} position={[w / 2, h, 0]}>
        <mesh position={[-w / 4, 0.04, 0]}>
          <boxGeometry args={[w / 2, 0.08, d]} />
          <meshStandardMaterial color={CABINET} roughness={0.55} />
        </mesh>
      </group>
      {/* GPS / telemetry mast for the sonde's downlink */}
      <mesh position={[w / 2 - 0.15, h + 0.6, -d / 2 + 0.15]}>
        <cylinderGeometry args={[0.03, 0.03, 1.2, 6]} />
        <meshStandardMaterial color="#9aa0a6" roughness={0.5} />
      </mesh>
      <mesh position={[w / 2 - 0.15, h + 1.25, -d / 2 + 0.15]}>
        <sphereGeometry args={[0.1, 10, 8]} />
        <meshStandardMaterial color="#f2f2ee" roughness={0.4} />
      </mesh>
    </group>
  );
}

export function WeatherBalloon() {
  const balloonRef = useRef<THREE.Group>(null);
  const sondeRef = useRef<THREE.Mesh>(null);
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const m = new THREE.LineBasicMaterial({
      color: '#e8e8e2',
      transparent: true,
      opacity: 0.75,
    });
    const l = new THREE.Line(g, m);
    l.frustumCulled = false;
    return l;
  }, []);
  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [line],
  );

  useFrame(({ clock }) => {
    const balloon = balloonRef.current;
    const sonde = sondeRef.current;
    if (!balloon || !sonde) return;
    const s = launchAt(clock.elapsedTime);
    const show = s.diameter > 0;
    balloon.visible = show;
    sonde.visible = show;
    line.visible = show;
    if (!show) return;
    balloon.position.set(...s.balloon);
    balloon.scale.setScalar(s.diameter);
    sonde.position.set(...s.sonde);
    const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, s.balloon[0], s.balloon[1] - s.diameter * 0.55, s.balloon[2]);
    pos.setXYZ(1, ...s.sonde);
    pos.needsUpdate = true;
  });

  return (
    <>
      {/* Unit-diameter balloon: a slightly tall sphere with a neck below */}
      <group ref={balloonRef} visible={false}>
        <mesh scale={[0.5, 0.56, 0.5]}>
          <sphereGeometry args={[1, 24, 18]} />
          <meshStandardMaterial
            color="#f4f1e8"
            roughness={0.35}
            transparent
            opacity={0.94}
          />
        </mesh>
        <mesh position={[0, -0.6, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.08, 0.16, 10]} />
          <meshStandardMaterial color="#e6e1d4" roughness={0.5} />
        </mesh>
      </group>
      <primitive object={line} />
      {/* The radiosonde: a white foam box (a little larger than life) */}
      <mesh ref={sondeRef} visible={false}>
        <boxGeometry args={[0.35, 0.45, 0.3]} />
        <meshStandardMaterial color="#f5f5f0" roughness={0.7} />
      </mesh>
    </>
  );
}
