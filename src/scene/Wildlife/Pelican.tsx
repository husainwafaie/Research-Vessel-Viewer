import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import {
  createSprayMaterial,
  SprayPool,
  updateSprayScale,
} from '@scene/Vessel/sprayMaterial';
import {
  DURATION,
  FIRST_DELAY,
  GRAVITY,
  nextGap,
  pelicanPoseAt,
  planDive,
  type PelicanDive,
  type Phase,
} from './pelicanDive';
import { birdGeometry, birdMaterial, PELICAN } from './birdModel';

/**
 * Pelican — now and then a brown pelican cruises into view, folds and
 * plunges into the sea, sits on the swell swallowing its catch, then
 * patters off the water and flies on (sequence in pelicanDive.ts).
 *
 * The plunge throws a tall splash where it hits; the takeoff run kicks up
 * a puff at each footfall. A surface sight: hidden, and any dive dropped,
 * once the camera goes under.
 */

const SPRAY_POOL = 500;
const DROPLET_SIZE = 0.28;
/** Wingbeats per second: slow and heavy. */
const BEAT = 1.9;
/** Footfalls per second on the takeoff run. */
const PATTER = 4;

const rand = Math.random;

export function Pelican() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (isUnderwater) return null;
  return <Bird />;
}

function Bird() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = birdGeometry(PELICAN);
    g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(2), 2));
    g.setAttribute('aFold', new THREE.InstancedBufferAttribute(new Float32Array(1), 1));
    return g;
  }, []);
  const material = useMemo(() => birdMaterial(PELICAN, true), []);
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
    dive: PelicanDive | null;
    t: number;
    wait: number;
    phase: number;
    last: Phase;
    patter: number;
  }>({ dive: null, t: 0, wait: FIRST_DELAY, phase: 0, last: 'done', patter: 0 });
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock, gl }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(rawDelta, 0.05);
    const time = clock.elapsedTime;
    const surfaceAt = (x: number, z: number) => waveHeight(x, z, time);
    updateSprayScale(sprayMaterial, gl.domElement);
    spray.step(dt, GRAVITY, 0.6, surfaceAt);

    const s = state.current;
    if (!s.dive) {
      mesh.visible = false;
      s.wait -= dt;
      if (s.wait > 0) return;
      camera.getWorldDirection(forward);
      s.dive = planDive(camera.position.toArray(), forward.toArray(), rand);
      // No clear line from this view: look again shortly
      if (!s.dive) {
        s.wait = 3;
        return;
      }
      s.t = 0;
      s.last = 'approach';
    }

    s.t += dt;
    if (s.t >= DURATION) {
      s.dive = null;
      s.wait = nextGap(rand);
      mesh.visible = false;
      return;
    }

    const p = pelicanPoseAt(s.dive, s.t);
    const [x, y, z] = p.position;
    const sea = surfaceAt(x, z);
    mesh.visible = true;
    dummy.position.set(x, y + sea, z);
    dummy.rotation.set(p.pitch, p.heading, p.bank, 'YXZ');
    dummy.updateMatrix();
    mesh.setMatrixAt(0, dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;

    s.phase += dt * Math.PI * 2 * BEAT * (p.flap > 0 ? 1 : 0.2);
    const flap = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    flap.setXY(0, s.phase, p.flap);
    flap.needsUpdate = true;
    const fold = geometry.getAttribute('aFold') as THREE.InstancedBufferAttribute;
    fold.setX(0, p.fold);
    fold.needsUpdate = true;

    const { dx, dz } = s.dive;
    // The plunge: a tall, narrow column of spray where it goes in
    if (s.last === 'plunge' && p.phase === 'under') {
      for (let k = 0; k < 110; k++) {
        const a = rand() * Math.PI * 2;
        const out = 0.3 + rand() * 1.6;
        spray.spawn(
          x,
          sea,
          z,
          Math.cos(a) * out + dx * 1.5,
          2 + rand() * 6.5,
          Math.sin(a) * out + dz * 1.5,
          0.8 + rand() * 0.9,
        );
      }
    }
    // Popping back up: a little ring of water off its back
    if (s.last === 'under' && p.phase === 'float') puff(x, sea, z, 30, 1.2);
    // Takeoff run: a puff at each footfall
    if (p.phase === 'takeoff' && y < 1) {
      s.patter += dt * PATTER;
      while (s.patter >= 1) {
        s.patter -= 1;
        puff(x, sea, z, 10, 0.8);
      }
    }
    s.last = p.phase;
  });

  function puff(x: number, y: number, z: number, n: number, strength: number) {
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2;
      const out = 0.3 + rand() * 1.0;
      spray.spawn(
        x,
        y,
        z,
        Math.cos(a) * out,
        (0.8 + rand() * 1.5) * strength,
        Math.sin(a) * out,
        0.5 + rand() * 0.5,
      );
    }
  }

  return (
    <>
      <instancedMesh
        ref={meshRef}
        args={[geometry, material, 1]}
        frustumCulled={false}
        visible={false}
      />
      <points geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />
    </>
  );
}
