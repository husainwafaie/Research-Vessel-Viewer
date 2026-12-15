import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { molaPoseAt } from './molaDrift';
import { molaGeometry, molaMaterial } from './molaModel';

/**
 * Sunfish — an ocean sunfish drifting round the ship (routine in
 * molaDrift.ts): cruising a few metres down, finning with its dorsal out
 * of the water, basking on its side at the surface.
 *
 * Seen from both sides of the waterline, like the turtles: from the deck
 * the flopping fin and the basking flank, from below the whole fish. Near
 * the top it rides the swell; deeper down it leaves it behind.
 */

/** Depth over which the fish stops following the swell. */
const SWELL_DEPTH = 3;
/** Fin beats per second at full effort: slow, deliberate sculling. */
const BEAT_RATE = 0.5;

export function Sunfish() {
  const geometry = useMemo(() => molaGeometry(), []);
  const material = useMemo(() => molaMaterial(), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.Mesh>(null);
  const phase = useRef(0);

  useFrame(({ clock }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const p = molaPoseAt(t);
    const [x, y, z] = p.position;
    const follow = Math.max(0, 1 + y / SWELL_DEPTH);
    mesh.position.set(x, y + waveHeight(x, z, t) * follow, z);
    mesh.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');

    const u = material.userData.uniforms;
    phase.current += dt * Math.PI * 2 * BEAT_RATE * (0.4 + 0.6 * p.scull);
    u.uPhase.value = phase.current;
    u.uScull.value = p.scull;
  });

  return <mesh ref={meshRef} geometry={geometry} material={material} />;
}
