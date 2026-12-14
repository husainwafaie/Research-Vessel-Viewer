import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { anglerAt, FACING, LURE } from './anglerfish';
import {
  anglerGeometry,
  anglerSkin,
  createAnglerUniforms,
  JAW_HINGE,
  LURE_COLOR,
  TOOTH_COLOR,
} from './anglerModel';
import { createFishGeometry } from './fishGeometry';
import { createFishMaterial } from './fishMaterial';
import { getRoundSprite } from './roundSprite';

/**
 * Anglerfish — an anglerfish hanging in the dark in front of the seafloor
 * stop (behaviour in anglerfish.ts, body in anglerModel.ts). Its lure
 * glows and twitches, lighting its own face; now and then a small fish
 * creeps up to the light in darts, and the angler gapes, lunges and
 * swallows it. Underwater only.
 */

const PREY_LENGTH = 0.3;
const PREY_ASPECT = 0.26;
/** Jaw swing at full gape, radians. */
const GAPE_ANGLE = 0.9;

export function Anglerfish() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Angler />;
}

function Angler() {
  const uniforms = useMemo(() => createAnglerUniforms(), []);
  const geo = useMemo(() => anglerGeometry(), []);
  const mats = useMemo(
    () => ({
      skin: anglerSkin(uniforms),
      tooth: anglerSkin(uniforms, TOOTH_COLOR, 0.3),
      maw: new THREE.MeshBasicMaterial({ color: '#170404' }),
      bulb: new THREE.MeshBasicMaterial({ color: LURE_COLOR }),
      halo: new THREE.SpriteMaterial({
        map: getRoundSprite(),
        color: LURE_COLOR,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    }),
    [uniforms],
  );
  const preyUniforms = useRef<Record<string, THREE.IUniform> | null>(null);
  const prey = useMemo(() => {
    const g = createFishGeometry(1, PREY_ASPECT);
    // The fish shader reads a per-fish wag phase; one fish, one value
    g.setAttribute(
      'aPhase',
      new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1),
    );
    const m = createFishMaterial(
      { name: 'angler-prey', color: '#cfdbe3', tailFreq: 14, bodyAspect: PREY_ASPECT },
      (u) => {
        preyUniforms.current = u;
      },
    );
    return { g, m };
  }, []);
  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      prey.g.dispose();
      prey.m.dispose();
    },
    [geo, mats, prey],
  );

  const fishRef = useRef<THREE.Group>(null);
  const jawRef = useRef<THREE.Group>(null);
  const mawRef = useRef<THREE.Mesh>(null);
  const lureRef = useRef<THREE.Group>(null);
  const preyRef = useRef<THREE.Mesh>(null);
  const facing = useMemo(() => {
    const z = new THREE.Vector3(...FACING).normalize();
    const y = new THREE.Vector3(0, 1, 0);
    const x = new THREE.Vector3().crossVectors(y, z);
    return new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(x, y, z),
    );
  }, []);

  useFrame(({ clock }) => {
    const fish = fishRef.current;
    const jaw = jawRef.current;
    const maw = mawRef.current;
    const lure = lureRef.current;
    const p = preyRef.current;
    if (!fish || !jaw || !maw || !lure || !p) return;
    const t = clock.elapsedTime;
    const s = anglerAt(t);

    fish.position.set(...s.position);
    fish.quaternion.copy(facing);
    jaw.rotation.x = s.gape * GAPE_ANGLE;
    maw.visible = s.gape > 0.01;
    maw.scale.y = Math.max(s.gape, 0.01);
    lure.position.set(
      LURE[0] + s.twitch[0],
      LURE[1] + s.twitch[1],
      LURE[2] + s.twitch[2],
    );
    fish.updateMatrixWorld();
    lure.getWorldPosition(uniforms.uLure.value);
    // A slow pulse, dimmed for a moment by the strike
    uniforms.uGlow.value = (0.85 + 0.15 * Math.sin(t * 1.3)) * (1 - 0.5 * s.gape);
    mats.bulb.color.copy(LURE_COLOR).multiplyScalar(0.6 + 0.4 * uniforms.uGlow.value);
    mats.halo.opacity = 0.5 * uniforms.uGlow.value;

    if (preyUniforms.current) preyUniforms.current.uTime.value = t;
    p.visible = s.prey !== null;
    if (s.prey) {
      p.position.set(...s.prey);
      p.lookAt(
        s.prey[0] + s.preyHeading[0],
        s.prey[1] + s.preyHeading[1],
        s.prey[2] + s.preyHeading[2],
      );
    }
  });

  return (
    <>
      <group ref={fishRef}>
        <mesh geometry={geo.body} material={mats.skin} />
        <mesh geometry={geo.rod} material={mats.skin} />
        <mesh geometry={geo.upperTeeth} material={mats.tooth} />
        <mesh ref={mawRef} geometry={geo.maw} material={mats.maw} visible={false} />
        <group ref={jawRef} position={JAW_HINGE}>
          <mesh geometry={geo.jaw} material={mats.skin} />
          <mesh geometry={geo.lowerTeeth} material={mats.tooth} />
        </group>
        <group ref={lureRef} position={LURE}>
          <mesh geometry={geo.bulb} material={mats.bulb} />
          <sprite material={mats.halo} scale={0.7} />
        </group>
      </group>
      <mesh
        ref={preyRef}
        geometry={prey.g}
        material={prey.m}
        scale={PREY_LENGTH}
        visible={false}
      />
    </>
  );
}
