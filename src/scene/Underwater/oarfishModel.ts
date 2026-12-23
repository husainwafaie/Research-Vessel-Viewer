import * as THREE from 'three';
import { silverGlint } from './fishMaterial';
import { LENGTH as L } from './oarfishDrift';

/**
 * oarfishModel — the giant oarfish: a ribbon of silver from a blunt head
 * to a fine tail, a crimson fin down its whole back, a crest of long red
 * rays over the head, a long ray from under the head on each side ending
 * in a small oar, and big eyes.
 *
 * Snout at the origin, the body out along +Z (head toward −Z, as the
 * other models face), back up. Attributes for the shader: aU, how far
 * down the body (0 snout … 1 tail) a vertex sits or is fixed; aKind,
 * 0 body, 1 dorsal fin, 2 crest, 3 pelvic ray, 4 eye; aOut, 0 at a fin's
 * base to 1 at its tip.
 *
 * The material sways the body in a slow, shallow wave and runs ripples
 * down the dorsal fin (uFin: their phase, advanced by effort); the crest
 * and the oars stream and wave. The skin is silver, glinting with the
 * light overhead, with dark streaks and spots along the flank.
 */

const RINGS = 150;
const SIDES = 14;

/** Half the body's depth and thickness at u (fraction of its length). */
export function bodyDepth(u: number): number {
  const head = Math.sqrt(Math.min(1, u / 0.035));
  const taper = 1 - 0.85 * Math.pow(Math.max(0, (u - 0.25) / 0.75), 1.3);
  return L * 0.019 * head * taper;
}
function bodyThickness(u: number): number {
  return bodyDepth(u) * (0.42 - 0.2 * Math.min(1, u / 0.3));
}

const SILVER = new THREE.Color('#c6d0d8');
const DARK = new THREE.Color('#5d6870');
const CRIMSON = new THREE.Color('#d8323e');
const EYE = new THREE.Color('#0d1114');

class Builder {
  pos: number[] = [];
  col: number[] = [];
  u: number[] = [];
  kind: number[] = [];
  out: number[] = [];
  idx: number[] = [];
  get count() {
    return this.pos.length / 3;
  }
  vert(x: number, y: number, z: number, c: THREE.Color, u: number, kind: number, out: number) {
    this.pos.push(x, y, z);
    this.col.push(c.r, c.g, c.b);
    this.u.push(u);
    this.kind.push(kind);
    this.out.push(out);
  }
  /** A strip of quads between two rows of `n` vertices starting at a and b. */
  strip(a: number, b: number, n: number) {
    for (let i = 0; i < n - 1; i++) this.idx.push(a + i, b + i, a + i + 1, b + i, b + i + 1, a + i + 1);
  }
}

/** A thin ribbon through the points `path`, `width` wide across `side`. */
function ribbon(
  g: Builder,
  path: THREE.Vector3[],
  side: THREE.Vector3,
  width: (k: number) => number,
  u: number,
  kind: number,
  c: THREE.Color,
) {
  const a = g.count;
  path.forEach((p, k) => {
    const w = width(k / (path.length - 1)) / 2;
    g.vert(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, c, u, kind, k / (path.length - 1));
  });
  const b = g.count;
  path.forEach((p, k) => {
    const w = width(k / (path.length - 1)) / 2;
    g.vert(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, c, u, kind, k / (path.length - 1));
  });
  g.strip(a, b, path.length);
}

export function oarfishGeometry(): THREE.BufferGeometry {
  const g = new Builder();

  // Body: a compressed oval section, rounded at the snout, the very tail
  // pinched to a point
  for (let i = 0; i <= RINGS; i++) {
    const u = i / RINGS;
    const z = u * L;
    const h = Math.max(bodyDepth(u), 1e-4) * (i === RINGS ? 0.05 : 1);
    const w = Math.max(bodyThickness(u), 1e-4) * (i === RINGS ? 0.05 : 1);
    // The snout slopes back from the mouth up to the brow
    const snout = Math.max(0, 1 - u / 0.03);
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y = Math.sign(s) * Math.pow(Math.abs(s), 0.85) * h;
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.85) * w;
      g.vert(x, y, z + (y > 0 ? snout * snout * L * 0.012 : 0), SILVER, u, 0, y / Math.max(h, 1e-4));
    }
  }
  for (let i = 0; i < RINGS; i++) {
    const a = i * (SIDES + 1);
    const b = a + SIDES + 1;
    for (let j = 0; j < SIDES; j++)
      g.idx.push(a + j, a + j + 1, b + j, b + j, a + j + 1, b + j + 1);
  }

  // Dorsal fin: from behind the crest to the tail, a low red fringe
  const FIN = 220;
  const finBase = g.count;
  for (let i = 0; i <= FIN; i++) {
    const u = 0.05 + (i / FIN) * 0.95;
    g.vert(0, bodyDepth(u) * 0.96, u * L, CRIMSON, u, 1, 0);
  }
  const finTop = g.count;
  for (let i = 0; i <= FIN; i++) {
    const u = 0.05 + (i / FIN) * 0.95;
    const height = L * 0.012 * (0.7 + 0.3 * Math.min(1, (u - 0.05) / 0.1)) * (1 - 0.6 * Math.pow(u, 3));
    g.vert(0, bodyDepth(u) + height, u * L + L * 0.004, CRIMSON, u, 1, 1);
  }
  g.strip(finBase, finTop, FIN + 1);

  // Crest: long rays raked up and back off the brow
  const across = new THREE.Vector3(1, 0, 0);
  const CREST = 8;
  for (let k = 0; k < CREST; k++) {
    const u = 0.026 + k * 0.0045;
    const len = L * (0.075 - Math.abs(k - 2.5) * 0.008);
    const rake = 0.35 + k * 0.1;
    const root = new THREE.Vector3(0, bodyDepth(u) * 0.95, u * L);
    const path: THREE.Vector3[] = [];
    for (let s = 0; s <= 6; s++) {
      const f = s / 6;
      // Curving back as it rises, a little droop at the tip
      const ang = Math.PI / 2 - rake * f - 0.25 * f * f;
      path.push(root.clone().add(new THREE.Vector3(0, Math.sin(ang) * len * f, Math.cos(ang) * len * f + len * f * 0.2)));
    }
    ribbon(g, path, across, (f) => L * 0.004 * (1 - 0.6 * f), u, 2, CRIMSON);
  }

  // Pelvic rays: one each side from under the head, long and fine,
  // swept down and back, each ending in a little oar
  for (const sideSign of [-1, 1]) {
    const u = 0.045;
    const len = L * 0.16;
    const root = new THREE.Vector3(sideSign * bodyThickness(u) * 0.8, -bodyDepth(u) * 0.9, u * L);
    const path: THREE.Vector3[] = [];
    for (let s = 0; s <= 10; s++) {
      const f = s / 10;
      path.push(
        root.clone().add(new THREE.Vector3(sideSign * len * 0.12 * f, -len * 0.55 * f, len * 0.83 * f)),
      );
    }
    const flat = new THREE.Vector3(1, 0, 0.0);
    ribbon(
      g,
      path,
      flat,
      (f) => L * (0.003 + 0.011 * Math.max(0, 1 - Math.abs(f - 0.93) / 0.07)),
      u,
      3,
      CRIMSON,
    );
  }

  // Eyes: big and dark, ringed silver
  for (const sideSign of [-1, 1]) {
    const u = 0.013;
    const r = L * 0.0045;
    const cx = sideSign * bodyThickness(u) * 0.95;
    const cy = bodyDepth(u) * 0.15;
    const cz = u * L;
    const start = g.count;
    const lat = 6;
    const lon = 10;
    for (let i = 0; i <= lat; i++) {
      // Just off the poles, so no triangle there collapses to a point
      const th = 0.02 + (i / lat) * (Math.PI - 0.04);
      for (let j = 0; j <= lon; j++) {
        const ph = (j / lon) * Math.PI * 2;
        const nx = Math.cos(th);
        const ny = Math.sin(th) * Math.cos(ph);
        const nz = Math.sin(th) * Math.sin(ph);
        // Facing outward: the hemisphere bulging from the side
        const rim = Math.abs(nx * sideSign) < 0.35;
        g.vert(cx + nx * r * 0.6, cy + ny * r, cz + nz * r, rim ? SILVER : EYE, u, 4, 0);
      }
    }
    for (let i = 0; i < lat; i++)
      for (let j = 0; j < lon; j++) {
        const a = start + i * (lon + 1) + j;
        const b = a + lon + 1;
        g.idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
  geo.setAttribute('aU', new THREE.Float32BufferAttribute(g.u, 1));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(g.kind, 1));
  geo.setAttribute('aOut', new THREE.Float32BufferAttribute(g.out, 1));
  geo.setIndex(g.idx);
  geo.computeVertexNormals();
  // The body sways and the fins stream: leave room round it
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 1;
  return geo;
}

export interface OarfishUniforms {
  uTime: THREE.IUniform<number>;
  uFin: THREE.IUniform<number>;
  /** 0 hanging … 1 gliding: how much the body waves. */
  uSwim: THREE.IUniform<number>;
}

export function createOarfishUniforms(): OarfishUniforms {
  return { uTime: { value: 0 }, uFin: { value: 0 }, uSwim: { value: 0 } };
}

export function oarfishMaterial(u: OarfishUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aU;
        attribute float aKind;
        attribute float aOut;
        uniform float uTime;
        uniform float uFin;
        uniform float uSwim;
        varying float vU;
        varying float vKind;
        varying float vOut;
        // The body's sideways sway at u: a gentle standing curve plus a
        // slow, shallow wave growing toward the tail
        float sway(float u) {
          return ${(L * 0.012).toFixed(4)} * sin(u * 4.0 + uTime * 0.13)
               + ${(L * 0.008).toFixed(4)} * (0.3 + u) * (0.5 + 0.5 * uSwim) * sin(u * 11.0 - uTime * 0.9);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vU = aU;
        vKind = aKind;
        vOut = aOut;
        transformed.x += sway(aU);
        if (aKind > 0.5 && aKind < 1.5) {
          // Dorsal fin: its rays lean side to side in waves running tailward
          transformed.x += aOut * ${(L * 0.006).toFixed(4)} * sin(aU * ${(L * 7).toFixed(2)} - uFin);
        } else if (aKind > 1.5 && aKind < 2.5) {
          // Crest: the rays stream and stir
          transformed.x += aOut * aOut * ${(L * 0.01).toFixed(4)} * sin(uTime * 0.7 + position.z * 9.0);
          transformed.z += aOut * aOut * ${(L * 0.006).toFixed(4)} * (0.5 + 0.5 * sin(uTime * 0.5 + position.z * 5.0));
        } else if (aKind > 2.5 && aKind < 3.5) {
          // The oars wave slowly, out of step with each other
          float side = sign(position.x);
          transformed.x += aOut * aOut * ${(L * 0.03).toFixed(4)} * side * (0.6 + 0.4 * sin(uTime * 0.45 + side * 1.7));
          transformed.y += aOut * aOut * ${(L * 0.015).toFixed(4)} * sin(uTime * 0.38 + side);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vU;
        varying float vKind;
        varying float vOut;
        float oHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float onBody = 1.0 - step(0.5, vKind);
        float s = vU * ${L.toFixed(2)};
        // Wavy dark streaks slanting down the flank, and scattered spots
        float streak = smoothstep(0.55, 0.9, sin(s * 9.0 + vOut * 2.4 + sin(s * 2.1) * 1.6));
        vec2 cell = vec2(floor(s * 6.0), floor(vOut * 3.0 + 3.0));
        vec2 fc = vec2(fract(s * 6.0), fract(vOut * 3.0 + 3.0)) - 0.5;
        float spot = step(0.55, oHash(cell)) * smoothstep(0.32, 0.18, length(fc * vec2(1.0, 1.6)));
        float mark = max(streak * 0.7, spot) * smoothstep(0.03, 0.08, vU) * (0.35 + 0.65 * smoothstep(-0.9, 0.2, vOut));
        // Darker along the very top of the back, near the fin
        mark = max(mark, smoothstep(0.75, 1.0, vOut) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl(DARK)}, mark * onBody);
        // The fins thin and lighten toward their edges
        float fin = step(0.5, vKind) * (1.0 - step(3.5, vKind));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 0.85, 0.85), fin * vOut);
        float silverHere = onBody * (1.0 - mark);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        ${silverGlint('silverHere', 0.9)}
        // The fins are thin enough to glow a little with the light through
        // them, so the crimson still shows where the water has eaten red
        totalEmissiveRadiance += diffuseColor.rgb * fin * (0.07 + 0.06 * vOut);`,
      );
  };
  m.customProgramCacheKey = () => 'oarfish';
  return m;
}

function glsl(c: THREE.Color): string {
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}
