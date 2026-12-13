import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { getSeaScales, waveHeight } from '@scene/Environment/oceanWaves';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import {
  createPod,
  GRAVITY,
  memberTrack,
  porpoiseAt,
  seaLeapFactor,
  SWIM_SPEED,
} from './dolphinSwim';
import { dolphinGeometry, dolphinMaterial } from './dolphinModel';

/**
 * DolphinPod — a pod circling the ship, porpoising as it goes.
 *
 * Motion comes from dolphinSwim.ts (loop, formation, leaps); this draws the
 * pod as one InstancedMesh and throws a splash wherever an animal breaks
 * the surface, harder for a faster exit or entry. Near the surface the
 * animals ride the swell; deeper down they leave it behind.
 *
 * Seen from both sides of the waterline: above water only the leaps show
 * (the sea hides the rest), below it the whole swim, fluke strokes and
 * all, with the animals vanishing through the ceiling as they leap.
 * Low render quality swims a smaller pod.
 */

const POD_SIZE = { high: 7, low: 4 } as const;
const SPLASH_POOL = 700;
const DROPLET_SIZE = 0.3;
/** Fluke beats per second at full stroke. */
const STROKE_RATE = 2.2;
/** Depth over which an animal stops following the swell (below → none). */
const SWELL_DEPTH = 4;

export function DolphinPod() {
  const quality = useUIStore((s) => s.quality);
  // key: a clean remount when the pod size changes
  return <Pod key={quality} count={POD_SIZE[quality]} />;
}

function Pod({ count }: { count: number }) {
  const pod = useMemo(() => createPod(count), [count]);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const splashRef = useRef<THREE.Points>(null);

  const geometry = useMemo(() => {
    const g = dolphinGeometry();
    g.setAttribute('aSwim', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2));
    return g;
  }, [count]);
  const material = useMemo(() => dolphinMaterial(), []);
  const spray = useMemo(() => new SprayPool(SPLASH_POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(DROPLET_SIZE), []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      spray.dispose();
      sprayMaterial.dispose();
    },
    [geometry, material, spray, sprayMaterial],
  );

  const sim = useMemo(
    () => ({
      phase: new Float32Array(count),
      stroke: new Float32Array(count).fill(1),
      // null until the first frame, so nothing splashes on mount
      airborne: new Array<boolean | null>(count).fill(null),
      dummy: new THREE.Object3D(),
    }),
    [count],
  );

  useFrame(({ clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    const splash = splashRef.current;
    if (!mesh || !splash) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const factor = seaLeapFactor(getSeaScales().amplitude);
    const swim = geometry.getAttribute('aSwim') as THREE.InstancedBufferAttribute;
    const { phase, stroke, airborne, dummy } = sim;

    pod.forEach((m, i) => {
      const track = memberTrack(m, t);
      const p = porpoiseAt(m, t, factor);
      const surface = waveHeight(track.x, track.z, t);
      const follow = p.y >= 0 ? 1 : Math.max(0, 1 + p.y / SWELL_DEPTH);

      dummy.position.set(track.x, surface * follow + p.y, track.z);
      // Heading along the loop; nose up or down with the climb
      dummy.rotation.set(Math.atan2(p.vy, SWIM_SPEED), Math.atan2(-track.dx, -track.dz), 0, 'YXZ');
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Tail beats in the water, holds still in the air
      stroke[i] += ((p.airborne ? 0 : 1) - stroke[i]) * Math.min(1, dt * 6);
      phase[i] += dt * Math.PI * 2 * STROKE_RATE * (0.4 + 0.6 * stroke[i]);
      swim.setXY(i, phase[i], stroke[i]);

      // Breaking the surface, either way: a splash scaled by the speed
      const was = airborne[i];
      airborne[i] = p.airborne;
      if (was === null || was === p.airborne) return;
      const strength = Math.min(1.5, Math.abs(p.vy) / 5);
      const droplets = Math.round(24 + 40 * strength);
      for (let k = 0; k < droplets; k++) {
        const a = Math.random() * Math.PI * 2;
        const out = 0.4 + Math.random() * 1.8;
        spray.spawn(
          track.x,
          surface,
          track.z,
          Math.cos(a) * out + track.dx * SWIM_SPEED * 0.25,
          (1.5 + Math.random() * 3) * strength,
          Math.sin(a) * out + track.dz * SWIM_SPEED * 0.25,
          0.6 + Math.random() * 0.8,
        );
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    swim.needsUpdate = true;

    // Splashes are thrown into the air: nothing to see from below
    const submerged = useSceneStore.getState().isSubmerged;
    splash.visible = !submerged;
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, GRAVITY, 0.65, (x, z) => waveHeight(x, z, t));
  });

  return (
    <>
      {/* Bounds are the model's, not the pod's: never cull */}
      <instancedMesh ref={meshRef} args={[geometry, material, count]} frustumCulled={false} />
      <points ref={splashRef} geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}
