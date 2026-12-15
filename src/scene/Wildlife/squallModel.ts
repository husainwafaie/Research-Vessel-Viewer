import * as THREE from 'three';
import { CLOUD_BASE, CLOUD_HEIGHT, CLOUD_WIDTH, RAIN_WIDTH, SLANT } from './squallLife';
import { antisolarDirection, BOW_GLSL } from './rainbowBands';

/**
 * squallModel — the two pieces of a rain squall, both upright billboards
 * (turned about the vertical to face the camera, never tilted) posed on the
 * GPU from the uniforms RainSquall sets each frame:
 *
 *   cloud  the shower cloud: a billowing mass with a ragged, lumpy top and
 *          a flat base, dark beneath and paler on top, built from noise.
 *   rain   the curtain under it: grey streaks falling and slanting
 *          downwind, the foot trailing the top, in shafts that thicken and
 *          thin across it, ragged at the sides. Only the upper `uReach` of
 *          it is drawn, so the rain lowers out of the cloud and lifts back.
 *   bow    a rainbow on the rain, where the curtain stands opposite the sun
 *          at the bow's angle; added light, only where rain is falling.
 *
 * At a kilometre out a billboard reads as a volume; drawn from noise, both
 * are fogged like the rest of the horizon. Transparent, no depth writes.
 */

export interface SquallUniforms {
  uTime: THREE.IUniform<number>;
  uCentre: THREE.IUniform<THREE.Vector3>;
  uWind: THREE.IUniform<THREE.Vector2>;
  uCloud: THREE.IUniform<number>;
  uReach: THREE.IUniform<number>;
  uRain: THREE.IUniform<number>;
  uPhase: THREE.IUniform<number>;
}

export function createSquallUniforms(): SquallUniforms {
  return {
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector2(1, 0) },
    uCloud: { value: 0 },
    uReach: { value: 0 },
    uRain: { value: 0 },
    uPhase: { value: 0 },
  };
}

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCentre;
  uniform vec2 uWind;
  uniform float uCloud;
  uniform float uReach;
  uniform float uRain;
  uniform float uPhase;

  // Upright billboard axis: horizontal, square to the line of sight
  vec3 billboardRight(vec3 at) {
    vec3 toCam = cameraPosition - at;
    vec2 h = normalize(toCam.xz + vec2(1e-4, 0.0));
    return vec3(-h.y, 0.0, h.x);
  }
`;

const NOISE = /* glsl */ `
  float sHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float sNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x),
               mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
  }
  float sFbm(vec2 p) {
    return sNoise(p) * 0.55 + sNoise(p * 2.1 + 3.7) * 0.3 + sNoise(p * 4.3 - 1.3) * 0.15;
  }
`;

function squallShader(
  u: SquallUniforms,
  shaders: { vertexShader: string; fragmentShader: string },
): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    ...shaders,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  // The squall's own uniform objects, shared, so one update moves both
  m.uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u };
  return m;
}

/** A unit quad: x −1 … 1 across, y 0 … 1 up. */
export function squallQuad(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0);
}

export function cloudMaterial(u: SquallUniforms): THREE.ShaderMaterial {
  return squallShader(u, {
    vertexShader: /* glsl */ `
      ${COMMON}
      varying vec2 vP;
      #include <fog_pars_vertex>
      void main() {
        vP = position.xy;
        // A little below the base too, so the flat underside has a soft edge
        vec3 at = uCentre + vec3(0.0, ${CLOUD_BASE.toFixed(1)}, 0.0);
        vec3 world = at + billboardRight(at) * position.x * ${(CLOUD_WIDTH / 2).toFixed(1)}
                        + vec3(0.0, (position.y - 0.12) * ${CLOUD_HEIGHT.toFixed(1)}, 0.0);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${NOISE}
      varying vec2 vP;
      #include <fog_pars_fragment>
      void main() {
        float x = vP.x;
        float y = vP.y; // 0.12 is the cloud base
        float drift = uTime * 0.004;
        // Lumpy top: a dome whose height is roughed up by billows
        float billow = sFbm(vec2(x * 3.0 + uPhase + drift, uPhase));
        float top = 0.12 + (0.55 + 0.4 * billow) * sqrt(max(0.0, 1.0 - x * x * 0.95));
        float body = smoothstep(top, top - 0.08, y);
        // Flat, slightly ragged base
        float base = smoothstep(0.06, 0.13, y + (sNoise(vec2(x * 12.0 + uPhase, drift)) - 0.5) * 0.04);
        // Soft sides
        float sides = smoothstep(1.0, 0.82, abs(x));
        // Texture inside: puffs
        float puff = sFbm(vec2(x * 6.0 - drift * 3.0, y * 5.0) + uPhase);
        float a = body * base * sides * (0.82 + 0.18 * puff) * uCloud;
        if (a < 0.004) discard;
        // Dark underside, paler toward the sunlit top
        float lift = smoothstep(0.12, top, y);
        // Linear values, tone-mapped later: the hazy sky behind sits near
        // 0.4, so a shower cloud has to be well below that to read dark
        vec3 col = mix(vec3(0.06, 0.07, 0.085), vec3(0.3, 0.32, 0.35), lift * 0.75 + puff * 0.25);
        gl_FragColor = vec4(col, a * 0.94);
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * The rain curtain's vertex shader, shared by the rain and the rainbow
 * drawn on it: the foot trails the top downwind, as rain is carried while
 * it falls.
 */
const RAIN_VERTEX = /* glsl */ `
  ${COMMON}
  varying vec2 vP;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vP = position.xy;
    vec3 slant = vec3(uWind.x, 0.0, uWind.y) * ${SLANT.toFixed(1)} * (1.0 - position.y);
    vec3 at = uCentre + slant;
    vec3 world = at + billboardRight(uCentre) * position.x * ${(RAIN_WIDTH / 2).toFixed(1)}
                    + vec3(0.0, position.y * ${(CLOUD_BASE + 10).toFixed(1)}, 0.0);
    vWorld = world;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/**
 * How much rain is falling at curtain point p (x −1…1 across, y 0…1 up):
 * only the upper uReach is raining yet, behind a soft, ragged front; ragged
 * sides that wander; heavier and lighter shafts across it. Shared by the
 * rain and the rainbow, so the bow shows exactly where the rain is.
 */
const RAIN_COVER = /* glsl */ `
  float rainCover(vec2 p) {
    float x = p.x;
    float y = p.y;
    float front = 1.0 - uReach + (sNoise(vec2(x * 8.0 + uPhase, uTime * 0.2)) - 0.5) * 0.08;
    float shown = smoothstep(front - 0.04, front + 0.04, y);
    float edge = smoothstep(1.0, 0.5, abs(x) + (sNoise(vec2(y * 3.0 + uPhase, uTime * 0.03)) - 0.5) * 0.5);
    float shafts = sFbm(vec2(x * 5.0 + uPhase + uTime * 0.01, y * 0.6));
    // Thin where it leaves the cloud base, so the two blend
    return edge * shown * (0.2 + 0.55 * shafts) * smoothstep(1.0, 0.9, y) * uRain;
  }
`;

export function rainMaterial(u: SquallUniforms): THREE.ShaderMaterial {
  return squallShader(u, {
    vertexShader: RAIN_VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${NOISE}
      ${RAIN_COVER}
      varying vec2 vP;
      #include <fog_pars_fragment>
      void main() {
        // Streaks falling: fine across, long down, scrolling downward
        float streak = sNoise(vec2(vP.x * 160.0, vP.y * 5.0 + uTime * 1.4));
        float a = rainCover(vP) * (0.65 + 0.35 * streak);
        if (a < 0.004) discard;
        // Darker up under the cloud, a paler mist where it hits the sea
        // Linear, like the cloud: darker than the sky behind or it vanishes
        vec3 col = mix(vec3(0.15, 0.17, 0.19), vec3(0.08, 0.09, 0.11), smoothstep(0.0, 0.7, vP.y));
        gl_FragColor = vec4(col, min(a * 0.95, 0.85));
        #include <fog_fragment>
      }
    `,
  });
}

/** How bright the bow is on the heaviest rain. */
const BOW_STRENGTH = 0.55;

/**
 * The rainbow on the curtain: each fragment takes the bow's colour at its
 * angle from the antisolar point (rainbowBands.ts), weighted by the rain
 * there, added to what is behind. Faded by visibility rather than toward
 * the fog colour, which added light would brighten.
 */
export function rainbowMaterial(u: SquallUniforms): THREE.ShaderMaterial {
  const anti = antisolarDirection();
  const m = squallShader(u, {
    vertexShader: RAIN_VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${NOISE}
      ${RAIN_COVER}
      ${BOW_GLSL}
      varying vec2 vP;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main() {
        vec3 ray = normalize(vWorld - cameraPosition);
        const vec3 anti = vec3(${anti.map((v) => v.toFixed(5)).join(', ')});
        float theta = degrees(acos(clamp(dot(ray, anti), -1.0, 1.0)));
        vec3 bow = bowColour(theta) * rainCover(vP) * ${BOW_STRENGTH.toFixed(2)};
        float vis = 1.0;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            vis = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            vis = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
          #endif
        #endif
        bow *= vis;
        if (max(bow.r, max(bow.g, bow.b)) < 0.002) discard;
        gl_FragColor = vec4(bow, 1.0);
      }
    `,
  });
  m.blending = THREE.AdditiveBlending;
  return m;
}
