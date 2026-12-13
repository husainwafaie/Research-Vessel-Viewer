import * as THREE from 'three';
import { litLikeSeafloor, seafloorLightUniforms } from './seafloorLight';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * octopusModel — a procedural octopus whose arms are posed on the GPU.
 *
 * Body: a head with two gold eyes and a soft mantle bulb swept back
 * behind it. Arms: eight tapered tubes from the web under the head. Each
 * arm vertex carries only where it is on its arm — the arm's angle, the
 * distance along it and the angle round it (`aArm`) — and the vertex shader
 * builds the arm from that every frame, between two poses:
 *
 *   spread       (uStreamline 0) splayed out across the sand, each arm
 *                meandering slowly with its tip curling up and over
 *   streamlined  (uStreamline 1) bundled and trailing straight behind the
 *                mantle, rippling, as an octopus holds them to jet
 *
 * The tube is swept along the arm's centreline with a frame from its
 * tangent, so normals stay right through any pose. Suckers run down the
 * underside.
 *
 * Skin is drawn in the fragment shader: a slowly shifting mottle of
 * red-brown, dark and pale spots (octopuses repaint themselves constantly),
 * which `uBlanch` washes out pale and `uFlush` darkens to alarm red.
 */

/** Arm length and the radius of the ring where arms leave the web. */
export const ARM_LENGTH = 1.35;
const BASE_RADIUS = 0.12;
const ARM_RADIUS = 0.06;
const ARMS = 8;
const ALONG = 28;
const AROUND = 7;

export function createOctopusUniforms() {
  return {
    uTime: { value: 0 },
    uStreamline: { value: 0 },
    uBlanch: { value: 0 },
    uFlush: { value: 0 },
  };
}
export type OctopusUniforms = ReturnType<typeof createOctopusUniforms>;

/** Tag every vertex of `g` with a kind (0 body, 1 arm, 2 eye) and arm data. */
function tag(g: THREE.BufferGeometry, kind: number): THREE.BufferGeometry {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
  if (!g.getAttribute('aArm'))
    g.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

function bodyGeometry(): THREE.BufferGeometry {
  // Up from the web (y = 0): head, a slight neck, then the mantle bulb
  const profile: [number, number][] = [
    [0.0, 0.0],
    [0.17, 0.02],
    [0.21, 0.12],
    [0.19, 0.25],
    [0.17, 0.32],
    [0.22, 0.45],
    [0.23, 0.58],
    [0.18, 0.72],
    [0.09, 0.82],
    [0.0, 0.86],
  ];
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  );
  // Sweep the mantle back behind the head (+Z is behind; it faces −Z)
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const back = Math.max(y - 0.28, 0);
    pos.setZ(i, pos.getZ(i) * (1 + back * 0.5) + back * back * 0.9);
    pos.setY(i, y - back * back * 0.35);
  }
  g.computeVertexNormals();
  return tag(g, 0);
}

function armGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const arm: number[] = [];
  const index: number[] = [];
  for (let a = 0; a < ARMS; a++) {
    const theta = ((a + 0.5) / ARMS) * Math.PI * 2;
    const base = positions.length / 3;
    for (let i = 0; i <= ALONG; i++) {
      const s = i / ALONG;
      for (let j = 0; j <= AROUND; j++) {
        const ring = (j / AROUND) * Math.PI * 2;
        // A rough rest position (spread), only for bounds; the shader
        // replaces it
        const r = BASE_RADIUS + ARM_LENGTH * s;
        positions.push(Math.sin(theta) * r, -0.1, Math.cos(theta) * r);
        arm.push(theta, s, ring);
      }
    }
    const row = AROUND + 1;
    for (let i = 0; i < ALONG; i++) {
      for (let j = 0; j < AROUND; j++) {
        const p = base + i * row + j;
        index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3),
  );
  g.setAttribute('aArm', new THREE.Float32BufferAttribute(arm, 3));
  g.setIndex(index);
  return tag(g, 1);
}

function eyeGeometry(side: number): THREE.BufferGeometry {
  return tag(
    new THREE.SphereGeometry(0.045, 10, 8).translate(side * 0.15, 0.22, -0.1),
    2,
  );
}

export function octopusGeometry(): THREE.BufferGeometry {
  const parts = [bodyGeometry(), armGeometry(), eyeGeometry(-1), eyeGeometry(1)];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

const ARM_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uStreamline;
  attribute float aKind;
  attribute vec3 aArm; // arm angle, along (0 root … 1 tip), angle round
  varying vec3 vPat;
  varying float vKind;
  varying float vSucker;

  // Centreline of arm θ at distance s along it
  vec3 armCentre(float th, float s) {
    float L = ${ARM_LENGTH.toFixed(3)};
    float r0 = ${BASE_RADIUS.toFixed(3)};
    // Spread: out across the sand, meandering, the tip curling up
    float wave = sin(uTime * 0.7 + th * 2.3 + s * 4.0) * 0.22 * s;
    float a1 = th + wave;
    float rad = r0 + L * s * (0.92 + 0.08 * sin(uTime * 0.4 + th * 5.0));
    float y1 = -0.04 - 0.16 * smoothstep(0.0, 0.18, s)
      + 0.3 * pow(s, 4.0) * (0.55 + 0.45 * sin(uTime * 0.5 + th * 3.0));
    vec3 spread = vec3(sin(a1) * rad, y1, cos(a1) * rad);
    // Curl the last fifth over on itself
    float c = smoothstep(0.75, 1.0, s) * (0.6 + 0.4 * sin(uTime * 0.45 + th * 1.7));
    spread.xz -= vec2(sin(a1), cos(a1)) * c * 0.12;
    // Streamlined: bundled, trailing straight back below the head
    float a2 = th + sin(uTime * 3.0 + s * 6.0) * 0.12 * s;
    float r2 = r0 * (1.0 - 0.6 * s) + 0.03 * sin(uTime * 5.0 + s * 9.0 + th) * s;
    vec3 stream = vec3(sin(a2) * r2, -L * 1.05 * s, cos(a2) * r2);
    return mix(spread, stream, uStreamline);
  }

  vec3 armPos;
  vec3 armNormal;
  void poseArm() {
    float th = aArm.x;
    float s = aArm.y;
    vec3 c = armCentre(th, s);
    vec3 T = normalize(armCentre(th, min(s + 0.01, 1.0)) - armCentre(th, max(s - 0.01, 0.0)));
    vec3 radial = vec3(sin(th), 0.0, cos(th));
    // Reference "up" for the tube frame: world up along a lying arm,
    // the arm's own radial direction when it hangs straight down
    vec3 ref = normalize(mix(vec3(0.0, 1.0, 0.0), radial, abs(T.y)));
    vec3 N = normalize(cross(T, ref));
    vec3 B = normalize(cross(N, T));
    vec3 dir = cos(aArm.z) * N + sin(aArm.z) * B;
    float r = ${ARM_RADIUS.toFixed(3)} * (1.0 - 0.88 * s) + 0.004;
    // A fleshy web joins the arm roots
    r += 0.05 * (1.0 - smoothstep(0.0, 0.12, s));
    armPos = c + dir * r;
    armNormal = dir;
    // Suckers face the sand: the side opposite the frame's up
    vSucker = -dot(dir, B);
  }
`;

const SKIN_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uBlanch;
  uniform float uFlush;
  varying vec3 vPat;
  varying float vKind;
  varying float vSucker;

  float ohash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float onoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(ohash(i), ohash(i + vec3(1, 0, 0)), f.x), mix(ohash(i + vec3(0, 1, 0)), ohash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(ohash(i + vec3(0, 0, 1)), ohash(i + vec3(1, 0, 1)), f.x), mix(ohash(i + vec3(0, 1, 1)), ohash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  vec3 octopusSkin() {
    if (vKind > 1.5) return vec3(0.78, 0.6, 0.2); // eye
    vec3 base = vec3(0.48, 0.2, 0.12);
    vec3 dark = vec3(0.16, 0.07, 0.05);
    vec3 pale = vec3(0.78, 0.62, 0.5);
    // A mottle that drifts and reshapes itself slowly
    vec3 q = vPat * 7.0 + vec3(0.0, uTime * 0.06, uTime * 0.04);
    float m = onoise(q) * 0.65 + onoise(q * 2.3) * 0.35;
    vec3 col = mix(dark, base, smoothstep(0.3, 0.62, m));
    float spots = onoise(vPat * 16.0 + vec3(uTime * 0.05));
    col = mix(col, pale, smoothstep(0.72, 0.8, spots) * 0.8);
    // Suckers: pale discs in two rows down the underside of each arm
    if (vKind > 0.5 && vSucker > 0.35) {
      float row = fract(vPat.y * 1.0);
      float disc = smoothstep(0.42, 0.3, abs(row - 0.5));
      col = mix(col * 0.9 + vec3(0.12, 0.08, 0.07), vec3(0.86, 0.7, 0.62), disc * 0.8);
    }
    col = mix(col, vec3(0.42, 0.06, 0.04), uFlush * 0.75);
    col = mix(col, vec3(0.88, 0.82, 0.76), uBlanch);
    return col;
  }
`;

export function octopusMaterial(uniforms: OctopusUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vFloorWorld;\n${ARM_GLSL}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vKind = aKind;
        vSucker = 0.0;
        if (aKind > 0.5 && aKind < 1.5) {
          poseArm();
          objectNormal = armNormal;
          // Skin coordinates that ride along the arm
          vPat = vec3(aArm.x * 0.6, aArm.y * 14.0, aArm.z * 0.15);
        } else {
          vPat = position;
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aKind > 0.5 && aKind < 1.5) transformed = armPos;
        // Lit by the same caustic sunlight as the sand it sits on
        vFloorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = litLikeSeafloor(shader.fragmentShader, SKIN_GLSL).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
        diffuseColor.rgb = octopusSkin();`,
    );
  };
  m.customProgramCacheKey = () => 'octopus';
  return m;
}
