import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { mantaGeometry, mantaMaterial } from '@scene/Underwater/mantaModel';
import { MANTA_SPAN } from '@scene/Underwater/mantaSwim';
import {
  createSprayMaterial,
  SprayPool,
  updateSprayScale,
} from '@scene/Vessel/sprayMaterial';
import {
  FIRST_DELAY,
  LEAPS,
  MOBULA_SPAN,
  airTime,
  mobulaAt,
  nextGap,
  planMobulas,
  showLength,
  type MobulaPlan,
} from './mobulaLeaps';

/**
 * MobulaRays — now and then at the surface, a patch of sea off to one side
 * erupts with leaping mobula rays (mobulaLeaps.ts): somersaults, tumbles
 * and belly flops, each smacking back down flat in a slap of spray.
 *
 * The rays are one instanced mesh of the manta's body scaled down, wings
 * beating hard in the air. Spray bursts up where each breaks out and
 * splashes out flat round it where it lands. Hidden underwater; vessel
 * operations hold it; fewer leaps at low quality.
 */

const POOL = 2400;
const SPRAY_SIZE = 0.7;
const GRAVITY = 9.81;
const SCALE = MOBULA_SPAN / MANTA_SPAN;
const rand = Math.random;

export function MobulaRays() {
  const quality = useUIStore((s) => s.quality);
  return <Rays key={quality} count={LEAPS[quality]} />;
}

function Rays({ count }: { count: number }) {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const operation = useOperationStore((s) => s.operation);

  const geometry = useMemo(() => {
    const g = mantaGeometry();
    g.setAttribute(
      'aFlap',
      new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2),
    );
    return g;
  }, [count]);
  const material = useMemo(() => mantaMaterial(), []);
  const spray = useMemo(() => new SprayPool(POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(SPRAY_SIZE), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      spray.dispose();
      sprayMaterial.dispose();
    },
    [geometry, material, spray, sprayMaterial],
  );

  const raysRef = useRef<THREE.InstancedMesh>(null);
  const sprayRef = useRef<THREE.Points>(null);
  const state = useRef<{
    plan: MobulaPlan | null;
    t: number;
    wait: number;
    phases: Float32Array;
  }>({
    plan: null,
    t: 0,
    wait: FIRST_DELAY,
    phases: new Float32Array(count),
  });
  const tmp = useMemo(
    () => ({
      forward: new THREE.Vector3(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      s: new THREE.Vector3(),
    }),
    [],
  );

  useEffect(() => {
    state.current = {
      plan: null,
      t: 0,
      wait: FIRST_DELAY,
      phases: new Float32Array(count),
    };
  }, [isUnderwater, operation, count]);

  const burst = (
    x: number,
    y: number,
    z: number,
    n: number,
    up: number,
    out: number,
    flat: boolean,
  ) => {
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2;
      const o = out * (0.4 + rand() * 0.8);
      spray.spawn(
        x + Math.cos(a) * (flat ? 0.9 : 0.4),
        y,
        z + Math.sin(a) * (flat ? 0.9 : 0.4),
        Math.cos(a) * o,
        up * (0.4 + rand() * 0.8),
        Math.sin(a) * o,
        0.8 + rand() * 0.8,
      );
    }
  };

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const rays = raysRef.current;
    const points = sprayRef.current;
    if (!rays || !points) return;
    const submerged = useSceneStore.getState().isSubmerged;
    points.visible = !submerged;
    if (submerged) {
      rays.visible = false;
      return;
    }
    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, GRAVITY, 0.6, surfaceAt);

    const s = state.current;
    if (!s.plan) {
      rays.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(tmp.forward);
      s.plan = planMobulas(camera.position.toArray(), tmp.forward.toArray(), count, rand);
      s.t = 0;
    }
    const before = s.t;
    s.t += dt;
    const { plan } = s;
    if (s.t >= showLength(plan)) {
      s.plan = null;
      s.wait = nextGap(rand);
      rays.visible = false;
      return;
    }

    rays.visible = true;
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    plan.leaps.forEach((leap, k) => {
      const m = mobulaAt(plan, leap, s.t);
      const [x, y, z] = m.position;
      const sea = surfaceAt(x, z);
      tmp.p.set(x, y + sea, z);
      tmp.q.set(...m.quaternion);
      tmp.s.setScalar(m.visible ? SCALE : 0);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      rays.setMatrixAt(k, tmp.m);
      // Wings: hard, quick beats in the air
      s.phases[k] += dt * (3 + 9 * m.flap);
      flap.setXY(k, s.phases[k], 0.25 + 0.75 * m.flap);

      // Water streaming off it in the air, drops shed from the wingtips
      // and the trailing edge falling behind
      if (m.visible && y > 0.4 && rand() < dt * 45) {
        const side = rand() < 0.5 ? -1 : 1;
        tmp.s.set(side * (0.3 + rand() * 0.7) * MOBULA_SPAN * 0.5, 0, (rand() - 0.3) * 0.5).applyQuaternion(tmp.q);
        spray.spawn(x + tmp.s.x, y + sea + tmp.s.y, z + tmp.s.z, (rand() - 0.5) * 0.6, -0.3 - rand() * 0.8, (rand() - 0.5) * 0.6, 0.5 + rand() * 0.5);
      }

      // Spray as it breaks out, and as it smacks down
      const T = airTime(leap);
      if (before < leap.at && s.t >= leap.at)
        burst(x, sea, z, 60, leap.up * 0.7, 1.2, false);
      if (before < leap.at + T && s.t >= leap.at + T) burst(x, sea, z, 170, 3, 2.6, true);
    });
    rays.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={raysRef}
        args={[geometry, material, count]}
        visible={false}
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
