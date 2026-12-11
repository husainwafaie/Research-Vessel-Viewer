import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { contractionAt, jellyPositionAt, layoutJellies } from './jellySwim';

/**
 * Jellyfish — blooms of translucent jellies in mid-water, one InstancedMesh
 * (one draw call) for all of them.
 *
 * Each jelly is a bell plus trailing tentacles and frilled oral arms in a
 * unit-radius geometry; per frame the CPU writes only its pose (pure
 * jellySwim timeline) and its bell contraction (an instanced attribute).
 * The vertex shader squeezes the bell rim inward as it contracts, drags
 * the tentacles behind the stroke and sways them with the water.
 *
 * Shading is additive and view-dependent, the way gelatinous animals read
 * under water: nearly invisible face-on, bright where the bell's edge is
 * seen at a grazing angle. Deeper jellies add a bioluminescent rim that
 * flares on each stroke. Additive colour can't be fogged toward the water
 * colour (that would brighten it), so fog scales it by visibility instead.
 */

const BELL_HEIGHT = 0.7;
const TENTACLES = 8;
const TENTACLE_LENGTH = 3.4;
const ORAL_ARMS = 4;
const ORAL_LENGTH = 1.7;

function jellyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, part: number, along: (y: number) => number) => {
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position');
    const parts_ = new Float32Array(pos.count).fill(part);
    const alongs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) alongs[i] = along(pos.getY(i));
    g.setAttribute('aPart', new THREE.BufferAttribute(parts_, 1));
    g.setAttribute('aAlong', new THREE.BufferAttribute(alongs, 1));
    parts.push(g);
  };

  // Bell: a dome flaring slightly at the rim. aAlong runs 0 (crown) → 1 (rim)
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const th = (i / 12) * Math.PI * 0.5 * 1.08;
    profile.push(new THREE.Vector2(Math.sin(th) * 1.0, Math.cos(th) * BELL_HEIGHT));
  }
  profile.reverse(); // lathe wants the profile bottom → top
  tag(new THREE.LatheGeometry(profile, 24), 0, (y) => 1 - Math.max(y, 0) / BELL_HEIGHT);

  // Tentacles from the rim; aAlong runs 0 (root) → 1 (tip)
  for (let i = 0; i < TENTACLES; i++) {
    const a = (i / TENTACLES) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(0.018, 0.006, TENTACLE_LENGTH, 3, 14, true)
      .translate(0, -TENTACLE_LENGTH / 2, 0)
      .translate(Math.cos(a) * 0.9, 0.0, Math.sin(a) * 0.9);
    tag(g, 1, (y) => -y / TENTACLE_LENGTH);
  }
  // Oral arms: short, thick, frilly, near the centre
  for (let i = 0; i < ORAL_ARMS; i++) {
    const a = (i / ORAL_ARMS) * Math.PI * 2 + 0.4;
    const g = new THREE.CylinderGeometry(0.07, 0.02, ORAL_LENGTH, 4, 10, true)
      .translate(0, -ORAL_LENGTH / 2 + 0.25, 0)
      .translate(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15);
    tag(g, 2, (y) => Math.min(Math.max(-(y - 0.25) / ORAL_LENGTH, 0), 1));
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

const JELLY_VERT = /* glsl */ `
  uniform float uTime;
  attribute float aPart;
  attribute float aAlong;
  attribute float aPulse;
  attribute float aSeed;
  varying float vPart;
  varying float vAlong;
  varying float vPulse;
  varying float vFacing;
  varying float vFogDepth;
  varying float vWorldY;

  void main() {
    vec3 p = position;
    if (aPart < 0.5) {
      // Bell: the rim pulls in hardest, the crown rises as it squeezes
      p.xz *= 1.0 - 0.34 * aPulse * aAlong * aAlong;
      p.y *= 1.0 + 0.2 * aPulse;
    } else {
      // Roots follow the rim inward; the rest trails behind the stroke
      p.xz *= 1.0 - 0.34 * aPulse * (1.0 - aAlong);
      p.y -= aPulse * aAlong * 0.6;
      // Sway with the water, more toward the tips, a wave running down
      float w = uTime * 0.9 - aAlong * 3.0 + aSeed;
      float amp = aAlong * aAlong * (aPart > 1.5 ? 0.25 : 0.55);
      p.x += sin(w) * amp;
      p.z += cos(w * 0.8 + 1.3) * amp;
      // Oral arms ruffle
      if (aPart > 1.5) p.xz += vec2(sin(aAlong * 18.0 + uTime), cos(aAlong * 15.0 - uTime)) * 0.03;
    }

    mat4 model = modelMatrix * instanceMatrix;
    vec4 world = model * vec4(p, 1.0);
    vec3 n = normalize(mat3(model) * normal);
    vec3 toCam = normalize(cameraPosition - world.xyz);
    vFacing = abs(dot(n, toCam));
    vPart = aPart;
    vAlong = aAlong;
    vPulse = aPulse;
    vWorldY = world.y;
    vec4 mv = viewMatrix * world;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const JELLY_FRAG = /* glsl */ `
  uniform float uFogDensity;
  varying float vPart;
  varying float vAlong;
  varying float vPulse;
  varying float vFacing;
  varying float vFogDepth;
  varying float vWorldY;

  void main() {
    vec3 col;
    if (vPart < 0.5) {
      // Gelatinous: faint face-on, bright at grazing angles (the silhouette)
      // (clamped: a facing that rounds past 1 would make pow() NaN, and one
      // NaN pixel blacks out the frame through bloom)
      float edge = pow(clamp(1.0 - vFacing, 0.0, 1.0), 2.5);
      col = vec3(0.5, 0.68, 1.0) * (0.04 + 0.55 * edge);
      // Rim glow, deeper jellies only, flaring with each stroke
      float deep = 1.0 - smoothstep(-34.0, -22.0, vWorldY);
      float rim = smoothstep(0.82, 1.0, vAlong);
      col += vec3(0.35, 0.45, 1.0) * rim * deep * (0.25 + 0.9 * vPulse);
    } else {
      // Tentacles and arms: thin threads fading toward their tips
      float base = vPart > 1.5 ? 0.16 : 0.11;
      col = vec3(0.6, 0.7, 1.0) * base * (1.0 - vAlong * 0.8);
    }
    // Additive: fog by visibility, never toward the fog colour
    float visibility = exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(col * visibility, 1.0);
  }
`;

export function Jellyfish() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);

  const jellies = useMemo(() => {
    const all = layoutJellies();
    return quality === 'low' ? all.filter((_, i) => i % 2 === 0) : all;
  }, [quality]);

  const geometry = useMemo(() => {
    const g = jellyGeometry();
    const pulse = new THREE.InstancedBufferAttribute(new Float32Array(jellies.length), 1);
    pulse.setUsage(THREE.DynamicDrawUsage);
    const seeds = new Float32Array(jellies.length);
    jellies.forEach((j, i) => (seeds[i] = j.wander * 3.1));
    g.setAttribute('aPulse', pulse);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    return g;
  }, [jellies]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uFogDensity: { value: 0.02 } }),
    [],
  );
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock, scene }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const t = clock.getElapsedTime();
    uniforms.uTime.value = t;
    if (scene.fog instanceof THREE.FogExp2)
      uniforms.uFogDensity.value = scene.fog.density;

    const pulse = geometry.getAttribute('aPulse') as THREE.InstancedBufferAttribute;
    jellies.forEach((j, i) => {
      const [x, y, z] = jellyPositionAt(j, t);
      dummy.position.set(x, y, z);
      // A slow lean as the water carries it
      dummy.rotation.set(
        Math.sin(t * 0.2 + j.wander) * 0.18,
        j.wander,
        Math.cos(t * 0.17 + j.wander) * 0.18,
      );
      dummy.scale.setScalar(j.radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      pulse.setX(i, contractionAt(t / j.period + j.offset));
    });
    mesh.instanceMatrix.needsUpdate = true;
    pulse.needsUpdate = true;
  });

  if (!isUnderwater) return null;

  return (
    <instancedMesh
      key={jellies.length}
      ref={meshRef}
      args={[geometry, undefined, jellies.length]}
      frustumCulled={false}
    >
      <shaderMaterial
        vertexShader={JELLY_VERT}
        fragmentShader={JELLY_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
      />
    </instancedMesh>
  );
}
