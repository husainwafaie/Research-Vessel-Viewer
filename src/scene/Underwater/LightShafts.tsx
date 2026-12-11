import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { mulberry32 } from '@lib/random';
import {
  SUN_DIRECTION,
  SUN_ELEVATION_DEG,
  UNDERWATER_LIGHT_DIRECTION,
} from '@scene/Environment/sunConfig';
import { getSeaScales, MAX_WAVE_CURVATURE, waveCurvature } from '@scene/Environment/oceanWaves';

/**
 * LightShafts — crepuscular rays ("god rays") under the surface.
 *
 * Real underwater rays are sunlight focused by surface waves, so they share
 * four properties this field reproduces:
 *   - brightness set by the swell overhead: each ray samples the shared
 *     wave field's curvature at its entry point every frame. Troughs are
 *     concave — converging lenses — and brighten the ray beneath; crests
 *     spread the light. As swells pass, bands of rays pulse in step with
 *     the surface the viewer can see
 *   - all parallel, along the sun's REFRACTED direction (Snell's law bends
 *     a 50°-elevation sun to ~29° from vertical) — not individually tilted
 *   - faint, and absorbed exponentially with depth as light travels down
 *   - fading to nothing with distance, like everything else in the fog
 *
 * One InstancedMesh of open cylinders (single draw call), placed once from a
 * seeded PRNG. Additive blending: each ray only adds light, and distance
 * fade multiplies by fog VISIBILITY — blending toward the fog colour, as
 * opaque objects do, would make distant additive rays brighter, not dimmer.
 */

const RAY_COUNT = 40;
const RAY_LENGTH = 70;
const FIELD_RADIUS_MIN = 6;
const FIELD_RADIUS_MAX = 70;
/** Per-unit-depth absorption: brightness × e^(y · k), y ≤ 0. */
const DEPTH_ATTENUATION = 0.045;

// ── Hull shadow ────────────────────────────────────────────────────────────
// The ship blocks the sun, so no rays enter the water where it shades the
// surface: its waterline footprint (beam ~16.5, length ~64, a margin added)
// plus the shadow of the superstructure, cast away from the sun by
// height / tan(elevation).
const HULL_HALF_BEAM = 10;
const HULL_HALF_LENGTH = 34;
const SUPERSTRUCTURE_HEIGHT = 12;
const SHADOW_OFFSET = (() => {
  const reach =
    SUPERSTRUCTURE_HEIGHT / Math.tan(THREE.MathUtils.degToRad(SUN_ELEVATION_DEG));
  const away = new THREE.Vector2(-SUN_DIRECTION.x, -SUN_DIRECTION.z).normalize();
  return away.multiplyScalar(reach);
})();

function inFootprint(x: number, z: number): boolean {
  return (x / HULL_HALF_BEAM) ** 2 + (z / HULL_HALF_LENGTH) ** 2 < 1;
}

/** True where the vessel shades the water surface from the sun. */
function inHullShadow(x: number, z: number): boolean {
  return (
    inFootprint(x, z) || inFootprint(x - SHADOW_OFFSET.x, z - SHADOW_OFFSET.y)
  );
}

/**
 * Ray brightness from surface curvature: 1 + gain·(∇²h / max), floored so a
 * ray under a crest dims rather than vanishes, and scaled so the average
 * matches the old fixed flicker (~0.6).
 */
const FOCUS_GAIN = 1.8;
function focusFactor(curvature: number): number {
  // Calm seas focus less, physically; rough ones are normalised back to the
  // reference contrast rather than blowing the rays out
  const norm = MAX_WAVE_CURVATURE * Math.max(1, getSeaScales().amplitude);
  return 0.6 * Math.max(0.15, 1 + FOCUS_GAIN * (curvature / norm));
}

/** Peak sway, as horizontal shear per unit depth (≈ radians of tilt). */
const SWAY_AMPLITUDE = 0.035;

const RAY_VERT = /* glsl */ `
  uniform vec2 uSway;

  attribute float aIntensity;
  attribute float aFocus;

  varying float vIntensity;
  varying float vWorldY;
  varying vec3  vNormalW;
  varying vec3  vViewDirW;

  #include <fog_pars_vertex>

  void main() {
    mat4 world = modelMatrix * instanceMatrix;
    vec4 worldPos = world * vec4(position, 1.0);
    // Surface waves steer the refracted light: shear proportional to depth
    // tilts every ray together while their surface entry points stay put
    worldPos.xz += uSway * min(worldPos.y, 0.0);
    vWorldY = worldPos.y;
    // Instances scale x/z equally, so mat3(world) keeps radial normals radial
    vNormalW = normalize(mat3(world) * normal);
    vViewDirW = normalize(cameraPosition - worldPos.xyz);
    vIntensity = aIntensity * aFocus;

    vec4 mvPosition = viewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;

    #include <fog_vertex>
  }
`;

const RAY_FRAG = /* glsl */ `
  uniform vec3  uColor;
  uniform float uAttenuation;

  varying float vIntensity;
  varying float vWorldY;
  varying vec3  vNormalW;
  varying vec3  vViewDirW;

  #include <fog_pars_fragment>

  void main() {
    // |n·v| approximates the ray's path length through the beam: bright
    // through the middle, zero at the silhouette edge
    float thickness = abs(dot(normalize(vNormalW), normalize(vViewDirW)));

    // Absorbed on the way down; softened where it leaves the surface
    float depthFade = exp(vWorldY * uAttenuation);
    float entryFade = 1.0 - smoothstep(-2.0, 0.0, vWorldY);

    #if defined( USE_FOG ) && defined( FOG_EXP2 )
      float fogVisibility = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogVisibility = 1.0;
    #endif

    float alpha = vIntensity * thickness * depthFade * entryFade * fogVisibility;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

interface RayField {
  matrices: THREE.Matrix4[];
  intensities: Float32Array;
  /** Surface entry points (x, z) — where each ray samples the swell. */
  entries: Float32Array;
}

/** Deterministic ray layout: surface entry points + per-ray brightness. */
function buildRayField(): RayField {
  const rand = mulberry32(0x6a7e5a1f);
  const dir = UNDERWATER_LIGHT_DIRECTION;
  // Cylinder axis is local Y; point its bottom (−Y) along the light
  const orient = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    dir,
  );

  const matrices: THREE.Matrix4[] = [];
  const intensities = new Float32Array(RAY_COUNT);
  const entries = new Float32Array(RAY_COUNT * 2);

  for (let i = 0; i < RAY_COUNT; i++) {
    // Rejection-sample entry points outside the hull's shadow (seeded, so
    // the layout stays deterministic)
    let entry: THREE.Vector3;
    do {
      const angle = rand() * Math.PI * 2;
      const r =
        FIELD_RADIUS_MIN + Math.sqrt(rand()) * (FIELD_RADIUS_MAX - FIELD_RADIUS_MIN);
      entry = new THREE.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);
    } while (inHullShadow(entry.x, entry.z));
    // Centre the cylinder half its length down the light path
    const centre = entry.clone().addScaledVector(dir, RAY_LENGTH / 2);
    const width = 0.5 + rand() * 1.4;

    matrices.push(
      new THREE.Matrix4().compose(centre, orient, new THREE.Vector3(width, 1, width)),
    );
    intensities[i] = 0.05 + rand() * 0.07;
    entries[i * 2] = entry.x;
    entries[i * 2 + 1] = entry.z;
  }

  return { matrices, intensities, entries };
}

const RAY_FIELD = buildRayField();

export function LightShafts() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => {
    // Slight taper: wave-focused beams spread a little with depth
    const geo = new THREE.CylinderGeometry(0.8, 1, RAY_LENGTH, 12, 1, true);
    geo.setAttribute(
      'aIntensity',
      new THREE.InstancedBufferAttribute(RAY_FIELD.intensities, 1),
    );
    const focus = new THREE.InstancedBufferAttribute(new Float32Array(RAY_COUNT).fill(1), 1);
    focus.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFocus', focus);
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RAY_VERT,
        fragmentShader: RAY_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uColor: { value: new THREE.Color('#9fdcff') },
            uAttenuation: { value: DEPTH_ATTENUATION },
            uSway: { value: new THREE.Vector2() },
          },
        ]),
      }),
    [],
  );

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    // Focusing by the swell overhead (same clock as Ocean and WaterSurface)
    const focus = geometry.getAttribute('aFocus') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < RAY_COUNT; i++) {
      const c = waveCurvature(RAY_FIELD.entries[i * 2], RAY_FIELD.entries[i * 2 + 1], t);
      focus.setX(i, focusFactor(c));
    }
    focus.needsUpdate = true;
    // Slow, never-repeating wander of the shared ray angle
    (material.uniforms.uSway.value as THREE.Vector2).set(
      SWAY_AMPLITUDE * (Math.sin(t * 0.21) + 0.5 * Math.sin(t * 0.47 + 1.3)) / 1.5,
      SWAY_AMPLITUDE * (Math.cos(t * 0.17 + 0.6) + 0.5 * Math.cos(t * 0.39)) / 1.5,
    );
  });

  // R3F only calls InstancedMesh.dispose() on unmount — free the
  // args-passed geometry/material explicitly to avoid a per-dive GPU leak
  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    RAY_FIELD.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
  }, [isUnderwater]); // re-place after each remount (self-gate below)

  if (!isUnderwater) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, RAY_COUNT]}
      // Instances span the whole field — the origin-centred bounding
      // sphere would wrongly cull them
      frustumCulled={false}
    />
  );
}
