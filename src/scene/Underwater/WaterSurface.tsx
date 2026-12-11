import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useUIStore } from '@store/ui.store';
import { useSceneStore } from '@store/scene.store';
import { SUN_DIRECTION } from '@scene/Environment/sunConfig';
import { FOG_GRADIENT_STOPS } from '@scene/Environment/directionalFog';
import {
  createWaveUniforms,
  SWELL_NORMAL_GAIN,
  WAVES_GLSL,
  writeWaveUniforms,
} from '@scene/Environment/oceanWaves';
import {
  createOceanGeometry,
  DEFAULT_OCEAN_GRID,
  LOW_OCEAN_GRID,
} from '@scene/Environment/oceanGeometry';

/**
 * WaterSurface — the underside of the ocean surface, seen from below.
 *
 * Renders Snell's window: light can only cross from water (n = 1.333) into
 * air while sin(incidence) · 1.333 < 1, i.e. within ~48.6° of the surface
 * normal. Looking up inside that cone you see the whole sky compressed into
 * a bright disc; outside it the surface is a total-internal-reflection
 * mirror of the water column below — tinted with the same directional fog
 * the rest of the scene uses, so it blends into the haze at the horizon
 * with no seam. Per pixel:
 *   1. the view ray hits a surface whose normal is perturbed by analytic
 *      travelling ripples (exact gradient of a sum of sines, no noise),
 *      so the window's rim wobbles the way it does in real footage
 *   2. GLSL refract() returns the transmitted ray — zero under TIR — which
 *      also places the refracted sun glint for free
 *   3. the window dims with camera depth (light absorbed on the way down)
 *      and the whole surface takes scene fog like every other object
 *
 * Opaque, rendered BackSide 0.2 under the Ocean surface (whose front face
 * is culled from below), on the same radial grid. Only mounted while
 * submerged.
 */

const SURFACE_VERT = /* glsl */ `
  uniform float uWaveTime;
  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;

  #include <fog_pars_vertex>
  ${WAVES_GLSL}

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    // The same Gerstner swell the ocean displaces — seen from below
    vec3 waveNormal;
    worldPos.xyz += gerstnerDisplace(worldPos.xz, uWaveTime, waveNormal);
    vWaveNormal = waveNormal;
    vWorldPos = worldPos.xyz;
    vec4 mvPosition = viewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;

    #include <fog_vertex>
  }
`;

const SURFACE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3  uSunDir;      // direction TO the sun, in air
  uniform vec3  uSkyColor;    // HDR sky radiance seen through the window

  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;

  #include <fog_pars_fragment>

  const float N_WATER = 1.333;

  // Small ripples riding on the swell: h = Σ aᵢ·sin(kᵢ·p + ωᵢt), tilting
  // the swell normal by its exact gradient ∇h = Σ aᵢ·kᵢ·cos(kᵢ·p + ωᵢt)
  vec3 rippleNormal(vec3 swellNormal, vec2 p, float t) {
    vec2 k1 = vec2( 0.31,  0.12); float a1 = 0.16;
    vec2 k2 = vec2(-0.17,  0.29); float a2 = 0.14;
    vec2 k3 = vec2( 0.62, -0.41); float a3 = 0.06;
    vec2 grad = a1 * k1 * cos(dot(k1, p) + t * 0.9)
              + a2 * k2 * cos(dot(k2, p) + t * 0.7)
              + a3 * k3 * cos(dot(k3, p) + t * 1.6);
    return normalize(swellNormal + vec3(-grad.x, 0.0, -grad.y));
  }

  void main() {
    vec3 view = normalize(vWorldPos - cameraPosition); // up toward surface
    vec3 swell = normalize(vWaveNormal);
    swell = normalize(vec3(swell.x * ${SWELL_NORMAL_GAIN.toFixed(2)}, swell.y, swell.z * ${SWELL_NORMAL_GAIN.toFixed(2)}));
    vec3 n = rippleNormal(swell, vWorldPos.xz, uTime);

    // Transmitted ray into air; refract() returns vec3(0) under TIR.
    // The normal must oppose the incident ray, hence −n.
    vec3 transmitted = refract(view, -n, N_WATER);
    float sinI = length(cross(view, n));
    float sinT = sinI * N_WATER;

    // Soft rim just inside the critical angle; transmission (and the sky it
    // shows) fades toward the rim, where the horizon is squeezed together
    float window = 1.0 - smoothstep(0.93, 1.0, sinT);
    float rim = smoothstep(0.55, 1.0, sinT);
    vec3 sky = uSkyColor * mix(1.0, 0.35, rim);

    // Refracted sun: a tight core plus a wider glow
    float sunAlign = max(dot(normalize(transmitted + 1e-5), uSunDir), 0.0);
    vec3 sun = vec3(1.0, 0.97, 0.9) * (pow(sunAlign, 900.0) * 8.0 + pow(sunAlign, 40.0) * 0.6);

    // Light is absorbed on its way down — the window dims with depth
    float depthDim = exp(-max(0.0, -cameraPosition.y) * 0.035);

    // Outside the window: TIR mirror of the water column below, tinted like
    // the directional fog along the reflected (downward) ray
    float reflectedElevation = reflect(view, -n).y;
    #ifdef USE_FOG
      vec3 depths = fogColor * exp2(reflectedElevation * ${FOG_GRADIENT_STOPS.toFixed(2)});
    #else
      vec3 depths = vec3(0.01, 0.06, 0.1); // scene fog absent — fixed deep blue
    #endif

    vec3 col = mix(depths, (sky + sun) * depthDim, window);
    gl_FragColor = vec4(col, 1.0);

    #include <fog_fragment>
  }
`;

export function WaterSurface() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const meshRef = useRef<THREE.Mesh>(null);

  // Added after the merge (which clones): written in place every frame
  const waveUniforms = useMemo(() => createWaveUniforms(), []);
  const material = useMemo(
    () => {
      const m = new THREE.ShaderMaterial({
        vertexShader: SURFACE_VERT,
        fragmentShader: SURFACE_FRAG,
        side: THREE.BackSide,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uWaveTime: { value: 0 },
            uSunDir: { value: SUN_DIRECTION.clone() },
            uSkyColor: { value: new THREE.Color(0.55, 0.85, 1.0).multiplyScalar(1.6) },
          },
        ]),
      });
      Object.assign(m.uniforms, waveUniforms);
      return m;
    },
    [waveUniforms],
  );

  // Shared with the Ocean: same grid, so the two surfaces coincide
  const quality = useUIStore((s) => s.quality);
  const geometry = useMemo(
    () => createOceanGeometry(quality === 'low' ? LOW_OCEAN_GRID : DEFAULT_OCEAN_GRID),
    [quality],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    material.uniforms.uTime.value = t;
    material.uniforms.uWaveTime.value = t; // same clock as Ocean and VesselMotion
    writeWaveUniforms(waveUniforms);
  });

  if (!isUnderwater) return null;

  return (
    <mesh
      ref={meshRef}
      position={[0, -0.2, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      material={material}
      geometry={geometry}
    />
  );
}
