import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WHALE_SHARK_LENGTH } from './whaleSharkSwim';

/**
 * whaleSharkModel — a procedural whale shark, WHALE_SHARK_LENGTH long,
 * head toward −Z, with three remoras riding under its belly.
 *
 * A lathed body widened and flattened toward the broad, blunt head, a
 * wide mouth straight across the front, five gill slits each side, a
 * tall first dorsal, a small second, sickle pectorals and a tall crescent
 * tail. Blue-grey above, white below.
 *
 * The checkerboard of pale spots between pale vertical stripes, finer
 * spots on the head, is drawn in the fragment shader from the
 * undeformed object-space position, so it stays sharp at any distance
 * the camera gets to; vertex colours would smear it across the lathe's
 * coarse rings. `aPattern` marks what gets it (body and fins, not eyes or
 * remoras).
 *
 * Swimming is the shark's lateral tail wave, slower and broader, driven by
 * the `uSwim` uniform (phase, strength). Like the manta, down-facing
 * surfaces get a soft fill so the white belly reads from below.
 */

const L = WHALE_SHARK_LENGTH;

const BACK = new THREE.Color('#33414d');
const FLANK = new THREE.Color('#566573');
const BELLY = new THREE.Color('#dfe4e6');
const EYE = new THREE.Color('#0b0d0f');
const REMORA = new THREE.Color('#3e4347');
const REMORA_STRIPE = new THREE.Color('#9aa0a3');

const shade = new THREE.Color();

function paint(
  g: THREE.BufferGeometry,
  colorAt: (p: THREE.Vector3, ny: number) => THREE.Color,
  pattern: number,
) {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g.computeVertexNormals();
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = colorAt(p, nor.getY(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute(
    'aPattern',
    new THREE.BufferAttribute(new Float32Array(pos.count).fill(pattern), 1),
  );
}

function countershade(_: THREE.Vector3, ny: number): THREE.Color {
  shade.copy(BELLY).lerp(FLANK, THREE.MathUtils.smoothstep(ny, -0.5, -0.15));
  return shade.lerp(BACK, THREE.MathUtils.smoothstep(ny, -0.05, 0.45));
}

/** A fin from a 2D outline, in the YZ plane (vertical), root at y = 0. */
function verticalFin(shape: THREE.Shape): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(shape, 8).rotateY(-Math.PI / 2); // shape X → +Z
}

export function whaleSharkGeometry(): THREE.BufferGeometry {
  // Body, tail (0) to snout (1): radius as a fraction of length. Blunt at
  // the front: the head ends in a broad flat face, not a point.
  const stations: [number, number][] = [
    [0.0, 0.012],
    [0.08, 0.024],
    [0.2, 0.05],
    [0.35, 0.084],
    [0.5, 0.104],
    [0.65, 0.112],
    [0.78, 0.106],
    [0.88, 0.094],
    [0.94, 0.08],
    [0.975, 0.064],
    [0.993, 0.044],
    [1.0, 0.0],
  ];
  const body = new THREE.LatheGeometry(
    stations.map(([s, r]) => new THREE.Vector2(r * L, s * L)),
    24,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, 0, L / 2);
  // Widen and flatten toward the head
  const pos = body.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.smoothstep(-pos.getZ(i), L * 0.05, L * 0.45);
    pos.setX(i, pos.getX(i) * (1 + 0.32 * h));
    pos.setY(i, pos.getY(i) * (0.92 - 0.2 * h));
  }
  paint(body, countershade, 1);

  // First dorsal: tall, swept back, a little behind mid-body
  const d1 = new THREE.Shape();
  d1.moveTo(0, 0);
  d1.quadraticCurveTo(L * 0.05, L * 0.08, L * 0.1, L * 0.12);
  d1.quadraticCurveTo(L * 0.12, L * 0.125, L * 0.12, L * 0.1);
  d1.quadraticCurveTo(L * 0.11, L * 0.04, L * 0.15, 0);
  d1.lineTo(0, 0);
  const dorsal = verticalFin(d1).translate(0, L * 0.09, L * 0.02);
  paint(dorsal, () => BACK, 1);

  // Second dorsal: small, near the tail
  const d2 = new THREE.Shape();
  d2.moveTo(0, 0);
  d2.lineTo(L * 0.025, L * 0.035);
  d2.lineTo(L * 0.055, 0);
  d2.lineTo(0, 0);
  const dorsal2 = verticalFin(d2).translate(0, L * 0.04, L * 0.26);
  paint(dorsal2, () => BACK, 1);

  // Tail: a tall crescent, the upper lobe a little longer
  const tl = new THREE.Shape();
  tl.moveTo(0, 0);
  tl.quadraticCurveTo(L * 0.06, L * 0.08, L * 0.14, L * 0.2); // upper leading edge
  tl.quadraticCurveTo(L * 0.1, L * 0.08, L * 0.09, 0); // trailing curve
  tl.quadraticCurveTo(L * 0.1, -L * 0.06, L * 0.12, -L * 0.14); // lower lobe
  tl.quadraticCurveTo(L * 0.05, -L * 0.06, 0, 0);
  const tail = verticalFin(tl).translate(0, 0, L / 2 - L * 0.03);
  paint(tail, () => BACK, 1);

  // Pectorals: long sickles, swept back and drooping
  const pecs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(L * 0.1, L * 0.02, L * 0.19, L * 0.13); // leading edge
    s.quadraticCurveTo(L * 0.15, L * 0.11, L * 0.12, L * 0.12); // sickle tip
    s.quadraticCurveTo(L * 0.05, L * 0.1, 0, L * 0.09); // trailing edge
    s.lineTo(0, 0);
    const g = new THREE.ShapeGeometry(s, 8)
      .rotateX(Math.PI / 2) // into XZ, chord toward +Z
      .rotateZ(-0.3) // droop
      .scale(side, 1, 1)
      .translate(side * L * 0.1, -L * 0.06, -L * 0.16);
    // Wind it face-up, so the mirrored fin isn't lit from below
    g.computeVertexNormals();
    if (g.getAttribute('normal').getY(0) < 0) {
      const index = g.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const b = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, b);
      }
    }
    paint(g, () => BACK, 1);
    pecs.push(g);
  }

  // Eyes: small, low on the sides of the head, just behind the mouth
  const eyes = [-1, 1].map((side) => {
    const g = new THREE.SphereGeometry(L * 0.007, 8, 6).translate(
      side * L * 0.078,
      L * 0.004,
      -L * 0.455,
    );
    paint(g, () => EYE, 0);
    return g;
  });

  // Remoras: suckerfish clamped to the belly, dark with a pale stripe
  const remoras = (
    [
      [-0.045, -0.035],
      [0.05, 0.02],
      [0.0, 0.1],
    ] as const
  ).map(([x, z]) => {
    const g = new THREE.SphereGeometry(1, 10, 6)
      .scale(L * 0.011, L * 0.008, L * 0.04)
      // Seated against the curved belly: lower under the midline, higher
      // out toward the flank (body radius ≈ 0.105 L there, 0.92 deep)
      .translate(x * L, -Math.sqrt(0.105 ** 2 - x * x) * 0.92 * L - L * 0.004, z * L);
    paint(
      g,
      (p) =>
        shade
          .copy(REMORA)
          .lerp(REMORA_STRIPE, Math.abs(p.x - x * L) < L * 0.003 ? 0.7 : 0),
      0,
    );
    return g;
  });

  const parts = [body, dorsal, dorsal2, tail, ...pecs, ...eyes, ...remoras];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Fill light on down-facing surfaces (linear RGB, times surface colour). */
const BELLY_FILL = [0.08, 0.14, 0.18];

export function whaleSharkMaterial(): {
  material: THREE.MeshStandardMaterial;
  uniforms: { uSwim: { value: THREE.Vector2 } };
} {
  const uniforms = { uSwim: { value: new THREE.Vector2(0, 0) } };
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSwim = uniforms.uSwim;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec2 uSwim; // phase, strength
        attribute float aPattern;
        varying vec3 vObj;
        varying float vPattern;
        varying float vUp;
        varying float vFwd;
        varying float vBelly;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = position;
        vPattern = aPattern;
        vUp = objectNormal.y;
        vFwd = -objectNormal.z;
        // Lateral wave down the body: the broad head holds still, the tail
        // sweeps widest. A long, slow wave for a ten-metre animal.
        float along = clamp((position.z + ${(L * 0.2).toFixed(3)}) / ${(L * 0.75).toFixed(3)}, 0.0, 1.0);
        transformed.x += sin(uSwim.x - position.z * 0.5) * along * along * uSwim.y * ${(L * 0.07).toFixed(3)};
        vBelly = clamp(-normalize(mat3(modelMatrix) * objectNormal).y, 0.0, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vObj;
        varying float vPattern;
        varying float vUp;
        varying float vFwd;
        varying float vBelly;
        float wsHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float z = vObj.z;
          // Around-the-body coordinate: arc length round a nominal radius
          float around = atan(vObj.x, vObj.y) * ${(L * 0.1).toFixed(3)};
          float head = smoothstep(${(-L * 0.28).toFixed(3)}, ${(-L * 0.36).toFixed(3)}, z);
          // Spots in a grid of cells; behind the head, pale stripes run
          // round the body along the cell edges
          float cellSize = mix(${(L * 0.042).toFixed(3)}, ${(L * 0.024).toFixed(3)}, head);
          vec2 cell = vec2(z, around) / cellSize;
          vec2 id = floor(cell);
          vec2 f = fract(cell) - 0.5;
          vec2 jitter = vec2(wsHash(id), wsHash(id + 7.1)) - 0.5;
          float r = 0.1 + 0.07 * wsHash(id + 3.3);
          float spot = 1.0 - smoothstep(r, r + 0.06, length(f - jitter * 0.32));
          float stripe = smoothstep(0.45, 0.48, abs(f.x)) * (1.0 - head);
          // Pale ridges along the back
          float ridge = 1.0 - smoothstep(0.02, 0.05, abs(abs(around) - ${(L * 0.06).toFixed(3)}) / ${(L * 0.1).toFixed(3)});
          float mark = max(max(spot, stripe * 0.75), ridge * 0.45 * (1.0 - head));
          // On the back and flanks only; the belly is plain white
          mark *= smoothstep(-0.45, -0.1, vUp) * vPattern;
          // Not on the blunt front face, where the around-body coordinate
          // pinches to a point and the grid would fan out into a sunburst
          mark *= 1.0 - smoothstep(0.35, 0.65, vFwd);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.56, 0.58), mark * 0.85);
          // Gill slits: five dark bars down each side behind the head
          float gz = (z + ${(L * 0.36).toFixed(3)}) / ${(L * 0.016).toFixed(3)};
          float gill = step(0.0, gz) * step(gz, 9.0) * (1.0 - smoothstep(0.12, 0.25, abs(fract(gz * 0.5) - 0.5)));
          gill *= smoothstep(0.3, 0.6, abs(vObj.x) / ${(L * 0.13).toFixed(3)}) * step(abs(vUp), 0.6) * vPattern;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.1, 0.12), gill * 0.8);
          // The mouth: a wide dark slot straight across the blunt front
          float mouth = step(z, ${(-L * 0.487).toFixed(3)}) * (1.0 - smoothstep(${(L * 0.006).toFixed(3)}, ${(L * 0.009).toFixed(3)}, abs(vObj.y + ${(L * 0.008).toFixed(3)})));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.03, 0.04), mouth * vPattern);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(${BELLY_FILL.map((v) => v.toFixed(3)).join(', ')}) * vBelly;`,
      );
  };
  m.customProgramCacheKey = () => 'whale-shark';
  return { material: m, uniforms };
}
