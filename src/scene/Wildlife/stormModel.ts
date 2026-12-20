import * as THREE from 'three';
import { mulberry32 } from '@lib/random';
import { ANVIL_WIDTH, CLOUD_BASE, RAIN_WIDTH, TOWER_HEIGHT, TOWER_WIDTH } from './stormLife';

/**
 * stormModel — the pieces of a distant thunderstorm. The cloud and the rain
 * are upright billboards (turned about the vertical to face the camera)
 * posed on the GPU from the uniforms Thunderstorm sets each frame:
 *
 *   cloud  a cumulonimbus: a billowing tower, sunlit and pale toward the
 *          top, dark at its flat base, spreading into a flat anvil once it
 *          is grown. Lightning lights it from inside: a glow round the
 *          flash, spreading dimmer through the whole cloud.
 *   rain   a heavy curtain under the base, slanting downwind, lit faintly
 *          by the flashes.
 *   bolt   a ground strike's channel, a jagged ribbon built on the CPU for
 *          each strike, added light bright enough to bloom.
 *
 * Fogged more lightly than the scene, as a tall storm cell stands out of
 * horizon haze that would swallow anything low at that range.
 */

export interface StormUniforms {
  uTime: THREE.IUniform<number>;
  uCentre: THREE.IUniform<THREE.Vector3>;
  uWind: THREE.IUniform<THREE.Vector2>;
  uCloud: THREE.IUniform<number>;
  uGrow: THREE.IUniform<number>;
  uReach: THREE.IUniform<number>;
  uRain: THREE.IUniform<number>;
  uPhase: THREE.IUniform<number>;
  uFlash: THREE.IUniform<number>;
  /** Where the flash is: across (−1 … 1 of the tower) and up (0 … 1). */
  uFlashAt: THREE.IUniform<THREE.Vector2>;
}

export function createStormUniforms(): StormUniforms {
  return {
    uTime: { value: 0 },
    uCentre: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector2(1, 0) },
    uCloud: { value: 0 },
    uGrow: { value: 0 },
    uReach: { value: 0 },
    uRain: { value: 0 },
    uPhase: { value: 0 },
    uFlash: { value: 0 },
    uFlashAt: { value: new THREE.Vector2() },
  };
}

/** The storm's fog density as a fraction of the scene's. */
const HAZE = 0.6;
/** The tower's half width as a fraction of the anvil's. */
const TW = TOWER_WIDTH / ANVIL_WIDTH;
/** The cloud quad runs from a little below the base to the anvil top. */
const QUAD_FROM = CLOUD_BASE - 15;
const QUAD_HEIGHT = TOWER_HEIGHT + 40;
/** The cloud base's height on the quad (0 … 1). */
const BASE_Y = 15 / QUAD_HEIGHT;

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCentre;
  uniform vec2 uWind;
  uniform float uCloud;
  uniform float uGrow;
  uniform float uReach;
  uniform float uRain;
  uniform float uPhase;
  uniform float uFlash;
  uniform vec2 uFlashAt;
  uniform vec3 fogColor;
  uniform float fogDensity;

  vec3 billboardRight(vec3 at) {
    vec2 h = normalize((cameraPosition - at).xz + vec2(1e-4, 0.0));
    return vec3(-h.y, 0.0, h.x);
  }

  float sHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float sNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x),
               mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
  }
  float sFbm(vec2 p) {
    return sNoise(p) * 0.5 + sNoise(p * 2.1 + 3.7) * 0.28 + sNoise(p * 4.3 - 1.3) * 0.14
         + sNoise(p * 8.7 + 5.1) * 0.08;
  }

  // Cauliflower edge: the height, at u, of a row of round billows k to
  // the unit, each a half-disc of its own size, the tallest of those near
  float lumps(float u, float k, float seed) {
    float v = 0.0;
    float i0 = floor(u * k);
    for (int j = -1; j <= 1; j++) {
      float i = i0 + float(j);
      float c = (i + 0.5 + (sHash(vec2(i, seed)) - 0.5) * 0.5) / k;
      float r = (0.55 + 0.55 * sHash(vec2(seed, i))) / k;
      float d = u - c;
      v = max(v, sqrt(max(0.0, r * r - d * d)));
    }
    return v;
  }

  // Lighter haze than the scene's: exp² fog at HAZE of its density
  vec3 haze(vec3 col, float depth) {
    float d = fogDensity * ${HAZE.toFixed(2)} * depth;
    return mix(fogColor, col, exp(-d * d));
  }
`;

function stormShader(
  u: StormUniforms,
  shaders: { vertexShader: string; fragmentShader: string },
): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    ...shaders,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  m.uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u };
  return m;
}

/** A unit quad: x −1 … 1 across, y 0 … 1 up. */
export function stormQuad(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0);
}

export function stormCloudMaterial(u: StormUniforms): THREE.ShaderMaterial {
  return stormShader(u, {
    vertexShader: /* glsl */ `
      ${COMMON}
      varying vec2 vP;
      varying float vDepth;
      void main() {
        vP = position.xy;
        vec3 world = uCentre + billboardRight(uCentre) * position.x * ${(ANVIL_WIDTH / 2).toFixed(1)}
                   + vec3(0.0, ${QUAD_FROM.toFixed(1)} + position.y * ${QUAD_HEIGHT.toFixed(1)}, 0.0);
        vec4 mv = viewMatrix * vec4(world, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vP;
      varying float vDepth;
      void main() {
        float x = vP.x;
        float y = vP.y;
        float t = uTime * 0.006;
        const float base = ${BASE_Y.toFixed(4)};
        // The tower climbs as it grows; the anvil spreads at its top
        float top = base + (0.97 - base) * uGrow;
        float anvil = smoothstep(0.82, 1.0, uGrow);
        float h = clamp((y - base) / max(top - base, 0.05), 0.0, 1.0);
        // Tower: broad at the base, a little narrower up its height, its
        // sides bulging in big cells and smaller billows on those
        float cells = sFbm(vec2(y * 3.2 + uPhase, t + uPhase * 0.3));
        float tower = ${TW.toFixed(3)} * (1.05 - 0.25 * h) * (0.78 + 0.4 * cells)
                    + ${(QUAD_HEIGHT / (ANVIL_WIDTH / 2)).toFixed(3)} * (lumps(y, 9.0, uPhase + sign(x)) * 0.8 - 0.05);
        float rough = (sFbm(vec2(x * 7.0 + uPhase, y * 8.0 - t)) - 0.5) * 0.1;
        float inTower = smoothstep(tower, tower - 0.06, abs(x) + rough);
        // Its top: a billowing dome while it climbs; once the anvil is up,
        // an overshooting top just above it
        // A row of big billows topped by smaller ones: a cauliflower crown
        float crown = lumps(x, 7.0, uPhase) * 0.9 + lumps(x, 17.0, uPhase + 3.0) * 0.6;
        float domeH = top - 0.08 + 0.06 * anvil - (0.2 - 0.1 * anvil) * x * x / (tower * tower)
                    + ${((ANVIL_WIDTH / 2) / QUAD_HEIGHT).toFixed(3)} * crown * (1.0 - 0.6 * anvil);
        inTower *= smoothstep(domeH, domeH - 0.03, y);
        // Anvil: a flat-topped wedge blown out downwind (+x) far past the
        // tower and only a little upwind, thinning toward its tip, its
        // underside sloping up away from the tower
        float reach = x > 0.0 ? 0.98 : tower + 0.15;
        float along = clamp((abs(x) - tower * 0.6) / max(reach - tower * 0.6, 0.05), 0.0, 1.0);
        float lid = top + (sNoise(vec2(x * 10.0 + uPhase, t)) - 0.5) * 0.012;
        float under = top - 0.26 * (1.0 - along) - 0.08 + (sFbm(vec2(x * 9.0 - uPhase, t)) - 0.5) * 0.05;
        float inAnvil = smoothstep(reach, reach - 0.12, abs(x) + rough * 0.6)
                      * smoothstep(lid, lid - 0.015, y) * smoothstep(under - 0.02, under + 0.03, y) * anvil;
        float body = max(inTower, inAnvil);
        float floor_ = smoothstep(base - 0.03, base + 0.02, y + (sNoise(vec2(x * 14.0 + uPhase, t)) - 0.5) * 0.03);
        float puff = sFbm(vec2(x * 6.0 - t * 2.0, y * 6.0) + uPhase);
        float a = body * floor_ * uCloud;
        if (a < 0.004) discard;
        // Sunlit and pale up the tower, dark at the base and under the
        // anvil's shade; the anvil itself lit from above, its tip thinner
        float lift = smoothstep(base, top, y);
        // Each billow lit on its top and shadowed under its neighbour above
        vec2 bp = vec2(x * 9.0, y * 12.0) + uPhase;
        float billowLit = clamp(0.55 + (sFbm(bp) - sFbm(bp - vec2(0.0, 0.35))) * 2.2, 0.15, 1.0);
        puff = mix(puff, billowLit, 0.6);
        float shade = 1.0 - 0.45 * inAnvil * (1.0 - inTower) * smoothstep(lid, under, y);
        vec3 col = mix(vec3(0.045, 0.05, 0.065), vec3(0.6, 0.6, 0.63),
                       pow(lift, 0.9) * (0.6 + 0.4 * puff) * shade);
        a *= 1.0 - 0.3 * inAnvil * (1.0 - inTower) * along * along;
        // Lightning inside: a hot core round the flash, a dim glow through
        // the whole cloud, both thicker where the cloud is thicker
        vec2 fa = vec2(uFlashAt.x * ${TW.toFixed(3)}, base + uFlashAt.y * (top - base));
        vec2 dv = (vec2(x, y) - fa) * vec2(1.0, 1.6);
        float glow = uFlash * (exp(-dot(dv, dv) / 0.012) * 2.4 + exp(-dot(dv, dv) / 0.12) * 0.6 + 0.08);
        col += vec3(0.72, 0.78, 1.0) * glow * (0.6 + 0.4 * puff);
        col = haze(col, vDepth);
        gl_FragColor = vec4(col, min(a * 0.97, 1.0));
      }
    `,
  });
}

/** How far downwind the rain's foot trails its top, metres. */
const SLANT = 35;

export function stormRainMaterial(u: StormUniforms): THREE.ShaderMaterial {
  return stormShader(u, {
    vertexShader: /* glsl */ `
      ${COMMON}
      varying vec2 vP;
      varying float vDepth;
      void main() {
        vP = position.xy;
        vec3 at = uCentre + vec3(uWind.x, 0.0, uWind.y) * ${SLANT.toFixed(1)} * (1.0 - position.y);
        vec3 world = at + billboardRight(uCentre) * position.x * ${(RAIN_WIDTH / 2).toFixed(1)}
                   + vec3(0.0, position.y * ${(CLOUD_BASE + 10).toFixed(1)}, 0.0);
        vec4 mv = viewMatrix * vec4(world, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vP;
      varying float vDepth;
      void main() {
        float x = vP.x;
        float y = vP.y;
        float front = 1.0 - uReach + (sNoise(vec2(x * 8.0 + uPhase, uTime * 0.2)) - 0.5) * 0.08;
        float shown = smoothstep(front - 0.04, front + 0.04, y);
        float edge = smoothstep(1.0, 0.45, abs(x) + (sNoise(vec2(y * 3.0 + uPhase, uTime * 0.03)) - 0.5) * 0.5);
        float shafts = sFbm(vec2(x * 4.0 + uPhase + uTime * 0.012, y * 0.5));
        float streak = sNoise(vec2(x * 180.0, y * 5.0 + uTime * 1.6));
        float a = edge * shown * (0.35 + 0.6 * shafts) * (0.7 + 0.3 * streak) * uRain;
        if (a < 0.004) discard;
        vec3 col = mix(vec3(0.12, 0.13, 0.15), vec3(0.06, 0.065, 0.08), smoothstep(0.0, 0.7, y));
        col += vec3(0.5, 0.55, 0.7) * uFlash * 0.18;
        col = haze(col, vDepth);
        gl_FragColor = vec4(col, min(a, 0.9));
      }
    `,
  });
}

/** Segments in a bolt's trunk and in each of its branches. */
const TRUNK = 26;
const BRANCH = 9;
const BRANCHES = 3;
/** The channel's width, metres: a couple of pixels at the storm's range,
 *  wide enough to bloom. */
const BOLT_WIDTH = 3.5;
export const BOLT_VERTICES = (TRUNK + BRANCHES * BRANCH) * 6;

/**
 * Lay a bolt into `geometry` (made by boltGeometry): a jagged channel from
 * the cloud base to the sea at `foot`, with a few forks, as a ribbon facing
 * along `facing` (the horizontal from the storm to the camera).
 */
export function layBolt(
  geometry: THREE.BufferGeometry,
  foot: THREE.Vector3,
  facing: THREE.Vector3,
  seed: number,
): void {
  const r = mulberry32(Math.floor(seed * 1000) + 1);
  const right = new THREE.Vector3(-facing.z, 0, facing.x).normalize();
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  let v = 0;
  const quad = (a: THREE.Vector3, b: THREE.Vector3, w: number) => {
    const ax = right.clone().multiplyScalar(w / 2);
    const p = [a.clone().sub(ax), a.clone().add(ax), b.clone().add(ax), b.clone().sub(ax)];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.setXYZ(v++, p[k].x, p[k].y, p[k].z);
  };
  // Trunk: a random walk down, kinked hard every segment, wandering back
  // toward the foot so it lands where planned
  const top = foot.clone().add(right.clone().multiplyScalar((r() - 0.5) * 70));
  top.y = CLOUD_BASE;
  const trunk: THREE.Vector3[] = [top];
  for (let k = 1; k <= TRUNK; k++) {
    const u = k / TRUNK;
    const aim = top.clone().lerp(foot, u);
    const jag = (r() - 0.5) * 18 * (1 - u * 0.5);
    trunk.push(aim.add(right.clone().multiplyScalar(jag)));
  }
  trunk[TRUNK] = foot.clone();
  for (let k = 0; k < TRUNK; k++) quad(trunk[k], trunk[k + 1], BOLT_WIDTH);
  // Forks off the upper trunk, thinner, dying out partway down
  for (let b = 0; b < BRANCHES; b++) {
    let p = trunk[2 + Math.floor(r() * TRUNK * 0.5)].clone();
    const side = r() < 0.5 ? -1 : 1;
    for (let k = 0; k < BRANCH; k++) {
      const n = p
        .clone()
        .add(right.clone().multiplyScalar(side * (3 + r() * 8)))
        .add(new THREE.Vector3(0, -(4 + r() * 7), 0));
      quad(p, n, BOLT_WIDTH * 0.55 * (1 - k / BRANCH));
      p = n;
    }
  }
  pos.needsUpdate = true;
  geometry.computeBoundingSphere();
}

export function boltGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_VERTICES * 3), 3));
  return g;
}

/** Added, unlit and over-bright so the bloom pass haloes it. */
export function boltMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.6, 2.8, 3.4),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });
}
