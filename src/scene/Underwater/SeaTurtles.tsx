import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import {
  createSprayMaterial,
  SprayPool,
  updateSprayScale,
} from '@scene/Vessel/sprayMaterial';
import { createTurtles, turtlePoseAt, type Phase } from './turtleSwim';
import { turtleGeometry, turtleMaterial } from './turtleModel';

/**
 * SeaTurtles — green turtles cruising a few metres down round the ship,
 * rising every minute or so to breathe (paths in turtleSwim.ts). One
 * InstancedMesh for all of them.
 *
 * Seen from both sides of the waterline: underwater the whole swim, front
 * flippers rowing; above, just the head and the crown of the shell
 * breaking the swell, with a small puff of spray as each one exhales.
 * Near the top they ride the swell; deeper down they leave it behind.
 * Low quality keeps one.
 */

const COUNT = { high: 3, low: 1 } as const;
/** Flipper strokes per second at full effort. */
const STROKE_RATE = 0.45;
/** Depth over which a turtle stops following the swell. */
const SWELL_DEPTH = 3;
const SPRAY_POOL = 120;
const DROPLET_SIZE = 0.14;

export function SeaTurtles() {
  const quality = useUIStore((s) => s.quality);
  return <Turtles key={quality} count={COUNT[quality]} />;
}

function Turtles({ count }: { count: number }) {
  const turtles = useMemo(() => createTurtles(count), [count]);
  const geometry = useMemo(() => {
    const g = turtleGeometry();
    g.setAttribute(
      'aStroke',
      new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2),
    );
    return g;
  }, [count]);
  const material = useMemo(() => turtleMaterial(), []);
  const spray = useMemo(() => new SprayPool(SPRAY_POOL), []);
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

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const sprayRef = useRef<THREE.Points>(null);
  const sim = useMemo(
    () => ({
      phase: Float32Array.from(turtles, (tt) => tt.phase * 2),
      stroke: new Float32Array(count).fill(0.7),
      // null until the first frame, so nothing puffs on mount
      last: new Array<Phase | null>(count).fill(null),
      dummy: new THREE.Object3D(),
    }),
    [turtles, count],
  );

  useFrame(({ clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    const points = sprayRef.current;
    if (!mesh || !points) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    const strokes = geometry.getAttribute('aStroke') as THREE.InstancedBufferAttribute;
    const { phase, stroke, last, dummy } = sim;

    turtles.forEach((tt, i) => {
      const p = turtlePoseAt(tt, t);
      const [x, y, z] = p.position;
      const surface = waveHeight(x, z, t);
      const follow = Math.max(0, 1 + y / SWELL_DEPTH);
      dummy.position.set(x, y + surface * follow, z);
      dummy.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      dummy.scale.setScalar(tt.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      stroke[i] += (p.stroke - stroke[i]) * Math.min(1, dt * 1.2);
      phase[i] += dt * Math.PI * 2 * STROKE_RATE * (0.4 + 0.6 * stroke[i]);
      strokes.setXY(i, phase[i], stroke[i]);

      // Breaking the surface: one sharp exhalation
      if (last[i] === 'rise' && p.phase === 'breathe') {
        for (let k = 0; k < 18; k++) {
          const a = Math.random() * Math.PI * 2;
          const out = Math.random() * 0.35;
          const head = 0.45 * tt.scale;
          spray.spawn(
            x - Math.sin(p.yaw) * head,
            surface + 0.05,
            z - Math.cos(p.yaw) * head,
            Math.cos(a) * out,
            0.8 + Math.random() * 1.2,
            Math.sin(a) * out,
            0.4 + Math.random() * 0.4,
          );
        }
      }
      last[i] = p.phase;
    });
    mesh.instanceMatrix.needsUpdate = true;
    strokes.needsUpdate = true;

    // A puff in the air: nothing of it to see from below
    points.visible = !useSceneStore.getState().isSubmerged;
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, 9.8, 0.6, (sx, sz) => waveHeight(sx, sz, t));
  });

  return (
    <>
      {/* Bounds are one turtle's, not their paths': never cull */}
      <instancedMesh
        ref={meshRef}
        args={[geometry, material, count]}
        frustumCulled={false}
      />
      <points
        ref={sprayRef}
        geometry={spray.geometry}
        material={sprayMaterial}
        frustumCulled={false}
      />
    </>
  );
}
