import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { COUNT_HIGH, COUNT_LOW, combJellyAt, layoutCombJellies } from './combJellyDrift';

/**
 * CombJellies — sea gooseberries drifting round the diver (where in
 * combJellyDrift.ts), one InstancedMesh for all of them.
 *
 * A clear oval body, nearly invisible but for its edge; eight comb rows
 * down its sides, rows of fused cilia that beat in waves running down the
 * animal and split the light into running rainbows (not their own light,
 * so they shimmer rather than glow); and two long fine tentacles trailing
 * below, swaying with the water. Additive like the jellyfish, and fogged
 * the same way, by visibility.
 */

const ROWS = 8;
const ROW_SEGMENTS = 22;
const TENTACLE = 3.6;

/** Body: unit length along y (mouth up, at +0.5), aboral pole at −0.5. */
function bodyRadius(u: number): number {
  // u: 0 aboral pole → 1 mouth
  return 0.33 * Math.sin(Math.PI * (0.04 + 0.92 * u)) ** 0.8;
}

function combJellyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, part: number, along: (p: THREE.Vector3) => number) => {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    const pos = g.getAttribute('position');
    const parts_ = new Float32Array(pos.count).fill(part);
    const alongs = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) alongs[i] = along(v.fromBufferAttribute(pos, i));
    g.setAttribute('aPart', new THREE.BufferAttribute(parts_, 1));
    g.setAttribute('aAlong', new THREE.BufferAttribute(alongs, 1));
    parts.push(g.index ? g.toNonIndexed() : g);
  };

  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    profile.push(new THREE.Vector2(bodyRadius(u), u - 0.5));
  }
  tag(new THREE.LatheGeometry(profile, 20), 0, (p) => p.y + 0.5);

  // Comb rows: from near the aboral pole most of the way to the mouth,
  // standing just proud of the body. aAlong runs pole → mouth.
  for (let r = 0; r < ROWS; r++) {
    const a = ((r + 0.5) / ROWS) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= ROW_SEGMENTS; k++) {
      const u = 0.1 + (k / ROW_SEGMENTS) * 0.72;
      const rad = bodyRadius(u) + 0.022;
      pts.push(new THREE.Vector3(Math.cos(a) * rad, u - 0.5, Math.sin(a) * rad));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const g = new THREE.TubeGeometry(curve, ROW_SEGMENTS * 2, 0.03, 4, false);
    tag(g, 1, (p) => (p.y + 0.5 - 0.1) / 0.72);
  }

  // Two tentacles from the sides, trailing down. aAlong runs root → tip.
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.012, 0.004, TENTACLE, 3, 24, true)
      .translate(0, -TENTACLE / 2, 0)
      .translate(s * 0.2, -0.05, 0);
    tag(g, 2, (p) => Math.min(1, Math.max(0, (-0.05 - p.y) / TENTACLE)));
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

const VERT = /* glsl */ `
  uniform float uTime;
  attribute float aPart;
  attribute float aAlong;
  attribute float aFade;
  attribute float aSeed;
  varying float vPart;
  varying float vAlong;
  varying float vFacing;
  varying float vFogDepth;
  varying float vFade;
  varying float vSeed;

  void main() {
    vec3 p = position;
    if (aPart > 1.5) {
      // Tentacles sway, a wave running down them, more toward the tips
      float w = uTime * 0.7 - aAlong * 4.0 + aSeed;
      float amp = aAlong * aAlong * 0.9;
      p.x += sin(w) * amp;
      p.z += cos(w * 0.8 + 1.1) * amp;
    }
    mat4 model = modelMatrix * instanceMatrix;
    vec4 world = model * vec4(p, 1.0);
    vec3 n = normalize(mat3(model) * normal);
    vFacing = abs(dot(n, normalize(cameraPosition - world.xyz)));
    vPart = aPart;
    vAlong = aAlong;
    vFade = aFade;
    vSeed = aSeed;
    vec4 mv = viewMatrix * world;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFogDensity;
  varying float vPart;
  varying float vAlong;
  varying float vFacing;
  varying float vFogDepth;
  varying float vFade;
  varying float vSeed;

  vec3 rainbow(float h) {
    return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67)));
  }

  void main() {
    vec3 col;
    if (vPart < 0.5) {
      // Clear jelly: faint face-on, a bright rim at its silhouette
      float edge = pow(clamp(1.0 - vFacing, 0.0, 1.0), 2.2);
      col = vec3(0.6, 0.75, 1.0) * (0.03 + 0.4 * edge);
    } else if (vPart < 1.5) {
      // Comb rows: beat waves running pole → mouth, each split into a
      // rainbow that shifts with the angle of view
      float beat = pow(0.5 + 0.5 * sin(vAlong * 28.0 - uTime * 11.0 + vSeed), 4.0);
      vec3 hue = rainbow(vAlong * 1.4 - uTime * 0.8 + vSeed + vFacing * 0.7);
      col = hue * (0.18 + 1.5 * beat);
    } else {
      col = vec3(0.75, 0.82, 1.0) * 0.13 * (1.0 - vAlong * 0.75);
    }
    float visibility = exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(col * visibility * vFade, 1.0);
  }
`;

export function CombJellies() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Swarm key={quality} count={quality === 'low' ? COUNT_LOW : COUNT_HIGH} />;
}

function Swarm({ count }: { count: number }) {
  const jellies = useMemo(() => layoutCombJellies(count), [count]);
  const geometry = useMemo(() => {
    const g = combJellyGeometry();
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    fade.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFade', fade);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from(jellies, (j) => j.seed), 1));
    return g;
  }, [count, jellies]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uFogDensity: { value: 0.02 } }), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [uniforms],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock, camera, scene }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const t = clock.elapsedTime;
    uniforms.uTime.value = t;
    if (scene.fog instanceof THREE.FogExp2) uniforms.uFogDensity.value = scene.fog.density;
    const cam = camera.position.toArray();
    const fade = geometry.getAttribute('aFade') as THREE.InstancedBufferAttribute;
    jellies.forEach((j, i) => {
      const s = combJellyAt(j, t, cam);
      dummy.position.set(...s.position);
      dummy.rotation.set(s.lean[0], s.spin, s.lean[1]);
      dummy.scale.setScalar(s.fade > 0 ? j.size : 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      fade.setX(i, s.fade);
    });
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  });

  return <instancedMesh ref={meshRef} args={[geometry, material, count]} frustumCulled={false} />;
}
