import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { waveHeight } from '@scene/Environment/oceanWaves';

/**
 * WaterlineBob — a camera parked at the sea surface floats on it.
 *
 * A dome-port camera resting on the water rises and falls with the swell,
 * but not fully: its housing has inertia and some of the wave still washes
 * over the dome. So the camera follows BOB_FOLLOW of the local wave height,
 * and the remainder moves the meniscus across the lens (see waterlineLens).
 *
 * Fades in only while the camera rests near y = 0 above the surface (not
 * during transitions, not underwater, where CameraDrift takes over), and
 * uses CameraDrift's two-phase trick so the offset never enters the
 * OrbitControls state: removed before the controls update (priority −2),
 * re-applied after them (priority 0).
 */

/** Fraction of the wave height the floating camera rides. */
const BOB_FOLLOW = 0.6;
const NEAR_SURFACE = 1.0; // full effect within this height of mean sea level
const FADE_OUT = 2.5; // none beyond this
const EASE_SPEED = 1.2; // per second

export function WaterlineBob() {
  const offset = useRef(0);
  const strength = useRef(0);

  useFrame(({ camera }) => {
    camera.position.y -= offset.current;
  }, -2);

  useFrame(({ camera, clock }, delta) => {
    const { isSubmerged, isTransitioning } = useSceneStore.getState();
    const baseY = camera.position.y; // offset already removed
    const target =
      isSubmerged || isTransitioning
        ? 0
        : 1 - THREE.MathUtils.smoothstep(Math.abs(baseY), NEAR_SURFACE, FADE_OUT);
    strength.current += (target - strength.current) * Math.min(1, EASE_SPEED * delta);

    const t = clock.elapsedTime;
    offset.current =
      strength.current > 1e-3
        ? strength.current * BOB_FOLLOW * waveHeight(camera.position.x, camera.position.z, t)
        : 0;
    camera.position.y += offset.current;
  }, 0);

  return null;
}
