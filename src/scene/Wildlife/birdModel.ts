import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * birdModel — a procedural seabird, head toward −Z, wings along ±X, for an
 * InstancedMesh holding a whole species.
 *
 * A slim lathed body with a round head and a short beak, a wedge tail, and
 * long narrow wings built as strips along the span so the vertex shader can
 * bend them: the inner wing lifts first and the outer wing follows a beat
 * later, which reads as a real downstroke rather than a hinge. Gliding, the
 * wings hold the shallow "M" of a gull's crank. Each instance carries its
 * own wingbeat phase and strength in `aFlap`.
 */

export interface BirdSpec {
  /** Wingtip to wingtip, world units (≈ m). */
  span: number;
  /** Beak to tail. */
  length: number;
  body: THREE.ColorRepresentation;
  /** Upper wing (and back). */
  wing: THREE.ColorRepresentation;
  /** Outer wing and tips. */
  tip: THREE.ColorRepresentation;
  beak: THREE.ColorRepresentation;
  /** Bill length as a fraction of body length (default 0.14). */
  beakLength?: number;
  /** Bill thickness as a fraction of body length (default 0.025). */
  beakWidth?: number;
  /** A long, deeply forked tail (frigatebirds) instead of a wedge. */
  forkedTail?: boolean;
  /** Two long, fine central tail streamers (tropicbirds), as a fraction
   *  of body length, behind a short wedge. */
  streamers?: number;
  /** Upperparts (back, head, neck and tail) where they differ from the
   *  underparts, `body`: blended over by height on the body. */
  back?: THREE.ColorRepresentation;
}

/** Herring gull: white, pale grey mantle, black tips, yellow bill. */
export const GULL: BirdSpec = {
  span: 1.45,
  length: 0.6,
  body: '#eef1f2',
  wing: '#a9b4bb',
  tip: '#1d2024',
  beak: '#e5c143',
};

/** Wedge-tailed shearwater (pale morph): dark brown above, a pale belly,
 *  long narrow wings, a slender dark hooked bill. */
export const SHEARWATER: BirdSpec = {
  span: 1.0,
  length: 0.44,
  body: '#d8d4cc',
  back: '#3b322b',
  wing: '#3a312a',
  tip: '#2a241f',
  beak: '#4a4744',
  beakLength: 0.11,
  beakWidth: 0.02,
};

/** White-tailed tropicbird: white, a black bar across each wing and black
 *  outer primaries, a yellow-orange bill, tail streamers longer than the
 *  bird itself. */
export const TROPICBIRD: BirdSpec = {
  span: 0.95,
  length: 0.4,
  body: '#f6f7f5',
  wing: '#eef0ee',
  tip: '#1e2124',
  beak: '#f0a43a',
  beakLength: 0.15,
  beakWidth: 0.028,
  streamers: 1.05,
};

/** Black-browed albatross: white body, dark upperwing, pale bill. */
/** Brown pelican: grey-brown body and wings, dark flight feathers, a long
 *  bill over a deep pouch. */
export const PELICAN: BirdSpec = {
  span: 2.1,
  length: 1.15,
  body: '#8a7f72',
  wing: '#5f5a54',
  tip: '#2a2826',
  beak: '#a08458',
  beakLength: 0.34,
  beakWidth: 0.04,
};

/** Northern gannet: white, black wingtips, a dagger of a pale bill. */
export const GANNET: BirdSpec = {
  span: 1.8,
  length: 0.95,
  body: '#f4f3ee',
  wing: '#f0efea',
  tip: '#1b1c1e',
  beak: '#b9c3c6',
  beakLength: 0.17,
  beakWidth: 0.03,
};

/** Magnificent frigatebird: all black, long angular wings, a hooked
 *  grey bill and a deeply forked tail. */
export const FRIGATEBIRD: BirdSpec = {
  span: 2.25,
  length: 1.0,
  body: '#141517',
  wing: '#191a1c',
  tip: '#0f1011',
  beak: '#7d8286',
  beakLength: 0.2,
  beakWidth: 0.02,
  forkedTail: true,
};

/** Brown booby: chocolate brown head, neck, back and tail, a sharply
 *  white belly, a pale yellow bill. */
export const BROWN_BOOBY: BirdSpec = {
  span: 1.45,
  length: 0.8,
  body: '#e8e5dd',
  back: '#4a3a2c',
  wing: '#4a3b2e',
  tip: '#33281f',
  beak: '#e0d07a',
  beakLength: 0.16,
  beakWidth: 0.03,
};

export const ALBATROSS: BirdSpec = {
  span: 2.3,
  length: 0.85,
  body: '#f2f3f2',
  wing: '#2f3236',
  tip: '#25282b',
  beak: '#d9a648',
};

function colour(geometry: THREE.BufferGeometry, c: THREE.ColorRepresentation): void {
  const col = new THREE.Color(c);
  const n = geometry.getAttribute('position').count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([col.r, col.g, col.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
}

/** One wing as a strip of quads from root (x = 0) to tip (x = side·half). */
function wing(spec: BirdSpec, side: 1 | -1): THREE.BufferGeometry {
  const half = spec.span / 2;
  const segments = 8;
  const rootChord = spec.length * 0.42;
  const tipChord = spec.length * 0.14;
  const wingTop = new THREE.Color(spec.wing);
  const tipCol = new THREE.Color(spec.tip);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = side * u * half;
    // Chord tapers outward; the whole wing sweeps back toward the tip
    const chord = rootChord + (tipChord - rootChord) * u * u;
    const lead = -spec.length * 0.08 + u * u * spec.length * 0.18;
    positions.push(x, 0, lead, x, 0, lead + chord);
    const c = wingTop.clone().lerp(tipCol, THREE.MathUtils.smoothstep(u, 0.7, 0.85));
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Double-sided material: winding needn't follow the side
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function birdGeometry(spec: BirdSpec): THREE.BufferGeometry {
  const L = spec.length;

  const stations: [number, number][] = [
    [0.0, 0.0],
    [0.12, 0.04],
    [0.35, 0.085],
    [0.6, 0.09],
    [0.8, 0.07],
    [0.9, 0.06],
    [1.0, 0.0],
  ];
  const body = new THREE.LatheGeometry(
    stations.map(([s, r]) => new THREE.Vector2(r * L, s * L)),
    10,
  )
    .rotateX(-Math.PI / 2) // head toward −Z
    .translate(0, 0, L * 0.45);
  if (spec.back) {
    // Dark above, pale below, the line a little under the side, and the
    // whole neck and head dark (the booby's brown hood)
    const top = new THREE.Color(spec.back);
    const under = new THREE.Color(spec.body);
    const pos = body.getAttribute('position');
    const data = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / L;
      const z = pos.getZ(i) / L;
      const hood = THREE.MathUtils.smoothstep(-z, 0.18, 0.3);
      c.copy(under).lerp(top, Math.max(THREE.MathUtils.smoothstep(y, -0.03, 0.01), hood));
      data.set([c.r, c.g, c.b], i * 3);
    }
    body.setAttribute('color', new THREE.BufferAttribute(data, 3));
  } else {
    colour(body, spec.body);
  }

  const head = new THREE.SphereGeometry(L * 0.075, 8, 6).translate(0, L * 0.03, -L * 0.5);
  colour(head, spec.back ?? spec.body);

  const bill = spec.beakLength ?? 0.14;
  const beak = new THREE.ConeGeometry(L * (spec.beakWidth ?? 0.025), L * bill, 6)
    .rotateX(-Math.PI / 2)
    .translate(0, L * 0.02, -L * (0.55 + bill / 2));
  colour(beak, spec.beak);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(-L * 0.05, 0);
  tailShape.lineTo(L * 0.05, 0);
  if (spec.forkedTail) {
    // Two long streamers either side of a deep notch
    tailShape.lineTo(L * 0.13, L * 0.5);
    tailShape.lineTo(L * 0.09, L * 0.5);
    tailShape.lineTo(0, L * 0.14);
    tailShape.lineTo(-L * 0.09, L * 0.5);
    tailShape.lineTo(-L * 0.13, L * 0.5);
  } else if (spec.streamers) {
    // A short wedge, and from its middle two fine streamers side by side
    const S = L * (0.2 + spec.streamers);
    tailShape.lineTo(L * 0.08, L * 0.16);
    tailShape.lineTo(L * 0.022, L * 0.2);
    tailShape.lineTo(L * 0.016, S);
    tailShape.lineTo(0, S * 0.985);
    tailShape.lineTo(-L * 0.016, S);
    tailShape.lineTo(-L * 0.022, L * 0.2);
    tailShape.lineTo(-L * 0.08, L * 0.16);
  } else {
    tailShape.lineTo(L * 0.09, L * 0.2);
    tailShape.lineTo(-L * 0.09, L * 0.2);
  }
  tailShape.lineTo(-L * 0.05, 0);
  const tail = new THREE.ShapeGeometry(tailShape)
    .rotateX(Math.PI / 2) // into XZ, trailing toward +Z
    .translate(0, 0, L * 0.38);
  colour(tail, spec.back ?? spec.body);

  const parts = [body, head, beak, tail, wing(spec, 1), wing(spec, -1)];
  parts.forEach((g) => {
    if (g.getAttribute('uv')) g.deleteAttribute('uv');
  });
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/**
 * `foldable` adds a per-instance `aFold` (0 = wings out, 1 = folded): the
 * wings sweep back along the body and narrow in, and stop beating.
 */
export function birdMaterial(spec: BirdSpec, foldable = false): THREE.MeshStandardMaterial {
  const half = (spec.span / 2).toFixed(3);
  const root = (spec.length * 0.08).toFixed(3);
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aFlap; // wingbeat phase, strength
        ${foldable ? 'attribute float aFold;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Spanwise distance out from the wing root, as a fraction of the half span
        float span = max(abs(position.x) - ${root}, 0.0) / ${half};
        float elbow = max(span - 0.45, 0.0);
        float beat = sin(aFlap.x);
        float follow = sin(aFlap.x - 0.9); // the outer wing lags
        float s = aFlap.y;
        // Glide: a gull's crank — inner wing up a little, hand drooping
        float glide = span * 0.12 - elbow * 0.35;
        float lift = span * beat * 0.55 + elbow * follow * 0.45;
        transformed.y += ${half} * (mix(glide, lift, s));
        ${
          foldable
            ? `// Folded: the beat dies away and the wing sweeps back along the flank
        transformed.y *= mix(1.0, 0.1, step(0.001, span) * aFold);
        float reach = max(abs(transformed.x) - ${root}, 0.0);
        transformed.x -= sign(transformed.x) * reach * 0.82 * aFold;
        transformed.z += reach * 0.95 * aFold;`
            : ''
        }`,
      );
  };
  if (foldable) m.customProgramCacheKey = () => 'bird-foldable';
  return m;
}
