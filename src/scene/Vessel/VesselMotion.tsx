import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { vesselMotionAt } from './seaKeeping';

/**
 * VesselMotion — applies sea-keeping motion to everything that belongs to
 * the ship (hull model and its hotspot markers), so they move as one body.
 *
 * The group origin is midship at the waterline, which is roughly the centre
 * of flotation — the point a real hull pitches and rolls about.
 */
export function VesselMotion({ children }: { children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const group = groupRef.current;
    if (!group) return;
    const { heave, pitch, roll } = vesselMotionAt(clock.getElapsedTime());
    group.position.y = heave;
    group.rotation.x = pitch;
    group.rotation.z = roll;
  });

  return <group ref={groupRef}>{children}</group>;
}
