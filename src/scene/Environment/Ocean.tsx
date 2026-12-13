import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import { Water } from 'three/examples/jsm/objects/Water.js';
import * as THREE from 'three';
import { SUN_DIRECTION } from './sunConfig';
import {
  createWaveUniforms,
  SWELL_NORMAL_GAIN,
  WAVES_GLSL,
  writeWaveUniforms,
  WHITECAP_FULL,
  WHITECAP_ONSET,
} from './oceanWaves';
import {
  createOceanGeometry,
  DEFAULT_OCEAN_GRID,
  LOW_OCEAN_GRID,
  type OceanGridOptions,
} from './oceanGeometry';
import { useSceneStore } from '@store/scene.store';
import { useUIStore, type RenderQuality } from '@store/ui.store';
import { HULL_WATERPLANE_GLSL } from '@scene/Vessel/hullWaterplane';
import { vesselMotionAt } from '@scene/Vessel/seaKeeping';
import {
  computeLens,
  createLensState,
  createLensUniforms,
  LENS_GLSL,
  writeLensUniforms,
  type LensUniforms,
} from './waterlineLens';

/**
 * Physical retune of three's example Water shader.
 *
 * Its constants are tuned for a sunset demo, and under our high sun they
 * turn the ocean into a milky grey mirror:
 *   - rf0 0.3 → 0.02: water's real normal-incidence Fresnel reflectance
 *     ((1.33−1)/(1.33+1))² ≈ 0.02. Looking down you now see into the water
 *     (dark blue); reflections still dominate toward grazing angles.
 *   - Lambertian sun term 0.3 → 0.03: water isn't a diffuse surface; the
 *     full term adds a whitish wash whenever the sun is high.
 */
const PHYSICAL_PATCHES: [string, string][] = [
  ['float rf0 = 0.3;', 'float rf0 = 0.02;'],
  ['sunColor * diffuseLight * 0.3', 'sunColor * diffuseLight * 0.03'],
];

/**
 * Waterline foam: a broken band of churned water where the hull meets the
 * sea, so the ship sits IN the ocean rather than on a sharp-edged mirror.
 *
 * The hull's waterplane outline comes from hullWaterplane.ts (shared with
 * the bow spray). Distance outside it is estimated
 * by scaling the normalised radius by whichever axis dominates at that
 * point, so the band keeps an even width all the way round. Two drifting
 * octaves of value noise break the band into patches.
 */
const FOAM_FUNCTIONS = /* glsl */ `
  float foamHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }
  float foamNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(foamHash(i), foamHash(i + vec2(1.0, 0.0)), f.x),
      mix(foamHash(i + vec2(0.0, 1.0)), foamHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  // Approximate distance (world units) outside the hull waterplane
  ${HULL_WATERPLANE_GLSL}
  float hullWaterlineDistance(vec2 p) {
    float ux = pow(abs(p.x) / HULL_A, HULL_P);
    float uz = pow(abs(p.y) / HULL_B, HULL_P);
    float radius = pow(ux + uz, 1.0 / HULL_P);
    float zWeight = uz / max(ux + uz, 1e-5);
    return (radius - 1.0) * mix(HULL_A, HULL_B, zWeight);
  }
  // (heave, pitch, roll) — matches hullWaterlineY() in hullWaterplane.ts
  uniform vec3 uHullPose;
  float hullWaterlineY(vec2 p) {
    return uHullPose.x - p.y * sin(uHullPose.y) + p.x * sin(uHullPose.z);
  }
`;

const FOAM_PATCHES: [string, string][] = [
  [
    '#include <shadowmask_pars_fragment>',
    `#include <shadowmask_pars_fragment>\n${FOAM_FUNCTIONS}`,
  ],
  [
    'vec3 outgoingLight = albedo;',
    /* glsl */ `
    float hullDist = hullWaterlineDistance(worldPosition.xz);
    // Surge: the ship holds station, so swell piles up against whichever
    // side it runs into. Where the sea stands above the hull's waterline the
    // band widens (~3.5 → ~8 units) and thickens; on the lee side it thins
    float surge = clamp((worldPosition.y - hullWaterlineY(worldPosition.xz)) / 0.6, -1.0, 1.0);
    float foamBand = (1.0 - smoothstep(0.0, 3.5 + 4.5 * max(surge, 0.0), hullDist))
                   * (0.75 + 0.45 * surge);
    // The band is zero beyond a few metres of the hull — nearly every ocean
    // fragment — and foam scales with it, so only the band pays for noise
    float foam = 0.0;
    if (foamBand > 0.0) {
      vec2 fp = worldPosition.xz;
      float foamTex = foamNoise(fp * 0.9 + vec2(time * 0.6, time * 0.4)) * 0.6
                    + foamNoise(fp * 2.4 - vec2(time * 0.5, -time * 0.8)) * 0.4;
      foam = foamBand * smoothstep(0.45, 0.75, foamTex + foamBand * 0.3);
    }
    vec3 outgoingLight = mix(albedo, vec3(0.82, 0.88, 0.9), foam * 0.85);`,
  ],
];

/**
 * Gerstner waves: the vertex shader displaces each rest point in WORLD space
 * (so the mirror lookup, gl_Position, and fog all see the moved surface) and
 * hands its wave normal to the fragment shader, where it tilts the normal-
 * mapped ripples so the swells catch light and reflections.
 */
const WAVE_VERTEX_PATCHES: [string, string][] = [
  [
    '#include <logdepthbuf_pars_vertex>',
    `#include <logdepthbuf_pars_vertex>
    uniform float uWaveTime;
    varying vec3 vWaveNormal;
    varying vec2 vRestXZ;
    ${WAVES_GLSL}`,
  ],
  [
    'mirrorCoord = modelMatrix * vec4( position, 1.0 );',
    /* glsl */ `
    vec4 restWorld = modelMatrix * vec4( position, 1.0 );
    vec3 waveNormal;
    vec3 waveOffset = gerstnerDisplace( restWorld.xz, uWaveTime, waveNormal );
    vWaveNormal = waveNormal;
    vRestXZ = restWorld.xz;
    mirrorCoord = vec4( restWorld.xyz + waveOffset, 1.0 );`,
  ],
  // Project the displaced world position (Water used the rest position)
  ['vec4 mvPosition =  modelViewMatrix * vec4( position, 1.0 );', 'vec4 mvPosition = viewMatrix * worldPosition;'],
];

const WAVE_FRAGMENT_PATCHES: [string, string][] = [
  [
    'varying vec4 worldPosition;',
    `varying vec4 worldPosition;
  varying vec3 vWaveNormal;
  varying vec2 vRestXZ;
  uniform float uWaveTime;
  ${WAVES_GLSL}
  ${LENS_GLSL}`,
  ],
  // Waterline lens: where the dome port is under water, the camera is
  // looking at the hull through water, not at the surface from above — cut
  // the surface away so the WaterlineLens effect sees what lies beneath
  [
    '#include <logdepthbuf_fragment>',
    `#include <logdepthbuf_fragment>
    if ( uLensActive > 0.5 && lensWaterSide( normalize( worldPosition.xyz - cameraPosition ) ) < 0.0 ) discard;`,
  ],
  [
    'vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
    `vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 )
      + vec3( vWaveNormal.x, 0.0, vWaveNormal.z ) * ${SWELL_NORMAL_GAIN.toFixed(2)} );`,
  ],
];

/**
 * Whitecaps out on the open sea: foam where the Gerstner crests pinch
 * hardest (Jacobian of the horizontal displacement below WHITECAP_ONSET,
 * see oceanWaves.ts), broken up by drifting noise. Evaluated per fragment
 * at the REST position the vertex shader passes down, so caps sit exactly
 * on the crests even where the far-field grid is coarse. They fade out by
 * ~1.5 km, where 12 m waves are sub-pixel and would only shimmer — sooner
 * at low render quality — and fragments past the fade skip the work: most
 * of the screen is distant sea.
 */
const WHITECAP_RANGE = { high: new THREE.Vector2(300, 1500), low: new THREE.Vector2(150, 500) };

const WHITECAP_PATCHES: [string, string][] = [
  [
    'uniform float uWaveTime;',
    `uniform float uWaveTime;
  uniform vec2 uWhitecapRange; // fade start, end (m from camera)`,
  ],
  [
    'vec3 outgoingLight = mix(albedo, vec3(0.82, 0.88, 0.9), foam * 0.85);',
    /* glsl */ `vec3 outgoingLight = mix(albedo, vec3(0.82, 0.88, 0.9), foam * 0.85);
    // length(), not distance(): Water's main() declares a local \`distance\`
    float capDist = length(worldPosition.xyz - cameraPosition);
    if (capDist < uWhitecapRange.y) {
      float jac = gerstnerJacobian(vRestXZ, uWaveTime);
      float cap = smoothstep(${WHITECAP_ONSET.toFixed(3)}, ${WHITECAP_FULL.toFixed(3)}, jac);
      // Only pinching crests carry a cap; the rest of the sea skips the noise
      if (cap > 0.0) {
        // Three octaves down to ~15 cm: real caps are lacy, not solid
        vec2 cp = vRestXZ + vec2(uWaveTime * 0.3, -uWaveTime * 0.2);
        float capTex = foamNoise(cp * 0.8) * 0.5
                     + foamNoise(cp * 2.6 + 17.0) * 0.3
                     + foamNoise(cp * 7.0 - 31.0) * 0.2;
        cap *= smoothstep(0.42, 0.78, capTex);
        float capFade = 1.0 - smoothstep(uWhitecapRange.x, uWhitecapRange.y, capDist);
        outgoingLight = mix(outgoingLight, vec3(0.86, 0.9, 0.93), cap * 0.7 * capFade);
      }
    }`,
  ],
];

function applyPatches(
  material: THREE.ShaderMaterial,
  stage: 'vertexShader' | 'fragmentShader',
  patches: [string, string][],
): void {
  for (const [from, to] of patches) {
    if (!material[stage].includes(from)) {
      // three changed its Water shader — the ocean still renders, just
      // without this patch, so warn rather than throw
      console.warn(`Ocean: Water ${stage} patch target not found: "${from}"`);
      continue;
    }
    material[stage] = material[stage].replace(from, to);
  }
}

function patchWaterShader(
  material: THREE.ShaderMaterial,
  lensUniforms: LensUniforms,
  waveUniforms: ReturnType<typeof createWaveUniforms>,
): void {
  applyPatches(material, 'fragmentShader', [
    ...PHYSICAL_PATCHES,
    ...FOAM_PATCHES,
    ...WAVE_FRAGMENT_PATCHES,
    ...WHITECAP_PATCHES,
  ]);
  applyPatches(material, 'vertexShader', WAVE_VERTEX_PATCHES);
  material.uniforms.uWaveTime = { value: 0 };
  material.uniforms.uWhitecapRange = {
    value: WHITECAP_RANGE[useUIStore.getState().quality].clone(),
  };
  material.uniforms.uHullPose = { value: new THREE.Vector3() };
  Object.assign(material.uniforms, lensUniforms, waveUniforms);
}

// Radial grid: dense near the vessel so Gerstner waves have vertices to
// move, coarse toward the horizon
function gridFor(quality: RenderQuality): OceanGridOptions {
  return quality === 'low' ? LOW_OCEAN_GRID : DEFAULT_OCEAN_GRID;
}

export function Ocean() {
  const waterNormals = useTexture('/textures/waternormals.jpg');
  const waterRef = useRef<Water | null>(null);
  const { scene } = useThree();
  const lensUniforms = useRef(createLensUniforms()).current;
  const waveUniforms = useRef(createWaveUniforms()).current;
  const lens = useRef(createLensState()).current;
  const waveTime = useRef(0);

  useEffect(() => {
    waterNormals.wrapS = THREE.RepeatWrapping;
    waterNormals.wrapT = THREE.RepeatWrapping;

    const waterGeometry = createOceanGeometry(gridFor(useUIStore.getState().quality));

    const water = new Water(waterGeometry, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals,
      sunDirection: SUN_DIRECTION, // now matches VesselSky and Lighting
      sunColor: 0xfff0d0,
      // Deep open-ocean blue. The shader scales this by cos(view angle), so
      // at typical grazing angles it renders far darker than the hex reads
      waterColor: 0x0f4c75,
      distortionScale: 3.0,
      fog: true,
    });
    // Before first render, so the patched source is what compiles
    patchWaterShader(water.material as THREE.ShaderMaterial, lensUniforms, waveUniforms);

    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    water.renderOrder = 0;

    // Lens state is computed at draw time from the camera actually used:
    // camera offsets applied late in the frame (the waterline bob) must
    // reach this cut-away and the WaterlineLens effect identically, or a
    // sliver opens along the meniscus
    const drawMirror = water.onBeforeRender;
    water.onBeforeRender = (renderer, scn, camera, ...rest) => {
      computeLens(camera.position, waveTime.current, useSceneStore.getState().isSubmerged, lens);
      writeLensUniforms(lensUniforms, lens, waveTime.current);
      drawMirror.call(water, renderer, scn, camera, ...rest);
    };

    scene.add(water);
    waterRef.current = water;

    return () => {
      scene.remove(water);
      water.geometry.dispose();
    };
  }, [scene, waterNormals, lensUniforms, lens, waveUniforms]);

  // Only the grid and whitecap range follow later quality changes: rebuilding Water would
  // recompile its shader and reallocate its reflection target
  useEffect(
    () =>
      useUIStore.subscribe(
        (s) => s.quality,
        (quality) => {
          const water = waterRef.current;
          if (!water) return;
          const previous = water.geometry;
          water.geometry = createOceanGeometry(gridFor(quality));
          previous.dispose();
          const mat = water.material as THREE.ShaderMaterial;
          (mat.uniforms.uWhitecapRange.value as THREE.Vector2).copy(WHITECAP_RANGE[quality]);
        },
      ),
    [],
  );

  useFrame(({ clock }, delta) => {
    if (!waterRef.current) return;
    const mat = waterRef.current.material as THREE.ShaderMaterial;
    mat.uniforms['time'].value += delta * 0.35;
    // Absolute clock time, not accumulated deltas: the vessel samples the
    // same waves in JS on this clock, so hull and water must agree exactly
    const t = clock.getElapsedTime();
    mat.uniforms['uWaveTime'].value = t;
    writeWaveUniforms(waveUniforms);
    const pose = vesselMotionAt(t);
    (mat.uniforms['uHullPose'].value as THREE.Vector3).set(pose.heave, pose.pitch, pose.roll);
    waveTime.current = t;
  });

  return null;
}
