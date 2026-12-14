import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MANTA_SPAN } from './mantaSwim';

/**
 * mantaModel — a procedural giant manta, MANTA_SPAN across, head toward −Z,
 * for one InstancedMesh holding all of them.
 *
 * The disc is a parametric grid — u across the span (−1 … 1), v from
 * leading to trailing edge — so the wings have interior vertices to bend
 * when they flap. The leading edge sweeps back to pointed tips; the body
 * is thickest at the centre and thins to a knife edge at the outline.
 * Two cephalic lobes curl down either side of the mouth, and a thin whip
 * of a tail trails behind.
 *
 * Colours are the oceanic manta's: near-black back with pale chevron
 * shoulder patches, white belly with a dusky margin and a few dark spots.
 * `aSpan` (0 at the midline, 1 at the tips) drives the flap in the vertex
 * shader; each instance carries `aFlap` = (phase, strength).
 */

const BACK = new THREE.Color('#14171c');
const CHEVRON = new THREE.Color('#7d868f');
const BELLY = new THREE.Color('#e4e9ec');
const MARGIN = new THREE.Color('#3a4048');
const SPOT = new THREE.Color('#2a2f36');
/** Fill light on down-facing surfaces (linear RGB, times surface colour). */
const BELLY_FILL = [0.1, 0.17, 0.22];

const H = MANTA_SPAN / 2;
/** Chord at the midline. */
const C = MANTA_SPAN * 0.42;

const SEG_U = 28;
const SEG_V = 10;

function leadingEdge(au: number): number {
  return -0.5 * C + C * 0.62 * Math.pow(au, 1.4);
}
function chord(au: number): number {
  // Falls off fast from the body: a concave trailing edge, pointed tips
  return C * 0.97 * Math.pow(1 - au, 0.9) + 0.02;
}
function thickness(au: number, v: number): number {
  return C * 0.11 * Math.pow(1 - au, 1.2) * Math.pow(Math.sin(Math.PI * v), 0.8);
}

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** One surface of the disc: top (+1) or belly (−1). */
function discSurface(side: 1 | -1): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const span: number[] = [];
  const c = new THREE.Color();
  for (let j = 0; j <= SEG_V; j++) {
    const v = j / SEG_V;
    for (let i = 0; i <= SEG_U; i++) {
      const u = (i / SEG_U) * 2 - 1;
      const au = Math.abs(u);
      const z = leadingEdge(au) + v * chord(au);
      const y = thickness(au, v) * (side > 0 ? 0.75 : -0.45);
      pos.push(u * H, y, z);
      span.push(au);

      if (side > 0) {
        // Chevrons: pale patches on the shoulders, behind the head
        const patch =
          THREE.MathUtils.smoothstep(au, 0.12, 0.22) *
          (1 - THREE.MathUtils.smoothstep(au, 0.42, 0.6)) *
          (1 - THREE.MathUtils.smoothstep(v, 0.25, 0.55)) *
          THREE.MathUtils.smoothstep(v, 0.02, 0.1);
        c.copy(BACK).lerp(CHEVRON, patch * 0.85);
      } else {
        // Dusky margin round the edge, a few dark spots on the belly
        const edge = Math.max(
          THREE.MathUtils.smoothstep(au, 0.7, 0.95),
          1 - THREE.MathUtils.smoothstep(v, 0.0, 0.12),
          THREE.MathUtils.smoothstep(v, 0.85, 1.0),
        );
        c.copy(BELLY).lerp(MARGIN, edge * 0.8);
        if (au < 0.35 && v > 0.3 && v < 0.85 && hash(i, j) > 0.9) c.copy(SPOT);
      }
      col.push(c.r, c.g, c.b);
    }
  }
  const index: number[] = [];
  const row = SEG_U + 1;
  for (let j = 0; j < SEG_V; j++) {
    for (let i = 0; i < SEG_U; i++) {
      const a = j * row + i;
      const b = a + 1;
      const d = a + row;
      const e = d + 1;
      // Wound to face outward: up for the top, down for the belly
      if (side > 0) index.push(a, d, b, b, d, e);
      else index.push(a, b, d, b, e, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSpan', new THREE.Float32BufferAttribute(span, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function solid(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSpan', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}

export function mantaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [discSurface(1), discSurface(-1)];

  // Cephalic lobes: flat paddles either side of the mouth, curled down
  for (const s of [-1, 1]) {
    parts.push(
      solid(
        new THREE.SphereGeometry(1, 8, 5)
          .scale(C * 0.05, C * 0.02, C * 0.16)
          .rotateX(-0.45) // forward tips curl down
          .translate(s * C * 0.2, -C * 0.03, -0.5 * C - C * 0.1),
        BACK,
      ),
    );
  }

  // Tail: a thin whip, about a disc length
  parts.push(
    solid(
      new THREE.ConeGeometry(C * 0.022, C * 0.9, 5)
        .rotateX(Math.PI / 2) // apex toward +Z
        .translate(0, 0, 0.5 * C + C * 0.4),
      BACK,
    ),
  );

  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function mantaMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSpan;
        attribute vec2 aFlap; // phase, strength
        varying float vBelly;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        // Tilt the normal with the wing's slope, so the light moves on it
        float slope = cos(aFlap.x - aSpan * 1.6) * 1.6 * aFlap.y * ${(H * 0.32).toFixed(3)} / ${H.toFixed(3)};
        objectNormal.x -= sign(position.x) * slope * aSpan;
        objectNormal = normalize(objectNormal);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Flap: a wave out along each wing, nothing at the midline, the
        // tips sweeping furthest; the tips also trail a little
        float bend = pow(aSpan, 1.6) * aFlap.y;
        transformed.y += sin(aFlap.x - aSpan * 1.6) * bend * ${(H * 0.32).toFixed(3)};
        transformed.z += cos(aFlap.x - aSpan * 1.6) * bend * ${(H * 0.05).toFixed(3)};
        // How much this surface faces the sea floor, in world space
        mat3 toWorld = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          toWorld *= mat3(instanceMatrix);
        #endif
        vBelly = clamp(-normalize(toWorld * objectNormal).y, 0.0, 1.0);`,
      );
    // Underwater almost nothing lights a surface from below, so the white
    // belly rendered near-black. Real mantas show it clearly from beneath:
    // light scattered back up through the water. A soft blue fill on
    // down-facing surfaces stands in for that; it scales with the surface
    // colour, so the dark back and margin stay dark.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n        varying float vBelly;`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(${BELLY_FILL.map((v) => v.toFixed(3)).join(', ')}) * vBelly;`,
      );
  };
  m.customProgramCacheKey = () => 'manta';
  return m;
}
