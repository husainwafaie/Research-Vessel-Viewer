import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import {
  BLOW_AT,
  BLOWHOLE,
  DURATION,
  FIRST_DELAY,
  FLUKE_TIP,
  ORCA_LENGTH,
  nextGap,
  orcaPoint,
  orcaPoseAt,
  planPod,
  type Pod,
} from './orcaTravel';
import { orcaGeometry, orcaMaterial } from './orcaModel';

/**
 * OrcaPod — now and then a pod of killer whales travels past the ship,
 * rolling up to breathe nearly in step, fins cutting the water, each with
 * a short bushy blow; one spy-hops, one lobtails (motion in orcaTravel.ts).
 * One draw for the pod, one for the spray. A surface sight: hidden, and
 * any pass dropped, underwater; vessel operations hold passes.
 */

const MEMBERS = 5;
const POOL = 900;
const SPRAY_SIZE = 0.9;
/** Fluke strokes per second when travelling. */
const STROKE_RATE = 0.55;
/** Seconds of exhalation, mist per second during it. */
const BLOW_LENGTH = 0.5;
const BLOW_RATE = 260;
const MIST_FALL = 3.6;
const WIND = new THREE.Vector3(1.1, 0, 0.6);
const SWELL_DEPTH = 4;

const rand = Math.random;

export function OrcaPod() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Pod5 />;
}

function Pod5() {
  const geometry = useMemo(() => {
    const g = orcaGeometry();
    g.setAttribute('aOrca', new THREE.InstancedBufferAttribute(new Float32Array(MEMBERS * 3), 3));
    return g;
  }, []);
  const material = useMemo(() => orcaMaterial(), []);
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

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const state = useRef({
    pod: null as Pod | null,
    t: 0,
    wait: FIRST_DELAY,
    credit: 0,
    strokes: new Float32Array(MEMBERS).map(() => rand() * Math.PI * 2),
    tails: new Float32Array(MEMBERS),
  });
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    state.current.pod = null;
    state.current.wait = FIRST_DELAY;
  }, [operation]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, MIST_FALL, 0.45, surfaceAt);

    const s = state.current;
    if (!s.pod) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.pod = planPod(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.tails.fill(-1);
    }
    s.t += dt;
    const pod = s.pod;
    if (s.t >= DURATION) {
      s.pod = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    const swim = geometry.getAttribute('aOrca') as THREE.InstancedBufferAttribute;
    pod.members.forEach((m, i) => {
      const p = orcaPoseAt(pod, i, s.t);
      const [x, y, z] = p.position;
      const sea = surfaceAt(x, z);
      const swell = sea * Math.max(0, Math.min(1, 1 + y / SWELL_DEPTH));
      dummy.position.set(x, y + swell, z);
      dummy.rotation.set(p.pitch, p.heading, 0, 'YXZ');
      dummy.scale.setScalar(m.length / ORCA_LENGTH);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Bigger animals stroke slower
      s.strokes[i] += dt * Math.PI * 2 * STROKE_RATE * Math.sqrt(ORCA_LENGTH / m.length);
      swim.setXYZ(i, s.strokes[i], p.stroke, m.fin);

      // A short, bushy blow just after the blowhole clears the water
      if (p.roll >= BLOW_AT && p.roll < BLOW_AT + BLOW_LENGTH / 3.2) {
        const [bx, by, bz] = orcaPoint(pod, i, p, BLOWHOLE);
        s.credit += BLOW_RATE * dt * (m.length / ORCA_LENGTH);
        while (s.credit >= 1) {
          s.credit -= 1;
          const a = rand() * Math.PI * 2;
          const spread = rand() * 0.8;
          spray.spawn(bx, by + swell, bz, Math.cos(a) * spread + WIND.x, 3.5 + rand() * 1.8, Math.sin(a) * spread + WIND.z, 1.4 + rand());
        }
      }
      // Lobtailing: a splash each time the flukes come down on the water
      const tail = orcaPoint(pod, i, p, FLUKE_TIP);
      const tailY = tail[1] + swell - surfaceAt(tail[0], tail[2]);
      if (p.slap > 0.3 && s.tails[i] > 0 && tailY <= 0) {
        for (let k = 0; k < 120; k++) {
          const a = rand() * Math.PI * 2;
          const out = 1 + rand() * 3;
          spray.spawn(tail[0], surfaceAt(tail[0], tail[2]), tail[2], Math.cos(a) * out, 3 + rand() * 6, Math.sin(a) * out, 1.2 + rand() * 0.8);
        }
      }
      s.tails[i] = tailY;
    });
    mesh.instanceMatrix.needsUpdate = true;
    swim.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={meshRef} args={[geometry, material, MEMBERS]} frustumCulled={false} visible={false} />
      <points geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}
