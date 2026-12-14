import * as THREE from 'three';
import { getRoundSprite } from '@scene/Underwater/roundSprite';
import { FOOT_RADIUS, TOP_RADIUS } from './waterspout';

/**
 * waterspoutModel — the three pieces of a waterspout, all posed on the GPU
 * from a handful of uniforms that Waterspout sets each frame:
 *
 *   funnel  an open tube from the cloud base down toward the sea. Its
 *           axis runs from `uTop` to `uFoot` with a slow snaking wobble,
 *           its radius flares toward the cloud, and only the upper
 *           `uReach` of it is drawn, so it lowers and lifts. Translucent:
 *           denser at the silhouette, where you look through more of the
 *           condensed wall, and streaked with bands spiralling round it.
 *   cloud   a dark patch of lowered cloud base it hangs from.
 *   spray   the spray vortex at the foot: droplets thrown out and up,
 *           wheeling round the axis, swelling and thinning as they climb.
 *
 * All fogged like the rest of the horizon.
 */

export interface SpoutUniforms {
  uTime: THREE.IUniform<number>;
  uTop: THREE.IUniform<THREE.Vector3>;
  uFoot: THREE.IUniform<THREE.Vector3>;
  uReach: THREE.IUniform<number>;
  uGirth: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uSpray: THREE.IUniform<number>;
  uPhase: THREE.IUniform<number>;
  uScale: THREE.IUniform<number>;
}

export function createSpoutUniforms(): SpoutUniforms {
  return {
    uTime: { value: 0 },
    uTop: { value: new THREE.Vector3() },
    uFoot: { value: new THREE.Vector3() },
    uReach: { value: 0 },
    uGirth: { value: 0 },
    uOpacity: { value: 0 },
    uSpray: { value: 0 },
    uPhase: { value: 0 },
    uScale: { value: 400 },
  };
}

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTop;
  uniform vec3 uFoot;
  uniform float uReach;
  uniform float uGirth;
  uniform float uOpacity;
  uniform float uSpray;
  uniform float uPhase;
  uniform float uScale;
`;

/** A translucent, fogged shader material sharing the spout's uniforms. */
function spoutShader(
  u: SpoutUniforms,
  shaders: { vertexShader: string; fragmentShader: string },
  extra: Record<string, THREE.IUniform> = {},
  side: THREE.Side = THREE.DoubleSide,
): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    ...shaders,
    transparent: true,
    depthWrite: false,
    side,
    fog: true,
  });
  // The spout's own uniform objects, shared, so one update moves all three
  m.uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u, ...extra };
  return m;
}

/** An open tube, v = position.y from 0 (bottom) to 1 (top). */
export function funnelGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 1, 1, 36, 60, true).translate(0, 0.5, 0);
}

export function funnelMaterial(u: SpoutUniforms): THREE.ShaderMaterial {
  return spoutShader(u, {
    vertexShader: /* glsl */ `
      ${COMMON}
      varying float vY;
      varying float vAng;
      varying vec3 vNormal;
      varying vec3 vView;
      #include <fog_pars_vertex>
      void main() {
        // y along the whole funnel, 1 at the cloud; only the top uReach drawn
        float y = 1.0 - uReach * (1.0 - position.y);
        vec3 axis = mix(uFoot, uTop, y);
        // A slow snake, still at the cloud, freest low down
        float free = 1.0 - y;
        axis.x += sin(uTime * 0.35 + y * 5.0 + uPhase) * 14.0 * free * (1.0 - 0.5 * free);
        axis.z += cos(uTime * 0.29 + y * 4.0 + uPhase * 1.7) * 14.0 * free * (1.0 - 0.5 * free);
        // Flares into the cloud; roping out thins the lower part most
        float r = mix(${FOOT_RADIUS.toFixed(1)}, ${TOP_RADIUS.toFixed(1)}, pow(y, 2.6));
        r *= mix(uGirth, 1.0, pow(y, 3.0));
        vec2 dir = normalize(position.xz);
        vec3 world = axis + vec3(dir.x, 0.0, dir.y) * r;
        vY = y;
        vAng = atan(dir.y, dir.x);
        vNormal = vec3(dir.x, 0.0, dir.y);
        vView = cameraPosition - world;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying float vY;
      varying float vAng;
      varying vec3 vNormal;
      varying vec3 vView;
      #include <fog_pars_fragment>

      float sHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x),
                   mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vView)));
        // Denser toward the silhouette: more condensed wall along the ray
        float a = 0.45 + 0.55 * pow(1.0 - ndv, 1.2);
        // Bands spiralling round and up it as it turns
        float swirl = sNoise(vec2(vAng * 2.0 / 3.14159 * 3.0 + vY * 14.0 - uTime * 0.9, vY * 26.0));
        float fine = sNoise(vec2(vAng * 6.0 + vY * 40.0 - uTime * 1.6, vY * 70.0));
        a *= 0.45 + 0.75 * swirl + 0.35 * (fine - 0.5);
        // Melts into the cloud above and feathers out at the tip below
        a *= smoothstep(1.0, 0.82, vY);
        float tip = 1.0 - uReach;
        a *= smoothstep(tip, tip + 0.05, vY);
        a *= uOpacity;
        if (a < 0.004) discard;
        // Grey condensation, lit a little paler toward the sea
        vec3 col = mix(vec3(0.5, 0.54, 0.58), vec3(0.36, 0.4, 0.45), vY);
        col *= 0.8 + 0.35 * swirl;
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }
    `,
  });
}

/** A flat square at the cloud base, centred at the funnel's top. */
export function cloudGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(2, 2, 1, 1).rotateX(Math.PI / 2);
}

export function cloudMaterial(u: SpoutUniforms): THREE.ShaderMaterial {
  return spoutShader(u, {
    vertexShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv2;
      #include <fog_pars_vertex>
      void main() {
        vUv2 = position.xz;
        vec3 world = uTop + vec3(position.x, -6.0, position.z) * 210.0;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv2;
      #include <fog_pars_fragment>
      float cHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float cNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x),
                   mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = vUv2;
        float n = cNoise(p * 4.0 + uPhase + uTime * 0.02) * 0.6 + cNoise(p * 9.0 - uTime * 0.03) * 0.4;
        float r = length(p) + (n - 0.5) * 0.35;
        float a = smoothstep(1.0, 0.25, r) * (0.55 + 0.45 * n);
        // Lingers a little after the funnel has gone
        a *= clamp(uOpacity * 1.3, 0.0, 1.0) * 0.75;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(0.44, 0.48, 0.53), vec3(0.58, 0.62, 0.66), n), a);
        #include <fog_fragment>
      }
    `,
  });
}

/** Spray droplets: each point carries four random numbers. */
export function sprayGeometry(count: number, rand: () => number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  return g;
}

export function sprayMaterial(u: SpoutUniforms): THREE.ShaderMaterial {
  return spoutShader(
    u,
    {
      vertexShader: /* glsl */ `
      ${COMMON}
      attribute vec4 aSeed;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        // Each droplet loops: thrown out from the foot, climbing and
        // spreading as it wheels round, then gone
        float f = fract(uTime * (0.12 + 0.1 * aSeed.x) + aSeed.y);
        float r = ${FOOT_RADIUS.toFixed(1)} * (0.7 + 2.4 * f) * (0.7 + 0.6 * aSeed.z);
        float ang = aSeed.w * 6.2832 + uTime * 0.9 / (0.6 + f) + f * 2.0;
        float h = 30.0 * pow(f, 0.8) * (0.3 + 0.9 * aSeed.z * aSeed.x);
        vec3 world = uFoot + vec3(cos(ang) * r, h, sin(ang) * r);
        vAlpha = uSpray * sin(3.14159 * f) * (0.18 + 0.2 * aSeed.x);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (7.0 + 18.0 * f) * uScale / -mvPosition.z;
        #include <fog_vertex>
      }
    `,
      fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.86, 0.9, 0.93, a);
        #include <fog_fragment>
      }
    `,
    },
    { uMap: { value: getRoundSprite() } },
    THREE.FrontSide,
  );
}
