import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SAILFISH_LENGTH } from './baitBallSchool';

/**
 * sailfishModel — a procedural sailfish, SAILFISH_LENGTH from bill tip to
 * tail, head toward −Z, drawn as one mesh.
 *
 * A slender, side-flattened body behind a long spear of a bill; a deeply
 * forked, crescent tail; small pectorals; and the sail — the great dorsal
 * that runs most of the back. Uniforms drive it:
 *
 *   uSail   0 … 1: the sail folds flat into its groove when cruising and
 *           is thrown up, tall, as the fish charges (to herd and to turn
 *           sharply).
 *   uFlash  0 … 1: hunting sailfish light up — pale vertical bars on the
 *           flanks, the sail flushing a brighter cobalt.
 *   uSwim   tail-beat phase; the body wave sweeps side to side.
 *
 * `aPart` tells the shader what each vertex is: 0 body, 1 sail, 2 fin,
 * 3 bill. On the sail, `aSail` is height above the back, 0 … 1.
 */

const L = SAILFISH_LENGTH;
const BILL = 0.16 * L;
const BODY = L - BILL;
/** The body runs from z = −L/2 + BILL (snout) to z = +L/2 (tail base). */
const SNOUT = -L / 2 + BILL;

function tag(g: THREE.BufferGeometry, part: number, sail?: (p: THREE.Vector3) => number) {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const a = new Float32Array(pos.count).fill(part);
  const h = new Float32Array(pos.count);
  const p = new THREE.Vector3();
  if (sail)
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      h[i] = sail(p);
    }
  g.setAttribute('aPart', new THREE.BufferAttribute(a, 1));
  g.setAttribute('aSail', new THREE.BufferAttribute(h, 1));
  return g;
}

/** A fin from a 2D outline (x → +Z tailward, y up), in the YZ plane. */
const verticalFin = (shape: THREE.Shape) =>
  new THREE.ShapeGeometry(shape, 8).rotateY(-Math.PI / 2);

export function sailfishGeometry(): THREE.BufferGeometry {
  // Body: snout (0) to tail base (1), radius as a fraction of length
  const stations: [number, number][] = [
    [0.0, 0.0],
    [0.04, 0.022],
    [0.12, 0.045],
    [0.3, 0.062],
    [0.5, 0.058],
    [0.72, 0.04],
    [0.9, 0.018],
    [1.0, 0.012],
  ];
  const body = new THREE.LatheGeometry(
    stations.map(([s, r]) => new THREE.Vector2(r * L, -s * BODY)),
    16,
  )
    .rotateX(-Math.PI / 2) // lathe −Y (snout → tail) → +Z
    .translate(0, 0, SNOUT)
    .scale(0.62, 1, 1); // flattened side to side
  body.computeVertexNormals();
  tag(body, 0);

  // The bill: a thin spear forward of the snout, the upper jaw
  const bill = new THREE.ConeGeometry(0.012 * L, BILL, 8)
    .rotateX(-Math.PI / 2)
    .translate(0, 0.01 * L, SNOUT - BILL / 2 + 0.01);
  tag(bill, 3);

  // The sail: tall at the front, running back most of the body
  const sh = 0.3 * L;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0.02 * L, sh * 0.85);
  s.quadraticCurveTo(0.1 * L, sh * 1.05, 0.2 * L, sh * 0.95);
  s.quadraticCurveTo(0.34 * L, sh * 0.8, 0.46 * L, sh * 0.45);
  s.quadraticCurveTo(0.5 * L, sh * 0.2, 0.52 * L, 0);
  s.lineTo(0, 0);
  const backY = 0.045 * L;
  const sailStart = SNOUT + 0.14 * BODY;
  const sail = verticalFin(s).translate(0, backY, sailStart);
  tag(sail, 1, (p) => Math.max(0, (p.y - backY) / sh));

  // Crescent tail: two long, swept lobes
  const t = new THREE.Shape();
  t.moveTo(0, 0);
  t.quadraticCurveTo(0.06 * L, 0.06 * L, 0.16 * L, 0.17 * L);
  t.quadraticCurveTo(0.09 * L, 0.06 * L, 0.09 * L, 0);
  t.quadraticCurveTo(0.09 * L, -0.06 * L, 0.16 * L, -0.17 * L);
  t.quadraticCurveTo(0.06 * L, -0.06 * L, 0, 0);
  const tail = verticalFin(t).translate(0, 0, L / 2 - 0.02 * L);
  tag(tail, 2);

  // Second dorsal and anal: a small keel above and below near the tail
  const k = new THREE.Shape();
  k.moveTo(0, 0);
  k.lineTo(0.03 * L, 0.035 * L);
  k.lineTo(0.07 * L, 0);
  k.lineTo(0, 0);
  const anal = verticalFin(k)
    .scale(1, -1, 1)
    .translate(0, -0.035 * L, L / 2 - 0.2 * L);
  tag(anal, 2);

  // Pectorals: short, swept back and down
  const pecs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const f = new THREE.Shape();
    f.moveTo(0, 0);
    f.quadraticCurveTo(0.05 * L, 0.01 * L, 0.11 * L, 0.04 * L);
    f.lineTo(0.03 * L, 0.03 * L);
    f.lineTo(0, 0);
    const g = new THREE.ShapeGeometry(f, 4)
      .rotateX(Math.PI / 2)
      .rotateZ(-0.6)
      .scale(side, 1, 1)
      .translate(side * 0.035 * L, -0.02 * L, SNOUT + 0.17 * BODY);
    tag(g, 2);
    pecs.push(g);
  }

  const parts = [body, bill, sail, tail, anal, ...pecs];
  for (const p of parts) if (!p.getAttribute('normal')) p.computeVertexNormals();
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export interface SailfishUniforms {
  uSail: THREE.IUniform<number>;
  uFlash: THREE.IUniform<number>;
  uSwim: THREE.IUniform<number>;
}

export function createSailfishUniforms(): SailfishUniforms {
  return { uSail: { value: 0 }, uFlash: { value: 0 }, uSwim: { value: 0 } };
}

const VERT = /* glsl */ `
  attribute float aPart;
  attribute float aSail;
  uniform float uSail;
  uniform float uSwim;
  varying float vPart;
  varying vec3 vLocal;
`;

const FRAG = /* glsl */ `
  uniform float uFlash;
  varying float vPart;
  varying vec3 vLocal;

  float sfHash(vec2 p) { return fract(sin(dot(p, vec2(17.1, 113.7))) * 43758.5); }

  vec3 sailfishColour() {
    float L = ${L.toFixed(3)};
    if (vPart > 2.5) return vec3(0.1, 0.12, 0.16); // bill
    if (vPart > 1.5) return vec3(0.12, 0.17, 0.3); // fins
    if (vPart > 0.5) {
      // The sail: deep cobalt, peppered with dark spots, flushing bright
      vec3 c = mix(vec3(0.1, 0.16, 0.42), vec3(0.18, 0.34, 0.85), uFlash);
      vec2 g = vec2(vLocal.z, vLocal.y) * 22.0 / L;
      vec2 cell = floor(g);
      float spot = step(0.5, sfHash(cell)) * smoothstep(0.32, 0.2, length(fract(g) - 0.5));
      return mix(c, vec3(0.03, 0.05, 0.12), spot * 0.85);
    }
    // Body: navy back, silver flanks and belly
    float h = vLocal.y / (0.06 * L);
    vec3 c = mix(vec3(0.82, 0.85, 0.88), vec3(0.42, 0.5, 0.6), smoothstep(-0.5, 0.2, h));
    c = mix(c, vec3(0.06, 0.1, 0.22), smoothstep(0.1, 0.6, h));
    // Hunting bars: pale blue stripes down the flanks
    float bar = smoothstep(0.55, 0.85, sin(vLocal.z / L * 70.0)) * smoothstep(0.7, 0.0, abs(h));
    return mix(c, vec3(0.55, 0.72, 0.95), bar * uFlash * 0.8);
  }
`;

export function sailfishMaterial(u: SailfishUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPart = aPart;
        vLocal = position;
        // Fold the sail: down into its groove and swept back
        if (aPart > 0.5 && aPart < 1.5) {
          float up = mix(0.14, 1.0, uSail);
          float above = transformed.y - ${(0.045 * L).toFixed(4)};
          transformed.z += above * (1.0 - up) * 1.4;
          transformed.y = ${(0.045 * L).toFixed(4)} + above * up;
        }
        // Body wave: still at the head, sweeping widest at the tail
        float along = clamp((transformed.z + ${(L * 0.1).toFixed(3)}) / ${(L * 0.6).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(uSwim - transformed.z * 2.2) * along * along * ${(L * 0.06).toFixed(3)};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = sailfishColour();`,
      );
  };
  m.customProgramCacheKey = () => 'sailfish';
  return m;
}
