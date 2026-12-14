import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ENGINE_OFFSET,
  GAP,
  MAX_AGE,
  MERGE_TIME,
  PASS,
  SINK,
  SPEED,
  SPREAD,
  WIDTH0,
  WIND,
} from './airlinerPass';

/**
 * contrailModel — the contrail ribbons and the aircraft.
 *
 * Both engine trails are one strip mesh whose shape lives entirely in the
 * vertex shader: each vertex carries only where it sits along the trail
 * (`aAge`, 0 … 1, packed toward the aircraft where the trail is young and
 * changes fastest), which edge it is on, and which engine. The shader
 * re-derives airlinerPass.ts's trail point, width and fade from the flight's
 * uniforms, then turns the strip edge-on to the camera. So the whole trail
 * costs a few uniforms a frame.
 *
 * No fog (it is far beyond the fog's reach, against the sky); instead the
 * trail takes on the sky's tint as it ages and thins.
 */

const SEGMENTS = 160;

const f = (n: number) => n.toFixed(4);

export interface ContrailUniforms {
  uTau: THREE.IUniform<number>;
  uOrigin: THREE.IUniform<THREE.Vector3>;
  uDir: THREE.IUniform<THREE.Vector3>;
  uSky: THREE.IUniform<THREE.Color>;
}

export function createContrailUniforms(): ContrailUniforms {
  return {
    uTau: { value: 0 },
    uOrigin: { value: new THREE.Vector3() },
    uDir: { value: new THREE.Vector3(1, 0, 0) },
    uSky: { value: new THREE.Color('#a9bfcf') },
  };
}

export function contrailGeometry(): THREE.BufferGeometry {
  const age: number[] = [];
  const side: number[] = [];
  const trail: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const t of [-1, 1]) {
    for (let i = 0; i <= SEGMENTS; i++) {
      for (const s of [-1, 1]) {
        age.push(i / SEGMENTS);
        side.push(s);
        trail.push(t);
      }
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    base += (SEGMENTS + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(age.length * 3), 3),
  );
  g.setAttribute('aAge', new THREE.Float32BufferAttribute(age, 1));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute('aTrail', new THREE.Float32BufferAttribute(trail, 1));
  g.setIndex(idx);
  return g;
}

export function contrailMaterial(u: ContrailUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute float aAge;
      attribute float aSide;
      attribute float aTrail;
      uniform float uTau;
      uniform vec3 uOrigin;
      uniform vec3 uDir;
      varying float vAlpha;
      varying float vAcross;
      varying float vTrailAge;

      void main() {
        float age = ${f(GAP)} + ${f(MAX_AGE - GAP)} * pow(aAge, 1.7);
        // Never older than the flight: the rest collapses, unseen
        float a = min(age, uTau);
        vec3 plane = uOrigin + uDir * ${f(SPEED)} * (uTau - a - ${f(PASS / 2)});
        float o = ${f(ENGINE_OFFSET)} * exp(-a / ${f(MERGE_TIME)}) * aTrail;
        vec3 c = plane + vec3(-uDir.z * o, 0.0, uDir.x * o)
               + vec3(${f(WIND[0])} * a, -${f(SINK)} * a, ${f(WIND[2])} * a);
        // Edge-on to the camera: widen across both the trail and the view
        vec3 toCam = normalize(cameraPosition - c);
        vec3 across = normalize(cross(uDir, toCam));
        float w = ${f(WIDTH0)} + ${f(SPREAD)} * a;
        vec3 p = c + across * aSide * w * 0.5;

        float form = clamp((a - ${f(GAP)}) / 1.2, 0.0, 1.0);
        float fade = pow(max(1.0 - a / ${f(MAX_AGE)}, 0.0), 1.5);
        vAlpha = form * form * (3.0 - 2.0 * form) * fade * step(age, uTau)
               * step(uTau - a, ${f(PASS)});
        vAcross = aSide;
        vTrailAge = a;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSky;
      varying float vAlpha;
      varying float vAcross;
      varying float vTrailAge;

      float cHash(vec2 p) { return fract(sin(dot(p, vec2(23.1, 71.7))) * 43758.5); }
      float cNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 q = fract(p);
        q = q * q * (3.0 - 2.0 * q);
        return mix(mix(cHash(i), cHash(i + vec2(1, 0)), q.x),
                   mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), q.x), q.y);
      }

      void main() {
        // Soft edges; older trail breaks into puffs
        float edge = 1.0 - smoothstep(0.25, 1.0, abs(vAcross));
        float n = cNoise(vec2(vTrailAge * 1.4, vAcross * 1.5 + vTrailAge * 0.1)) * 0.65
                + cNoise(vec2(vTrailAge * 3.7, vAcross * 3.0)) * 0.35;
        float puffs = mix(1.0, 0.45 + 0.9 * n, smoothstep(4.0, 25.0, vTrailAge));
        float a = vAlpha * edge * puffs * 0.62;
        if (a < 0.003) discard;
        vec3 col = mix(vec3(1.0), uSky, 0.15 + 0.4 * vTrailAge / ${f(MAX_AGE)});
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** A twin-engined airliner, nose toward +Z, about 40 m long. */
export function aircraftGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(2, 2, 38, 10).rotateX(Math.PI / 2),
    new THREE.ConeGeometry(2, 4, 10).rotateX(Math.PI / 2).translate(0, 0, 21),
    // Swept wings and tailplane, as flattened boxes
    new THREE.BoxGeometry(17, 0.5, 5).rotateY(-0.5).translate(8.5, -0.8, 1),
    new THREE.BoxGeometry(17, 0.5, 5).rotateY(0.5).translate(-8.5, -0.8, 1),
    new THREE.BoxGeometry(12, 0.4, 3).translate(0, 0.5, -17),
    new THREE.BoxGeometry(0.4, 6, 4).translate(0, 3.5, -16.5),
    // The engines under the wings, where the trails come from
    new THREE.CylinderGeometry(1.2, 1.2, 4, 8)
      .rotateX(Math.PI / 2)
      .translate(ENGINE_OFFSET, -1.8, 4),
    new THREE.CylinderGeometry(1.2, 1.2, 4, 8)
      .rotateX(Math.PI / 2)
      .translate(-ENGINE_OFFSET, -1.8, 4),
  ];
  for (const p of parts) p.deleteAttribute('uv');
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}
