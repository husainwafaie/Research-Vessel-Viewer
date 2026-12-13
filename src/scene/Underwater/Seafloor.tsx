import { useRef, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { FLOOR_Y, TERRAIN_GLSL } from './seafloorHeight';
import { SEAFLOOR_LIGHT_GLSL, seafloorLightUniforms, updateSeafloorLight } from './seafloorLight';
import { SONAR_GLSL, sonarUniforms } from './sonarSurvey';
import { VENT_MAT_GLSL } from './ventPlume';
import { FOGGED_OUT_GLSL } from './fogCutoff';
import {
  DOWNWELLING_GAIN,
  UPWELLING_GAIN,
  WATER_LIGHT_INTENSITY,
} from '@scene/Environment/waterPalette';

/**
 * Seafloor — a procedurally shaded and displaced ocean bottom.
 *
 * Base plane at y = −55 (≈ 154 m display depth at DEPTH_SCALE=2.8), below
 * the vessel's keel (y ≈ −3). The vertex shader raises a static dune field
 * from the shared terrainHeight() definition (seafloorHeight.ts — the same
 * formula SeafloorScatter uses in JS to seat rocks on the surface).
 *
 * Lighting, all per fragment:
 *   - Water-column ambient: the same fog-derived down/up-welling hemisphere
 *     WaterColumnLight gives the rocks and fish.
 *   - Refracted sunlight with swell-focused caustics (seafloorLight.ts,
 *     shared with the rocks), on an analytic normal — finite differences of
 *     terrainHeight plus wind-ripple marks in the sand — so the shading is
 *     smooth even where the mesh is coarse.
 */

const FLOOR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying float vHeight;

  #include <fog_pars_vertex>

  ${TERRAIN_GLSL}

  void main() {
    // Static dune displacement along local +Z (world +Y after the −90°
    // X-rotation), evaluated on the pre-displacement world XZ position
    vec4 flat_ = modelMatrix * vec4(position, 1.0);
    float h = terrainHeight(flat_.xz);
    vHeight = h;
    vec4 worldPos = modelMatrix * vec4(position + vec3(0.0, 0.0, h), 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPosition = viewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;

    #include <fog_vertex>
  }
`;

const FLOOR_FRAG = /* glsl */ `
  uniform vec3 uSky;    // down-welling ambient (already × intensity)
  uniform vec3 uGround; // up-welling ambient
  varying vec3  vWorldPos;
  varying float vHeight;

  #include <fog_pars_fragment>
  ${FOGGED_OUT_GLSL}

  // Refracted sun + swell-focused caustics, shared with the rocks; brings
  // terrainHeight/terrainNoise along
  ${SEAFLOOR_LIGHT_GLSL}
  // Bathymetry painted by a multibeam survey, when one is running
  ${SONAR_GLSL}
  // Bacterial mat around the hydrothermal vent
  ${VENT_MAT_GLSL}

  // Wind-driven sand ripples: long-crested marks ~1.6 units apart, their
  // crests bent by noise so they never look ruled
  float ripplePhase(vec2 p) {
    vec2 dir = normalize(vec2(0.8, 0.6));
    return dot(p, dir) * 3.9 + terrainNoise(p * 0.15) * 6.0;
  }

  void main() {
    // Towards the horizon the fog alone decides the colour: skip the five
    // terrain evaluations, the noise and the caustics
    if (foggedOut()) {
      gl_FragColor = vec4(fogColor, 1.0);
      return;
    }

    vec2 p = vWorldPos.xz;

    // Analytic normal from the terrain height field, plus ripple relief
    float e = 0.6;
    float hx = terrainHeight(p + vec2(e, 0.0)) - terrainHeight(p - vec2(e, 0.0));
    float hz = terrainHeight(p + vec2(0.0, e)) - terrainHeight(p - vec2(0.0, e));
    vec3 n = normalize(vec3(-hx / (2.0 * e), 1.0, -hz / (2.0 * e)));
    float ph = ripplePhase(p);
    vec2 rippleSlope = normalize(vec2(0.8, 0.6)) * cos(ph) * 0.2;
    n = normalize(n - vec3(rippleSlope.x, 0.0, rippleSlope.y));

    // Sand: pale where ripple crests catch fine grains, darker in troughs
    float grain = terrainNoise(p * 0.9) * 0.6 + terrainNoise(p * 3.1 + 11.0) * 0.4;
    vec3 sand = mix(vec3(0.34, 0.3, 0.22), vec3(0.56, 0.5, 0.38), grain);
    sand *= 0.9 + 0.1 * sin(ph);
    vec4 mat = ventMat(p);
    sand = mix(sand, mat.rgb, mat.a);

    vec3 ambient = mix(uGround, uSky, 0.5 + 0.5 * n.y) * 0.31831; // 1/π, as three's Lambert

    // Valleys catch less of the open water above them
    float occlusion = 0.55 + 0.45 * clamp(vHeight / 6.0, 0.0, 1.0);

    gl_FragColor = vec4(sand * (ambient + seafloorSunlight(n, vWorldPos) + seafloorLampLight(n, vWorldPos)) * occlusion, 1.0);
    // Exact terrain height, not the coarse mesh's interpolation, so the
    // survey's contours run smooth
    vec4 swath = sonarSwath(vec3(p.x, ${FLOOR_Y.toFixed(1)} + terrainHeight(p), p.y), n);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, swath.rgb, swath.a);

    #include <fog_fragment>
  }
`;

export function Seafloor() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  const meshRef = useRef<THREE.Mesh>(null);
  const scene = useThree((s) => s.scene);

  // 256² cells (~7.8 units) resolve the finest terrain octave; low quality
  // halves tessellation, softening dune detail slightly
  const segments = quality === 'low' ? 128 : 256;

  const material = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      // Opt into the scene's FogExp2 — without it the floor ignores the
      // depth fog every other object fades into and shows a hard horizon
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() } },
      ]),
    });
    // Shared objects (not cloned by merge): updated once per frame below
    Object.assign(m.uniforms, seafloorLightUniforms, sonarUniforms);
    return m;
  }, []);

  useFrame(({ clock }) => {
    updateSeafloorLight(clock.getElapsedTime());
    const u = material.uniforms;
    if (scene.fog instanceof THREE.FogExp2) {
      const k = WATER_LIGHT_INTENSITY;
      (u.uSky.value as THREE.Color).copy(scene.fog.color).multiplyScalar(DOWNWELLING_GAIN * k);
      (u.uGround.value as THREE.Color).copy(scene.fog.color).multiplyScalar(UPWELLING_GAIN * k);
    }
  });

  if (!isUnderwater) return null;

  return (
    <mesh
      ref={meshRef}
      position={[0, -55, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      material={material}
    >
      {/* 2000×2000 units — fog hides edges well before they would clip */}
      <planeGeometry args={[2000, 2000, segments, segments]} />
    </mesh>
  );
}
