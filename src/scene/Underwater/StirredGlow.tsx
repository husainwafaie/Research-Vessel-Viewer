import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { wakeSparks } from './wakeSparks';

/**
 * StirredGlow — draws the shared pool of stirred bioluminescence, and stirs
 * it with the camera: push the view through the deep water and the dark
 * ahead of it lights up in blue sparks, more the faster it moves. Other
 * emitters (the ROV's thrusters) spawn into the same pool.
 *
 * Sparks appear only in the deep band (below ~25 display metres), where
 * the water is dark enough to see them, fading in with the same depth
 * curve as the Drifters. Peak brightness clears the bloom threshold.
 */

// Camera speed (units/s) below which the water stays dark: orbit damping,
// the buoyancy sway, and gently following the ROV shouldn't light it up
const STIR_THRESHOLD = 2;
const SPARKS_PER_UNIT_SPEED = 30;
const MAX_CAMERA_RATE = 260;
// Deep band, as Drifters
const BAND_TOP = -9;

const SPARK_VERT = /* glsl */ `
  uniform float uPixelScale;
  attribute float aBrightness;
  varying float vBrightness;
  varying float vWorldY;
  void main() {
    vBrightness = aBrightness;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldY = world.y;
    vec4 mv = viewMatrix * world;
    // Dead sparks collapse to nothing rather than drawing at zero alpha
    gl_PointSize = aBrightness > 0.0 ? 0.22 * uPixelScale / -mv.z : 0.0;
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAG = /* glsl */ `
  uniform float uDepthFade;
  varying float vBrightness;
  varying float vWorldY;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    // Pin-point core in a soft halo: reads as glow, not as a lit particle
    float core = exp(-r * r * 40.0);
    float halo = exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r));
    float yFade = 1.0 - smoothstep(-14.0, -9.0, vWorldY);
    // Saturated blue, like Noctiluca; the core runs hot enough to bloom
    // (kept below ~1.3: ACES tone mapping bleaches anything hotter to white)
    vec3 col = vec3(0.03, 0.3, 1.0) * halo * 0.9 + vec3(0.2, 0.6, 1.0) * core * 1.3;
    gl_FragColor = vec4(col * vBrightness * uDepthFade * yFade, 1.0);
  }
`;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function StirredGlow() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(wakeSparks.positions, 3).setUsage(THREE.DynamicDrawUsage);
    const bright = new THREE.BufferAttribute(wakeSparks.brightness, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos);
    g.setAttribute('aBrightness', bright);
    return g;
  }, []);
  const uniforms = useMemo(() => ({ uPixelScale: { value: 600 }, uDepthFade: { value: 0 } }), []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  // A fresh dive starts from dark water
  useEffect(() => {
    if (!isUnderwater) wakeSparks.clear();
  }, [isUnderwater]);

  const scratch = useMemo(
    () => ({ last: new THREE.Vector3(), has: false, dir: new THREE.Vector3() }),
    [],
  );

  useFrame(({ camera, size, gl }, delta) => {
    if (!isUnderwater || delta <= 0) {
      scratch.has = false;
      return;
    }

    // ── Stir with the camera
    const cam = camera.position;
    const speed = scratch.has ? cam.distanceTo(scratch.last) / delta : 0;
    scratch.last.copy(cam);
    scratch.has = true;

    const lowQuality = useUIStore.getState().quality === 'low';
    const rate = Math.min(MAX_CAMERA_RATE, (speed - STIR_THRESHOLD) * SPARKS_PER_UNIT_SPEED) * (lowQuality ? 0.5 : 1);
    const n = cam.y < BAND_TOP ? wakeSparks.quota('camera', rate, delta) : 0;
    if (n > 0) {
      for (let i = 0; i < n; i++) {
        // Somewhere in the view ahead, 2–10 units out
        scratch.dir
          .set((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.7, -1)
          .normalize()
          .applyQuaternion(camera.quaternion);
        const d = 2 + Math.random() * 8;
        wakeSparks.spawn(
          cam.x + scratch.dir.x * d,
          cam.y + scratch.dir.y * d,
          cam.z + scratch.dir.z * d,
          (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.6,
        );
      }
    }

    wakeSparks.update(delta);
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('aBrightness').needsUpdate = true;

    uniforms.uDepthFade.value = smoothstep(20, 35, useSceneStore.getState().cameraDepth);
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
    uniforms.uPixelScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  });

  if (!isUnderwater) return null;

  return (
    // Sparks are spread wherever emitters went — no meaningful bounds
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        vertexShader={SPARK_VERT}
        fragmentShader={SPARK_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
