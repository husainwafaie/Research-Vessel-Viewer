import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { underwaterAudio } from '@lib/underwaterAudio';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import {
  BUBBLE_ACCEL,
  BUBBLE_COUNT,
  DURATION,
  FIRST_DELAY,
  HERRING_LENGTH,
  LUNGE_AT,
  herringAt,
  netBubbles,
  nextGap,
  planBubbleNet,
  whaleAt,
  whalePoint,
  type BubbleNetPlan,
  type Vec3,
} from './bubbleNet';
import { createFishGeometry } from './fishGeometry';
import { createFishMaterial } from './fishMaterial';
import { lungeWhaleMaterial, lungeWhaleUniforms } from './lungeWhaleModel';
import { WHALE_LENGTH, whaleGeometry } from './whaleModel';

/**
 * BubbleNetFeeding — now and then, three humpbacks bubble-net feed on a
 * shoal of herring ahead of the diver (bubbleNet.ts lays it all out).
 *
 * The whales are three meshes of the passing humpback's body with a
 * material that gapes (lungeWhaleModel.ts). The net is one draw of points
 * whose rise the vertex shader works out from each bubble's release
 * (mirroring bubbleAt), so a curtain of thousands costs nothing on the
 * CPU. The herring are an instanced school. Before the lunge the lead
 * whale gives a feeding call through the soundscape's call voice.
 *
 * Underwater only; surfacing or a vessel operation drops it, and the
 * first comes a while into a dive. Fewer bubbles and fish at low quality.
 */

const HERRING = { high: 360, low: 180 } as const;
const HERRING_ASPECT = 0.24;
const rand = Math.random;

export function BubbleNetFeeding() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  if (!isUnderwater) return null;
  return <Feeding key={quality} herringCount={HERRING[quality]} bubbleStride={quality === 'low' ? 2 : 1} />;
}

const bubbleVertex = /* glsl */ `
  attribute vec3 aSpawn;
  attribute float aBorn;
  attribute float aRise;
  attribute float aSeed;
  attribute float aSize;
  uniform float uTime;
  uniform float uScale;
  uniform float uFogDensity;
  varying float vAlpha;
  void main() {
    float age = uTime - aBorn;
    float y = aSpawn.y + aRise * age + ${(0.5 * BUBBLE_ACCEL).toFixed(4)} * age * age;
    if (age < 0.0 || y > 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      return;
    }
    vec3 p = vec3(aSpawn.x + 0.12 * sin(age * 3.1 + aSeed), y, aSpawn.z + 0.12 * cos(age * 2.7 + aSeed));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // Bubbles swell as the pressure falls on the way up
    float size = aSize * (1.0 + 0.8 * clamp(age / 12.0, 0.0, 1.0));
    gl_PointSize = size * uScale / max(-mv.z, 0.1);
    float d = -mv.z;
    vAlpha = exp(-uFogDensity * uFogDensity * d * d) * smoothstep(0.0, 0.5, age) * (1.0 - smoothstep(-0.5, 0.0, y));
  }
`;

const bubbleFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = length(q);
    if (r > 1.0) discard;
    // A bright rim, a faint body, and a highlight up toward the light
    float rim = smoothstep(0.5, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r));
    float body = 0.22 * (1.0 - r * r);
    float glint = (1.0 - smoothstep(0.0, 0.3, length(q - vec2(-0.3, -0.34)))) * 0.6;
    gl_FragColor = vec4(vec3(0.72, 0.9, 1.0) * (rim * 0.6 + body + glint) * vAlpha * 0.7, 1.0);
  }
`;

interface Run {
  plan: BubbleNetPlan;
  t: number;
  called: boolean;
}

function Feeding({ herringCount, bubbleStride }: { herringCount: number; bubbleStride: number }) {
  const whaleGeom = useMemo(() => whaleGeometry(), []);
  const whales = useMemo(
    () =>
      [0, 1, 2].map(() => {
        const uniforms = lungeWhaleUniforms();
        return { uniforms, material: lungeWhaleMaterial(uniforms) };
      }),
    [],
  );

  const maxBubbles = Math.ceil(BUBBLE_COUNT / bubbleStride);
  const bubbleGeom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxBubbles * 3), 3));
    g.setAttribute('aSpawn', new THREE.BufferAttribute(new Float32Array(maxBubbles * 3), 3));
    for (const name of ['aBorn', 'aRise', 'aSeed', 'aSize']) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(maxBubbles), 1));
    }
    g.setDrawRange(0, 0);
    return g;
  }, [maxBubbles]);
  const bubbleUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uScale: { value: 400 }, uFogDensity: { value: 0.02 } }),
    [],
  );
  const bubbleMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: bubbleVertex,
        fragmentShader: bubbleFragment,
        uniforms: bubbleUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [bubbleUniforms],
  );

  const fishUniforms = useRef<Record<string, THREE.IUniform> | null>(null);
  const fishGeom = useMemo(() => {
    const g = createFishGeometry(1, HERRING_ASPECT);
    const r = mulberry32(17);
    const phases = Float32Array.from({ length: herringCount }, () => r() * Math.PI * 2);
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    return g;
  }, [herringCount]);
  const fishMaterial = useMemo(
    () =>
      createFishMaterial({ name: 'herring', color: '#d3dee6', tailFreq: 18, bodyAspect: HERRING_ASPECT }, (u) => {
        fishUniforms.current = u;
      }),
    [],
  );

  useEffect(
    () => () => {
      whaleGeom.dispose();
      whales.forEach((w) => w.material.dispose());
      bubbleGeom.dispose();
      bubbleMaterial.dispose();
      fishGeom.dispose();
      fishMaterial.dispose();
    },
    [whaleGeom, whales, bubbleGeom, bubbleMaterial, fishGeom, fishMaterial],
  );

  const whaleRefs = useRef<(THREE.Mesh | null)[]>([]);
  const bubblesRef = useRef<THREE.Points>(null);
  const shoalRef = useRef<THREE.InstancedMesh>(null);
  const run = useRef<Run | null>(null);
  const wait = useRef(FIRST_DELAY);
  const tmp = useMemo(() => ({ forward: new THREE.Vector3(), dummy: new THREE.Object3D() }), []);

  // Leaving off for an operation (the flight could put the camera in it):
  // drop it, and plan none until the operation ends
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    if (operation) {
      run.current = null;
      wait.current = FIRST_DELAY;
    }
  }, [operation]);

  const loadBubbles = (plan: BubbleNetPlan) => {
    const all = netBubbles(plan);
    const spawn = bubbleGeom.getAttribute('aSpawn') as THREE.BufferAttribute;
    const born = bubbleGeom.getAttribute('aBorn') as THREE.BufferAttribute;
    const rise = bubbleGeom.getAttribute('aRise') as THREE.BufferAttribute;
    const seed = bubbleGeom.getAttribute('aSeed') as THREE.BufferAttribute;
    const size = bubbleGeom.getAttribute('aSize') as THREE.BufferAttribute;
    const position = bubbleGeom.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (let k = 0; k < all.length && n < maxBubbles; k += bubbleStride) {
      const b = all[k];
      spawn.setXYZ(n, ...b.spawn);
      position.setXYZ(n, ...b.spawn);
      born.setX(n, b.born);
      rise.setX(n, b.rise);
      seed.setX(n, b.seed);
      size.setX(n, b.size * (bubbleStride > 1 ? 1.25 : 1));
      n++;
    }
    for (const a of [spawn, born, rise, seed, size, position]) a.needsUpdate = true;
    bubbleGeom.setDrawRange(0, n);
  };

  useFrame(({ camera, scene, size, gl }, delta) => {
    const dt = Math.min(delta, 0.1);
    const bubbles = bubblesRef.current;
    const shoal = shoalRef.current;
    if (!bubbles || !shoal) return;
    if (fishUniforms.current) fishUniforms.current.uTime.value += dt;

    let r = run.current;
    if (!r) {
      bubbles.visible = false;
      shoal.visible = false;
      whaleRefs.current.forEach((m) => m && (m.visible = false));
      if (useOperationStore.getState().operation) return;
      wait.current -= dt;
      if (wait.current > 0) return;
      camera.getWorldDirection(tmp.forward);
      const plan = planBubbleNet(camera.position.toArray(), tmp.forward.toArray(), herringCount, rand);
      loadBubbles(plan);
      r = run.current = { plan, t: 0, called: false };
    }

    r.t += dt;
    const t = r.t;
    if (t >= DURATION) {
      run.current = null;
      wait.current = nextGap(rand);
      return;
    }
    const { plan } = r;

    // ── The whales ──
    const heads: Vec3[] = [];
    whales.forEach((w, i) => {
      const mesh = whaleRefs.current[i];
      if (!mesh) return;
      const pose = whaleAt(plan, i, t);
      mesh.visible = true;
      mesh.position.set(...pose.position);
      mesh.quaternion.set(...pose.quaternion);
      w.uniforms.uSwimTime.value += dt * (0.5 + 0.9 * pose.stroke);
      w.uniforms.uStroke.value = 0.25 + 0.75 * pose.stroke;
      w.uniforms.uGape.value = pose.gape;
      heads.push(whalePoint(pose, [0, 0, -WHALE_LENGTH / 2]));
    });

    // The lead's feeding call, as they gather for the lunge
    if (!r.called && t > LUNGE_AT - 7) {
      r.called = true;
      const near = camera.position.distanceTo(new THREE.Vector3(plan.centre[0], -12, plan.centre[2]));
      underwaterAudio.sing(1 - Math.min(near / 70, 1));
    }

    // ── The net ──
    bubbles.visible = true;
    bubbleUniforms.uTime.value = t;
    const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 50;
    bubbleUniforms.uScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    if (scene.fog instanceof THREE.FogExp2) bubbleUniforms.uFogDensity.value = scene.fog.density;

    // ── The herring ──
    shoal.visible = true;
    const { dummy } = tmp;
    plan.herring.forEach((f, k) => {
      const h = herringAt(plan, f, t, heads);
      dummy.position.set(...h.position);
      dummy.lookAt(h.position[0] + h.facing[0], h.position[1] + h.facing[1], h.position[2] + h.facing[2]);
      dummy.scale.setScalar(h.visible ? HERRING_LENGTH * (0.6 + 0.4 * h.fade) : 0);
      dummy.updateMatrix();
      shoal.setMatrixAt(k, dummy.matrix);
    });
    shoal.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      {whales.map((w, i) => (
        <mesh
          key={i}
          ref={(m) => {
            whaleRefs.current[i] = m;
          }}
          geometry={whaleGeom}
          material={w.material}
          visible={false}
          frustumCulled={false}
        />
      ))}
      <points ref={bubblesRef} geometry={bubbleGeom} material={bubbleMaterial} visible={false} frustumCulled={false} />
      <instancedMesh
        ref={shoalRef}
        args={[fishGeom, fishMaterial, herringCount]}
        visible={false}
        frustumCulled={false}
      />
    </>
  );
}
