import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { WAVES_GLSL, createWaveUniforms, waveHeight, writeWaveUniforms } from '@scene/Environment/oceanWaves';
import { SprayPool, createSprayMaterial, updateSprayScale } from '@scene/Vessel/sprayMaterial';
import { underwaterAudio } from '@lib/underwaterAudio';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import {
  BUBBLE_ACCEL,
  BUBBLE_COUNT,
  DURATION,
  FIRST_DELAY,
  FIZZ_LIFE,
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
 * From the deck it plays too: the net shows as a ring of white water
 * boiling up where its bubbles reach the surface (the same bubbles, a
 * second draw that sits each one on the waves for a few seconds after it
 * surfaces), then the three heads burst up through it, jaws agape, in a
 * burst of spray, water sheeting off them, and crash back down.
 *
 * Changing medium or a vessel operation drops it, and the first comes a
 * while after. Fewer bubbles and fish at low quality.
 */

const HERRING = { high: 900, low: 400 } as const;
const HERRING_ASPECT = 0.24;
const rand = Math.random;

export function BubbleNetFeeding() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  // Remounted on changing medium, so a feed never carries across it
  return (
    <Feeding
      key={`${quality}-${isUnderwater}`}
      herringCount={HERRING[quality]}
      bubbleStride={quality === 'low' ? 2 : 1}
    />
  );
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
  varying float vFine;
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
    float px = size * uScale / max(-mv.z, 0.1);
    // Fine bubbles drawn no smaller than a soft dot a couple of pixels
    // across, dimmed to keep their light, so the mist does not vanish
    // between pixels; the big ones keep their rim
    gl_PointSize = max(px, 2.0);
    vFine = 1.0 - smoothstep(3.0, 7.0, px);
    float d = -mv.z;
    vAlpha = exp(-uFogDensity * uFogDensity * d * d) * smoothstep(0.0, 0.5, age) * (1.0 - smoothstep(-0.5, 0.0, y))
           * min(1.0, px / 2.0 + 0.25);
  }
`;

const bubbleFragment = /* glsl */ `
  varying float vAlpha;
  varying float vFine;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = length(q);
    if (r > 1.0) discard;
    // A bright rim, a faint body, and a highlight up toward the light;
    // a fine bubble is just a soft bright dot
    float rim = smoothstep(0.5, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r));
    float body = 0.22 * (1.0 - r * r);
    float glint = (1.0 - smoothstep(0.0, 0.3, length(q - vec2(-0.3, -0.34)))) * 0.6;
    float big = rim * 0.6 + body + glint;
    float fine = (1.0 - r * r) * 0.75;
    gl_FragColor = vec4(vec3(0.72, 0.9, 1.0) * mix(big, fine, vFine) * vAlpha * 0.7, 1.0);
  }
`;

// The surface fizz: each bubble from when it surfaces (the root of its
// rise, as surfacingTime) for FIZZ_LIFE seconds, riding the waves where it
// came up, a soft white patch that spreads and fades
const fizzVertex = /* glsl */ `
  attribute vec3 aSpawn;
  attribute float aBorn;
  attribute float aRise;
  attribute float aSeed;
  attribute float aSize;
  uniform float uTime;
  uniform float uWaveTime;
  uniform float uScale;
  varying float vAlpha;
  ${WAVES_GLSL}
  void main() {
    float a = ${(0.5 * BUBBLE_ACCEL).toFixed(4)};
    float rise = (-aRise + sqrt(aRise * aRise - 4.0 * a * aSpawn.y)) / (2.0 * a);
    float age = uTime - aBorn - rise;
    if (age < 0.0 || age > ${FIZZ_LIFE.toFixed(1)}) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      return;
    }
    vec2 xz = vec2(aSpawn.x + 0.12 * sin(rise * 3.1 + aSeed), aSpawn.z + 0.12 * cos(rise * 2.7 + aSeed));
    // Spreading out from where it broke, slowing
    float spread = 0.9 * (1.0 - exp(-age * 0.25));
    xz += vec2(sin(aSeed * 7.3), cos(aSeed * 7.3)) * spread;
    vec3 n;
    vec3 d = gerstnerDisplace(xz, uWaveTime, n);
    vec4 mv = modelViewMatrix * vec4(xz.x + d.x, d.y + 0.06, xz.y + d.z, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (0.35 + aSize * 4.0) * (0.6 + 0.6 * clamp(age / 2.0, 0.0, 1.0));
    gl_PointSize = max(size * uScale / max(-mv.z, 0.1), 1.5);
    float u = age / ${FIZZ_LIFE.toFixed(1)};
    vAlpha = smoothstep(0.0, 0.25, age) * (1.0 - u) * (1.0 - u);
  }
`;

const fizzFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    gl_FragColor = vec4(vec3(0.85, 0.92, 0.95) * (1.0 - r) * vAlpha * 0.32, 1.0);
  }
`;

/** Spray from the lunges, from the deck. */
const POOL = 3000;
const GRAVITY = 9.81;

interface Run {
  plan: BubbleNetPlan;
  t: number;
  called: boolean;
  /** Each whale's head: last height, and whether it has broken out. */
  headY: number[];
  out: boolean[];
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

  const surface = !useSceneStore.getState().isSubmerged;
  const waveUniforms = useMemo(() => createWaveUniforms(), []);
  const fizzUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uWaveTime: { value: 0 }, uScale: { value: 400 }, ...waveUniforms }),
    [waveUniforms],
  );
  const fizzMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: fizzVertex,
        fragmentShader: fizzFragment,
        uniforms: fizzUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [fizzUniforms],
  );
  const spray = useMemo(() => new SprayPool(POOL), []);
  const sprayMaterial = useMemo(() => createSprayMaterial(0.8), []);

  const fishUniforms = useRef<Record<string, THREE.IUniform> | null>(null);
  const fishGeom = useMemo(() => {
    const g = createFishGeometry(1, HERRING_ASPECT);
    const r = mulberry32(17);
    const phases = Float32Array.from({ length: herringCount }, () => r() * Math.PI * 2);
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    return g;
  }, [herringCount]);
  const rolls = useMemo(() => {
    const r = mulberry32(23);
    return Float32Array.from({ length: herringCount }, () => r() * Math.PI * 2);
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
      fizzMaterial.dispose();
      spray.dispose();
      sprayMaterial.dispose();
      fishGeom.dispose();
      fishMaterial.dispose();
    },
    [whaleGeom, whales, bubbleGeom, bubbleMaterial, fizzMaterial, spray, sprayMaterial, fishGeom, fishMaterial],
  );

  const whaleRefs = useRef<(THREE.Mesh | null)[]>([]);
  const bubblesRef = useRef<THREE.Points>(null);
  const fizzRef = useRef<THREE.Points>(null);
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

  // A burst of spray at (x, y, z): `n` drops thrown up at `up` and out
  const burst = (x: number, y: number, z: number, n: number, up: number, out: number, radius: number) => {
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2;
      const r = radius * Math.sqrt(rand());
      const o = out * (0.3 + rand() * 0.9);
      spray.spawn(
        x + Math.cos(a) * r,
        y,
        z + Math.sin(a) * r,
        Math.cos(a) * o,
        up * (0.35 + rand() * 0.8),
        Math.sin(a) * o,
        0.9 + rand() * 0.9,
      );
    }
  };

  useFrame(({ camera, scene, size, gl, clock }, delta) => {
    const dt = Math.min(delta, 0.1);
    const bubbles = bubblesRef.current;
    const fizz = fizzRef.current;
    const shoal = shoalRef.current;
    if (!bubbles || !fizz || !shoal) return;
    if (fishUniforms.current) fishUniforms.current.uTime.value += dt;
    const time = clock.elapsedTime;
    const seaAt = (x: number, z: number) => waveHeight(x, z, time);
    if (surface) {
      updateSprayScale(sprayMaterial, gl.domElement);
      spray.step(dt, GRAVITY, 0.6, seaAt);
    }

    let r = run.current;
    if (!r) {
      bubbles.visible = false;
      fizz.visible = false;
      shoal.visible = false;
      whaleRefs.current.forEach((m) => m && (m.visible = false));
      if (useOperationStore.getState().operation) return;
      wait.current -= dt;
      if (wait.current > 0) return;
      camera.getWorldDirection(tmp.forward);
      const plan = planBubbleNet(camera.position.toArray(), tmp.forward.toArray(), herringCount, rand);
      loadBubbles(plan);
      r = run.current = { plan, t: 0, called: false, headY: [-99, -99, -99], out: [false, false, false] };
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
      const head = whalePoint(pose, [0, 0, -WHALE_LENGTH / 2]);
      heads.push(head);
      if (surface && r) {
        // Breaking out: a burst where the head comes up through the sea;
        // falling back: the crash where the body slaps down; and while
        // it stands clear, water pouring off it
        const sea = seaAt(head[0], head[2]);
        if (!r.out[i] && r.headY[i] < sea && head[1] >= sea) {
          r.out[i] = true;
          burst(head[0], sea, head[2], 420, 8, 2.6, 1.8);
        }
        const mid = pose.position;
        const seaMid = seaAt(mid[0], mid[2]);
        if (r.out[i] && t > plan.peakAt[i] + 1.5 && mid[1] < seaMid + 0.3 && head[1] < seaMid + 1.2) {
          r.out[i] = false;
          burst(mid[0], seaMid, mid[2], 420, 6.5, 4.2, 3.2);
        }
        // White water churned up round the body where it stands through
        // the surface
        const tail = whalePoint(pose, [0, 0, WHALE_LENGTH / 2]);
        if (head[1] > sea && tail[1] < sea) {
          const f = (sea - tail[1]) / Math.max(head[1] - tail[1], 0.1);
          const wx = tail[0] + (head[0] - tail[0]) * f;
          const wz = tail[2] + (head[2] - tail[2]) * f;
          const n = Math.floor(dt * 160 + rand());
          for (let k = 0; k < n; k++) {
            const a = rand() * Math.PI * 2;
            const rr = 1.3 + rand() * 0.9;
            spray.spawn(wx + Math.cos(a) * rr, sea, wz + Math.sin(a) * rr, Math.cos(a) * (0.6 + rand()), 1.2 + rand() * 2.2, Math.sin(a) * (0.6 + rand()), 0.6 + rand() * 0.6);
          }
        }
        if (head[1] > sea + 0.5 && rand() < dt * 60) {
          const u = rand() * 0.55;
          const p = whalePoint(pose, [(rand() - 0.5) * 1.6, (rand() - 0.5) * 1.4, -WHALE_LENGTH * (0.5 - u)]);
          if (p[1] > seaAt(p[0], p[2]) + 0.3) spray.spawn(p[0], p[1], p[2], (rand() - 0.5) * 1.2, -0.5 - rand(), (rand() - 0.5) * 1.2, 0.8 + rand() * 0.6);
        }
        r.headY[i] = head[1];
      }
    });

    // The lead's feeding call, as they gather for the lunge
    if (!r.called && t > LUNGE_AT - 7) {
      r.called = true;
      const near = camera.position.distanceTo(new THREE.Vector3(plan.centre[0], -12, plan.centre[2]));
      underwaterAudio.sing(1 - Math.min(near / 70, 1));
    }

    // ── The net: the bubbles below, or their fizz on the surface ──
    const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 50;
    const scale = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    if (surface) {
      bubbles.visible = false;
      shoal.visible = false;
      fizz.visible = true;
      fizzUniforms.uTime.value = t;
      fizzUniforms.uWaveTime.value = time;
      fizzUniforms.uScale.value = scale;
      writeWaveUniforms(waveUniforms);
      return;
    }
    fizz.visible = false;
    bubbles.visible = true;
    bubbleUniforms.uTime.value = t;
    bubbleUniforms.uScale.value = scale;
    if (scene.fog instanceof THREE.FogExp2) bubbleUniforms.uFogDensity.value = scene.fog.density;

    // ── The herring ──
    shoal.visible = true;
    const { dummy } = tmp;
    plan.herring.forEach((f, k) => {
      const h = herringAt(plan, f, t, heads);
      dummy.position.set(...h.position);
      dummy.lookAt(h.position[0] + h.facing[0], h.position[1] + h.facing[1], h.position[2] + h.facing[2]);
      // Each fish rolls a little as it jostles in the ball, its flank now
      // and then tipping up to throw the light overhead back: the flicker
      // of silver that shows a bait ball from far off
      dummy.rotateZ(0.55 * Math.sin(t * 1.7 + rolls[k]) * Math.sin(t * 0.63 + rolls[k] * 1.9));
      dummy.scale.setScalar(h.visible ? HERRING_LENGTH * 1.15 * (0.6 + 0.4 * h.fade) : 0);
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
      <points ref={fizzRef} geometry={bubbleGeom} material={fizzMaterial} visible={false} frustumCulled={false} />
      {surface && <points geometry={spray.geometry} material={sprayMaterial} frustumCulled={false} />}
      <instancedMesh
        ref={shoalRef}
        args={[fishGeom, fishMaterial, herringCount]}
        visible={false}
        frustumCulled={false}
      />
    </>
  );
}
