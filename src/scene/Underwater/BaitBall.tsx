import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { mulberry32 } from '@lib/random';
import {
  ballCentre,
  layoutBall,
  millAt,
  SARDINE_LENGTH,
  sailfishAt,
  sailfishPose,
  shove,
  type Vec3,
} from './baitBallSchool';
import { createFishGeometry } from './fishGeometry';
import { createFishMaterial } from './fishMaterial';
import {
  createSailfishUniforms,
  sailfishGeometry,
  sailfishMaterial,
} from './sailfishModel';

/**
 * BaitBall — a ball of sardines milling off the ship's side, in view from
 * the dive tour's mid-water stop, and a sailfish working it (motion in
 * baitBallSchool.ts, the sailfish in sailfishModel.ts).
 *
 * The sailfish loops round and slashes through the ball, sail up and
 * flanks lit with hunting bars; the sardines burst away from it, leaving a
 * hole along its track that closes behind it, and the ball flinches
 * tighter while it is close. The sardines share the open-water schools'
 * look (fishMaterial.ts), so the ball glints silver as it turns. One draw
 * call for the ball, one for the sailfish. Underwater only; low quality
 * thins the ball.
 */

const COUNT = { high: 380, low: 180 } as const;
const SARDINE_ASPECT = 0.22;
/** The hole lingers: sardines also clear where it was this long ago. */
const WAKE_LAG = 0.45;
/** How much the ball draws in when the sailfish is on it. */
const FLINCH = 0.14;

export function BaitBall() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Ball key={quality} count={COUNT[quality]} />;
}

function Ball({ count }: { count: number }) {
  const sardines = useMemo(() => layoutBall(count), [count]);
  const fishUniforms = useRef<Record<string, THREE.IUniform> | null>(null);
  const fishGeometry = useMemo(() => {
    const g = createFishGeometry(1, SARDINE_ASPECT);
    const r = mulberry32(5);
    const phases = Float32Array.from({ length: count }, () => r() * Math.PI * 2);
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    return g;
  }, [count]);
  const fishMaterial = useMemo(
    () =>
      createFishMaterial(
        { name: 'sardine', color: '#dbe6ee', tailFreq: 16, bodyAspect: SARDINE_ASPECT },
        (u) => {
          fishUniforms.current = u;
        },
      ),
    [],
  );
  const sailUniforms = useMemo(() => createSailfishUniforms(), []);
  const sailGeometry = useMemo(() => sailfishGeometry(), []);
  const sailMaterial = useMemo(() => sailfishMaterial(sailUniforms), [sailUniforms]);
  useEffect(
    () => () => {
      fishGeometry.dispose();
      fishMaterial.dispose();
      sailGeometry.dispose();
      sailMaterial.dispose();
    },
    [fishGeometry, fishMaterial, sailGeometry, sailMaterial],
  );

  const ballRef = useRef<THREE.InstancedMesh>(null);
  const sailRef = useRef<THREE.Mesh>(null);
  const tmp = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      x: new THREE.Vector3(),
      y: new THREE.Vector3(),
      z: new THREE.Vector3(),
      m: new THREE.Matrix4(),
    }),
    [],
  );

  useFrame(({ clock }, rawDelta) => {
    const ball = ballRef.current;
    const fish = sailRef.current;
    if (!ball || !fish) return;
    const dt = Math.min(rawDelta, 0.1);
    const t = clock.elapsedTime;
    if (fishUniforms.current) fishUniforms.current.uTime.value = t;

    // ── The sailfish ──
    const sf = sailfishPose(t);
    const speed = Math.hypot(...sf.velocity);
    tmp.z.set(...sf.velocity).multiplyScalar(-1 / (speed || 1)); // head toward −Z
    tmp.y.set(...sf.up);
    tmp.x.crossVectors(tmp.y, tmp.z).normalize();
    tmp.y.crossVectors(tmp.z, tmp.x);
    tmp.m.makeBasis(tmp.x, tmp.y, tmp.z);
    fish.quaternion.setFromRotationMatrix(tmp.m);
    fish.position.set(...sf.position);
    sailUniforms.uSwim.value += dt * (2.5 + speed * 1.6);
    const sail = sailUniforms.uSail;
    sail.value +=
      (sf.sail - sail.value) * Math.min(1, dt * (sf.sail > sail.value ? 6 : 1.5));
    const flash = sailUniforms.uFlash;
    flash.value +=
      (sf.sail - flash.value) * Math.min(1, dt * (sf.sail > flash.value ? 4 : 0.6));

    // ── The ball ──
    const c = ballCentre(t);
    const wake = sailfishAt(t - WAKE_LAG);
    const flinch = 1 - FLINCH * sf.sail;
    const { dummy } = tmp;
    const p: Vec3 = [0, 0, 0];
    sardines.forEach((f, i) => {
      const m = millAt(f, t);
      p[0] = c[0] + m.position[0] * flinch;
      p[1] = c[1] + m.position[1] * flinch;
      p[2] = c[2] + m.position[2] * flinch;
      const a = shove(p, sf.position);
      const b = shove(p, wake);
      const px = a[0] + b[0] * 0.7;
      const py = a[1] + b[1] * 0.7;
      const pz = a[2] + b[2] * 0.7;
      dummy.position.set(p[0] + px, p[1] + py, p[2] + pz);
      // Fleeing fish turn away from the threat
      dummy.lookAt(
        dummy.position.x + m.heading[0] + px * 1.5,
        dummy.position.y + m.heading[1] + py * 1.5,
        dummy.position.z + m.heading[2] + pz * 1.5,
      );
      dummy.scale.setScalar(SARDINE_LENGTH);
      dummy.updateMatrix();
      ball.setMatrixAt(i, dummy.matrix);
    });
    ball.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={ballRef}
        args={[fishGeometry, fishMaterial, count]}
        frustumCulled={false}
      />
      <mesh ref={sailRef} geometry={sailGeometry} material={sailMaterial} />
    </>
  );
}
