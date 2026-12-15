import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useSceneStore } from '@store/scene.store';
import { BELLS_LENGTH, GLOW_GLSL, LENGTH, forwardAt, stemAt } from './siphonophoreDrift';

/**
 * Siphonophore — a giant colonial siphonophore drifting through the
 * twilight zone (path and glow in siphonophoreDrift.ts).
 *
 * Three draw calls: glassy swimming bells at the front, the stem's feeding
 * units (an orange gut bead, a bract, a fishing tentacle hanging straight
 * down) strung behind, and the stem itself as a hair-thin line. All
 * additive and glassy like the jellies, faint until a wave of blue light
 * runs down the colony. Additive colour is fogged by visibility, never
 * toward the fog colour. Underwater only.
 */

const BELL_COUNT = 9;
const UNIT_SPACING = 0.32;
const UNIT_START = BELLS_LENGTH + 0.3;
const UNIT_COUNT = Math.floor((LENGTH - UNIT_START) / UNIT_SPACING) + 1;
const STEM_POINTS = 128;
const TENTACLE = 1.1;

const VERT = /* glsl */ `
  uniform float uTime;
  attribute float aS;      // metres back along the stem (per instance)
  attribute float aPart;   // 0 bell, 1 bead/bract, 2 tentacle
  attribute float aAlong;  // tentacle: 0 root → 1 tip
  varying float vS;
  varying float vPart;
  varying float vAlong;
  varying float vFacing;
  varying float vFogDepth;

  void main() {
    vec3 p = position;
    if (aPart > 1.5) {
      // Tentacles drift in the water, more toward the tips
      float w = uTime * 0.7 - aAlong * 2.5 + aS * 1.7;
      p.x += sin(w) * aAlong * aAlong * 0.18;
      p.z += cos(w * 0.8) * aAlong * aAlong * 0.18;
    }
    mat4 model = modelMatrix * instanceMatrix;
    vec4 world = model * vec4(p, 1.0);
    vec3 n = normalize(mat3(model) * normal);
    vFacing = abs(dot(n, normalize(cameraPosition - world.xyz)));
    vS = aS;
    vPart = aPart;
    vAlong = aAlong;
    vec4 mv = viewMatrix * world;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFogDensity;
  varying float vS;
  varying float vPart;
  varying float vAlong;
  varying float vFacing;
  varying float vFogDepth;
  ${GLOW_GLSL}

  void main() {
    float glow = siphGlow(vS, uTime);
    vec3 light = vec3(0.2, 0.75, 1.0);
    vec3 col;
    if (vPart < 0.5) {
      // Glassy bells: faint face-on, bright at the silhouette
      float edge = pow(clamp(1.0 - vFacing, 0.0, 1.0), 2.5);
      col = vec3(0.5, 0.68, 1.0) * (0.05 + 0.5 * edge) + light * glow * (0.3 + 0.9 * edge);
    } else if (vPart < 1.5) {
      // Gut beads: a warm orange, lit through by the wave
      col = vec3(0.9, 0.42, 0.25) * 0.16 + light * glow * 1.6;
    } else {
      col = vec3(0.6, 0.7, 1.0) * 0.07 * (1.0 - 0.8 * vAlong) + light * glow * 0.5 * (1.0 - vAlong);
    }
    float visibility = exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(col * visibility, 1.0);
  }
`;

const STEM_VERT = /* glsl */ `
  attribute float aS;
  varying float vS;
  varying float vFogDepth;
  void main() {
    vS = aS;
    vec4 mv = viewMatrix * vec4(position, 1.0);  // positions are world space
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const STEM_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFogDensity;
  varying float vS;
  varying float vFogDepth;
  ${GLOW_GLSL}
  void main() {
    vec3 col = vec3(0.6, 0.72, 1.0) * 0.12 + vec3(0.2, 0.75, 1.0) * siphGlow(vS, uTime) * 0.9;
    float visibility = exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(col * visibility, 1.0);
  }
`;

function tag(g: THREE.BufferGeometry, part: number, along: (p: THREE.Vector3) => number) {
  const pos = g.getAttribute('position');
  const partA = new Float32Array(pos.count).fill(part);
  const alongA = new Float32Array(pos.count);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) alongA[i] = along(p.fromBufferAttribute(pos, i));
  g.setAttribute('aPart', new THREE.BufferAttribute(partA, 1));
  g.setAttribute('aAlong', new THREE.BufferAttribute(alongA, 1));
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

/** A swimming bell: a cup, its crown up (+Y, toward the head). */
function bellGeometry(): THREE.BufferGeometry {
  return tag(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(1, 1.3, 1), 0, () => 0);
}

/** A feeding unit: gut bead, leafy bract over it, tentacle hanging down. */
function unitGeometry(): THREE.BufferGeometry {
  const bead = tag(new THREE.SphereGeometry(0.06, 8, 6).translate(0, -0.04, 0), 1, () => 0);
  const bract = tag(new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.5, 1.4), 0, () => 0);
  const tentacle = tag(
    new THREE.CylinderGeometry(0.012, 0.003, TENTACLE, 3, 8, true).translate(0, -TENTACLE / 2 - 0.06, 0),
    2,
    (p) => Math.min(1, Math.max(0, -(p.y + 0.06) / TENTACLE)),
  );
  const merged = mergeGeometries([bead, bract, tentacle])!;
  [bead, bract, tentacle].forEach((g) => g.dispose());
  return merged;
}

export function Siphonophore() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Colony />;
}

function Colony() {
  const { bells, units, stem } = useMemo(() => {
    const bells = bellGeometry();
    bells.setAttribute('aS', new THREE.InstancedBufferAttribute(
      Float32Array.from({ length: BELL_COUNT }, (_, i) => (i / (BELL_COUNT - 1)) * BELLS_LENGTH), 1));
    const units = unitGeometry();
    units.setAttribute('aS', new THREE.InstancedBufferAttribute(
      Float32Array.from({ length: UNIT_COUNT }, (_, i) => UNIT_START + i * UNIT_SPACING), 1));
    const stem = new THREE.BufferGeometry();
    stem.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEM_POINTS * 3), 3));
    stem.setAttribute('aS', new THREE.BufferAttribute(
      Float32Array.from({ length: STEM_POINTS }, (_, i) => (i / (STEM_POINTS - 1)) * LENGTH), 1));
    return { bells, units, stem };
  }, []);

  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uFogDensity: { value: 0.02 } }), []);
  const materials = useMemo(() => {
    const common = {
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    };
    return {
      parts: new THREE.ShaderMaterial({ ...common, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }),
      stem: new THREE.ShaderMaterial({ ...common, vertexShader: STEM_VERT, fragmentShader: STEM_FRAG }),
    };
  }, [uniforms]);
  useEffect(
    () => () => {
      bells.dispose();
      units.dispose();
      stem.dispose();
      materials.parts.dispose();
      materials.stem.dispose();
    },
    [bells, units, stem, materials],
  );

  const bellRef = useRef<THREE.InstancedMesh>(null);
  const unitRef = useRef<THREE.InstancedMesh>(null);
  const scratch = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      up: new THREE.Vector3(0, 1, 0),
      fwd: new THREE.Vector3(),
    }),
    [],
  );

  useFrame(({ clock, scene }) => {
    const bellMesh = bellRef.current;
    const unitMesh = unitRef.current;
    if (!bellMesh || !unitMesh) return;
    const t = clock.elapsedTime;
    uniforms.uTime.value = t;
    if (scene.fog instanceof THREE.FogExp2) uniforms.uFogDensity.value = scene.fog.density;
    const { dummy, up, fwd } = scratch;

    // Bells: crown toward the head, shrinking a little down the row
    for (let i = 0; i < BELL_COUNT; i++) {
      const s = (i / (BELL_COUNT - 1)) * BELLS_LENGTH;
      dummy.position.set(...stemAt(s, t));
      fwd.set(...forwardAt(s, t));
      dummy.quaternion.setFromUnitVectors(up, fwd);
      dummy.scale.setScalar(0.17 * (1 - 0.3 * (i / BELL_COUNT)));
      dummy.updateMatrix();
      bellMesh.setMatrixAt(i, dummy.matrix);
    }
    bellMesh.instanceMatrix.needsUpdate = true;

    // Feeding units hang from the stem: only their position follows it,
    // so the tentacles keep hanging straight down
    for (let i = 0; i < UNIT_COUNT; i++) {
      const s = UNIT_START + i * UNIT_SPACING;
      dummy.position.set(...stemAt(s, t));
      dummy.quaternion.identity();
      dummy.rotation.set(0, i * 2.4, 0);
      dummy.scale.setScalar(1 - 0.35 * (s / LENGTH));
      dummy.updateMatrix();
      unitMesh.setMatrixAt(i, dummy.matrix);
    }
    unitMesh.instanceMatrix.needsUpdate = true;

    const pos = stem.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < STEM_POINTS; i++) {
      pos.setXYZ(i, ...stemAt((i / (STEM_POINTS - 1)) * LENGTH, t));
    }
    pos.needsUpdate = true;
  });

  // Bounds are one part's, not the colony's: never cull
  return (
    <>
      <instancedMesh ref={bellRef} args={[bells, materials.parts, BELL_COUNT]} frustumCulled={false} />
      <instancedMesh ref={unitRef} args={[units, materials.parts, UNIT_COUNT]} frustumCulled={false} />
      <line>
        <primitive object={stem} attach="geometry" />
        <primitive object={materials.stem} attach="material" />
      </line>
    </>
  );
}
