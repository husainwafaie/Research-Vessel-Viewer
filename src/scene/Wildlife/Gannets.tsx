import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { createSprayMaterial, SprayPool, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import { birdGeometry, birdMaterial, GANNET } from './birdModel';
import {
  FIRST_DELAY,
  gannetPoseAt,
  nextGap,
  planFrenzy,
  type Frenzy,
  type Phase,
} from './gannetFrenzy';

/**
 * Gannets — every few minutes at the surface a flock of gannets finds a
 * shoal in view of the ship and works it: wheeling overhead, folding and
 * plunging one after another, each going in with a tall white spout of
 * spray, popping back up and climbing into the wheel again, until the
 * shoal is gone and they leave (flight in gannetFrenzy.ts).
 *
 * One instanced draw for the flock, one for the spray. Hidden (and the
 * frenzy dropped) underwater; vessel operations hold it. Low quality flies
 * half the flock.
 */

const COUNT = { high: 18, low: 9 } as const;
const SPRAY_POOL = 1600;
const DROPLET_SIZE = 0.3;
const GRAVITY = 9.81;
/** Wingbeats per second: quick, stiff-winged. */
const BEAT = 3;

const rand = Math.random;

export function Gannets() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (isUnderwater) return null;
  return <Flock key={quality} count={COUNT[quality]} />;
}

function Flock({ count }: { count: number }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = birdGeometry(GANNET);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2));
    g.setAttribute('aFold', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
    return g;
  }, [count]);
  const material = useMemo(() => birdMaterial(GANNET, true), []);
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

  const state = useRef<{
    frenzy: Frenzy | null;
    t: number;
    wait: number;
    beats: Float32Array;
    last: Phase[];
  }>({
    frenzy: null,
    t: 0,
    wait: FIRST_DELAY,
    beats: new Float32Array(count).map(() => rand() * Math.PI * 2),
    last: [],
  });
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    state.current.frenzy = null;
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
    spray.step(dt, GRAVITY, 0.65, surfaceAt);

    const s = state.current;
    if (!s.frenzy) {
      mesh.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.frenzy = planFrenzy(camera.position.toArray(), forward.toArray(), count, rand);
      s.t = 0;
      s.last = s.frenzy.birds.map(() => 'hidden');
    }

    s.t += dt;
    const f = s.frenzy;
    if (s.t >= f.duration) {
      s.frenzy = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    const fold = geometry.getAttribute('aFold') as THREE.InstancedBufferAttribute;
    f.birds.forEach((b, i) => {
      const p = gannetPoseAt(f, b, s.t);
      const [x, y, z] = p.position;
      const sea = surfaceAt(x, z);
      dummy.position.set(x, y + sea, z);
      dummy.rotation.set(p.pitch, p.heading, p.bank, 'YXZ');
      dummy.scale.setScalar(p.phase === 'hidden' ? 0 : 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      s.beats[i] += dt * Math.PI * 2 * BEAT * (p.flap > 0 ? 1 : 0.15);
      flap.setXY(i, s.beats[i], p.flap);
      fold.setX(i, p.fold);

      const last = s.last[i];
      if (last === 'plunge' && p.phase === 'under') splash(x, sea, z, 70, 1);
      else if (last === 'under' && p.phase === 'float') splash(x, sea, z, 14, 0.25);
      s.last[i] = p.phase;
    });
    mesh.instanceMatrix.needsUpdate = true;
    flap.needsUpdate = true;
    fold.needsUpdate = true;
  });

  /** A gannet going in: a tall, narrow white spout. */
  function splash(x: number, y: number, z: number, n: number, strength: number) {
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2;
      const out = (0.2 + rand() * 1.1) * (0.5 + strength * 0.5);
      spray.spawn(
        x,
        y,
        z,
        Math.cos(a) * out,
        (2.5 + rand() * 6) * strength + 0.8,
        Math.sin(a) * out,
        0.7 + rand() * 0.8,
      );
    }
  }

  return (
    <>
      <instancedMesh ref={meshRef} args={[geometry, material, count]} frustumCulled={false} visible={false} />
      <points geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}
