import * as THREE from 'three';
import { UNDERWATER_LIGHT_DIRECTION } from '@scene/Environment/sunConfig';
import {
  createWaveUniforms,
  getSeaScales,
  MAX_WAVE_CURVATURE,
  WAVES_GLSL,
  writeWaveUniforms,
} from '@scene/Environment/oceanWaves';
import { TERRAIN_GLSL } from './seafloorHeight';

/**
 * seafloorLight — the refracted sunlight that reaches the bottom, shared by
 * everything lying on it (the sand and the rocks), so they sit in one light.
 *
 * Sunlight arrives along the refracted sun direction, reddened out by the
 * water column, and gathered into caustics: an animated web of refracted
 * light (noise-warped Voronoi cell edges) whose brightness follows the
 * swell overhead. The band term is the Gerstner curvature where the light
 * entered the water — troughs focus, crests spread — the same signal that
 * brightens the god rays, so a passing swell sweeps light across the floor
 * and the sea-state slider reaches the bottom.
 *
 * A vehicle's lamps can add to it too (seafloorLampLight): one spot cone,
 * inverse-square with water absorption on top, so a pool of white light
 * tracks a working ROV across the sand.
 *
 * One uniform set, updated once per frame by updateSeafloorLight() (and
 * setSeafloorLamp() while a lamp is on); each material spreads the same
 * uniform objects into its own uniforms.
 */

// Sun reaching ~150 m of clear ocean: red long gone, blue-green left
const FLOOR_SUN = new THREE.Color(0.2, 0.56, 0.64);

const waveUniforms = createWaveUniforms();

export const seafloorLightUniforms = {
  uFloorTime: { value: 0 },
  uWaveTime: { value: 0 },
  uFloorSun: { value: FLOOR_SUN.clone() },
  uFloorLightDir: { value: UNDERWATER_LIGHT_DIRECTION.clone() },
  uFocusNorm: { value: MAX_WAVE_CURVATURE },
  uLampPos: { value: new THREE.Vector3() },
  uLampDir: { value: new THREE.Vector3(0, -1, 0) },
  uLampOn: { value: 0 },
  ...waveUniforms,
};

/** Place the vehicle lamp (world space; dir normalised), or switch it off
 *  with strength 0. Strength fades it rather than snapping. */
export function setSeafloorLamp(position: THREE.Vector3, direction: THREE.Vector3, strength: number): void {
  const u = seafloorLightUniforms;
  u.uLampPos.value.copy(position);
  u.uLampDir.value.copy(direction).normalize();
  u.uLampOn.value = strength;
}

export function updateSeafloorLight(t: number): void {
  const u = seafloorLightUniforms;
  u.uFloorTime.value = t;
  u.uWaveTime.value = t; // same clock as the ocean and god rays
  writeWaveUniforms(waveUniforms);
  // As LightShafts: calm seas focus less; rough ones keep reference contrast
  u.uFocusNorm.value = MAX_WAVE_CURVATURE * Math.max(1, getSeaScales().amplitude);
}

/**
 * GLSL: `vec3 seafloorSunlight(vec3 worldNormal, vec3 worldPos)` — direct
 * irradiance from the refracted sun, caustics included, to be multiplied by
 * the surface albedo. Needs TERRAIN_GLSL's noise (included) and the
 * uniforms above.
 */
export const SEAFLOOR_LIGHT_GLSL = /* glsl */ `
  uniform float uFloorTime;
  uniform float uWaveTime;
  uniform vec3  uFloorSun;
  uniform vec3  uFloorLightDir; // direction light travels, underwater
  uniform float uFocusNorm;     // curvature that doubles caustic brightness
  uniform vec3  uLampPos;       // vehicle lamp, world space
  uniform vec3  uLampDir;       // its beam axis (normalised)
  uniform float uLampOn;        // 0 = off

  ${TERRAIN_GLSL}
  ${WAVES_GLSL}

  vec2 cellHash(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  // Distance to the nearest Voronoi cell edge (F2 − F1), cells drifting
  float cellEdge(vec2 p, float t) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = 0.5 + 0.4 * sin(t + 6.2831 * cellHash(i + g));
        float d = length(g + o - f);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
      }
    }
    return d2 - d1;
  }

  // Bright webs where refracted rays cross: two drifting cell layers on
  // noise-warped coordinates, so cells vary in size and their edges wander
  const float CAUSTIC_MEAN = 0.3;
  float causticWeb(vec2 p, float t) {
    p += vec2(terrainNoise(p * 0.7 + t * 0.05), terrainNoise(p * 0.7 + 17.0 - t * 0.04)) * 1.3;
    float a = 1.0 - smoothstep(0.0, 0.32, cellEdge(p, t * 0.7));
    float b = 1.0 - smoothstep(0.0, 0.4, cellEdge(p * 1.7 + 7.3, t * 0.9));
    float web = pow(a * 0.6 + b * 0.4, 1.6);
    // Where cells shrink under a few pixels the web would only shimmer:
    // fade to its average brightness instead
    float cellsPerPixel = length(fwidth(p));
    return mix(web, CAUSTIC_MEAN, smoothstep(0.08, 0.35, cellsPerPixel));
  }

  vec3 seafloorSunlight(vec3 worldNormal, vec3 worldPos) {
    // Swell focusing where this light entered the surface (y = 0)
    vec2 entry = worldPos.xz - uFloorLightDir.xz * (worldPos.y / uFloorLightDir.y);
    float focus = clamp(1.0 + gerstnerCurvature(entry, uWaveTime) / uFocusNorm, 0.25, 2.5);
    float caustic = causticWeb(worldPos.xz * 0.28, uFloorTime) * focus;

    // Light arrives within ~30° of vertical, so plain Lambert barely varies
    // over gentle sand; squaring it lets ripples and dune flanks read
    float ndl = pow(max(dot(worldNormal, -uFloorLightDir), 0.0), 2.0);
    return uFloorSun * ndl * (0.55 + 1.05 * caustic);
  }

  // Vehicle lamp: a soft-edged spot, warm white, inverse-square and
  // absorbed by the water on the way
  vec3 seafloorLampLight(vec3 worldNormal, vec3 worldPos) {
    if (uLampOn <= 0.0) return vec3(0.0);
    vec3 toPoint = worldPos - uLampPos;
    float d = length(toPoint);
    vec3 l = toPoint / d;
    float cone = smoothstep(0.78, 0.94, dot(l, uLampDir));
    float ndl = max(dot(worldNormal, -l), 0.0);
    float falloff = 150.0 / (d * d + 6.0) * exp(-d * 0.05);
    return vec3(1.0, 0.95, 0.85) * cone * ndl * falloff * uLampOn;
  }
`;

/**
 * Patch a standard material's fragment shader to add the seafloor light on
 * top of its own lights, so things on the bottom (rocks, coral) sit in the
 * same light as the sand. The caller's vertex patch must write world
 * position to `varying vec3 vFloorWorld`. Declares `floorNormal` (world)
 * for later chunks; `extraGlsl` is inserted with the declarations.
 */
export function litLikeSeafloor(fragmentShader: string, extraGlsl = ''): string {
  return fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vFloorWorld;\n${SEAFLOOR_LIGHT_GLSL}\n${extraGlsl}`)
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // View-space normal back to world (row-vector multiply = transpose)
      vec3 floorNormal = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      // Same albedo × irradiance form as the sand, so both match
      reflectedLight.directDiffuse += diffuseColor.rgb *
        (seafloorSunlight(floorNormal, vFloorWorld) + seafloorLampLight(floorNormal, vFloorWorld));`,
    );
}
