import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { vesselMotionAt } from './seaKeeping';
import { hullOutline, riseSpeedBetween, RISE_DT } from './hullWaterplane';
import { createSprayMaterial, SprayPool, updateSprayScale } from './sprayMaterial';

/**
 * HullSpray — droplets thrown up where the swell slams into the hull.
 *
 * The ship holds station, so it makes no bow wave of its own; spray comes
 * from the sea running into it. Emitters ring the waterplane outline, each
 * measuring how fast the water is climbing the plating (relative to the
 * heaving, pitching hull). Above a threshold it launches droplets — outward
 * and upward, faster for harder slams — which fly ballistically and die as
 * they fall back below the surface. Emission is driven entirely by the
 * shared wave field, so spray appears on the windward side, at the moments
 * the visible swell hits.
 *
 * World space, outside VesselMotion. A fixed ring-buffer pool (SprayPool).
 * Hidden underwater. Low render quality halves emitters and pool: every
 * emitter samples the wave field several times a frame, and every live
 * droplet once more.
 */

const POOL = 700;
const EMITTERS = 56;
const THRESHOLD = 0.3; // m/s of rise before water breaks into spray
const RATE = 180; // droplets per second per emitter per m/s above threshold
const GRAVITY = 9.8;
const DROPLET_SIZE = 0.9; // world units — a puff of droplets, not one drop

export function HullSpray() {
  const quality = useUIStore((s) => s.quality);
  const scale = quality === 'low' ? 0.5 : 1;
  // key forces a clean remount when quality changes the buffer sizes
  return <SprayField key={quality} pool={POOL * scale} emitterCount={EMITTERS * scale} />;
}

function SprayField({ pool, emitterCount }: { pool: number; emitterCount: number }) {
  const pointsRef = useRef<THREE.Points>(null);
  const emitters = useMemo(() => hullOutline(emitterCount), [emitterCount]);
  const credit = useMemo(() => new Float32Array(emitterCount), [emitterCount]);
  const spray = useMemo(() => new SprayPool(pool), [pool]);
  const material = useMemo(() => createSprayMaterial(DROPLET_SIZE), []);

  useEffect(
    () => () => {
      spray.dispose();
      material.dispose();
    },
    [spray, material],
  );

  useFrame(({ clock, gl }, rawDelta) => {
    const points = pointsRef.current;
    if (!points) return;
    const submerged = useSceneStore.getState().isSubmerged;
    points.visible = !submerged;
    if (submerged) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    updateSprayScale(material, gl.domElement);

    // Spawn where the sea is climbing the hull fastest
    const before = vesselMotionAt(t - RISE_DT);
    const after = vesselMotionAt(t + RISE_DT);
    emitters.forEach((e, i) => {
      const rise = riseSpeedBetween(e.x, e.z, t, before, after);
      if (rise <= THRESHOLD) {
        credit[i] = 0;
        return;
      }
      credit[i] += RATE * (rise - THRESHOLD) * dt;
      // Even a modest slam throws water clear of the hull's flare
      const strength = Math.min(1, 0.45 + rise);
      while (credit[i] >= 1) {
        credit[i] -= 1;
        const jitter = (Math.random() - 0.5) * 1.2; // spread along the hull
        const x = e.x + e.nx * 0.4 - e.nz * jitter;
        const z = e.z + e.nz * 0.4 + e.nx * jitter;
        const out = (1.2 + Math.random() * 1.8) * strength;
        spray.spawn(
          x,
          waveHeight(x, z, t),
          z,
          e.nx * out + (Math.random() - 0.5) * 0.6,
          (2.5 + Math.random() * 4.0) * strength,
          e.nz * out + (Math.random() - 0.5) * 0.6,
          1.0 + Math.random() * 1.2,
        );
      }
    });

    // Integrate and fade; a droplet dies when it falls back into the sea
    spray.step(dt, GRAVITY, 0.7, (x, z) => waveHeight(x, z, t));
  });

  return (
    <points ref={pointsRef} geometry={spray.geometry} material={material} frustumCulled={false} />
  );
}
