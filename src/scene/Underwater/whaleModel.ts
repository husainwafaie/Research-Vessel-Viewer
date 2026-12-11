import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * whaleModel — a procedural humpback, ~12 m (the scene is about a metre
 * a unit horizontally; the hull is 62), head toward −Z.
 *
 * A lathed body (blunt head, deep belly, long tapering tail stock), wide
 * flat flukes, and the species' giveaway: pectoral fins a third of the
 * body long, swept back and pale. Vertex colours carry the countershading
 * (dark back, white belly and fins), so a single material serves it all.
 *
 * The material fluke-strokes the body in the vertex shader: a vertical
 * travelling wave whose amplitude grows toward the tail, the motion that
 * drives a whale (up and down, unlike a fish's side to side).
 */

export const WHALE_LENGTH = 12;

const BACK = new THREE.Color('#2a3036');
const BELLY = new THREE.Color('#c9cdd0');
const FIN = new THREE.Color('#d8dcde');

function paint(
  geometry: THREE.BufferGeometry,
  colorAt: (ny: number) => THREE.Color,
): void {
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(normals.count * 3);
  for (let i = 0; i < normals.count; i++) {
    const c = colorAt(normals.getY(i));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export function whaleGeometry(): THREE.BufferGeometry {
  const L = WHALE_LENGTH;

  // Body profile, tail (0) to head (L): radius at each station
  const stations: [number, number][] = [
    [0.0, 0.04],
    [0.06, 0.09],
    [0.2, 0.16],
    [0.38, 0.34],
    [0.55, 0.5],
    [0.7, 0.56],
    [0.82, 0.52],
    [0.92, 0.4],
    [0.98, 0.22],
    [1.0, 0.0],
  ];
  const profile = stations.map(([s, r]) => new THREE.Vector2(r * (L / 7), s * L));
  const body = new THREE.LatheGeometry(profile, 18)
    .rotateX(-Math.PI / 2) // axis along −Z, head forward
    .translate(0, 0, L / 2)
    .scale(1, 0.82, 1); // a little deeper than wide reads less tube-like
  const mix = new THREE.Color();
  paint(body, (ny) =>
    mix.copy(BELLY).lerp(BACK, THREE.MathUtils.smoothstep(ny, -0.35, 0.25)),
  );

  // Flukes: a swept, notched wing in the horizontal plane at the tail
  const span = L * 0.42;
  const fluke = new THREE.Shape();
  fluke.moveTo(0, 0.05);
  fluke.bezierCurveTo(span * 0.25, 0.1, span * 0.45, -0.05, span * 0.5, -0.42);
  fluke.bezierCurveTo(span * 0.3, -0.3, span * 0.12, -0.32, 0, -0.18);
  fluke.bezierCurveTo(-span * 0.12, -0.32, -span * 0.3, -0.3, -span * 0.5, -0.42);
  fluke.bezierCurveTo(-span * 0.45, -0.05, -span * 0.25, 0.1, 0, 0.05);
  const flukes = new THREE.ShapeGeometry(fluke, 6)
    .rotateX(Math.PI / 2) // into the XZ plane, trailing edge toward +Z
    .translate(0, 0, L / 2 + 0.02);
  paint(flukes, () => BACK);

  // Pectoral fins: long, narrow, swept back and down, pale
  const fins: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const fin = new THREE.SphereGeometry(1, 12, 6)
      .scale(L * 0.17, 0.035, L * 0.035)
      .translate(side * L * 0.17, 0, 0) // root at the origin
      .rotateY(side * -0.55) // swept back
      .rotateZ(side * -0.45) // drooping
      .translate(side * L * 0.06, -L * 0.03, -L * 0.18);
    paint(fin, () => FIN);
    fins.push(fin);
  }

  const parts = [body, flukes, ...fins];
  parts.forEach((g) => g.deleteAttribute('uv'));
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export const whaleUniforms = { uSwimTime: { value: 0 } };

export function whaleMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, whaleUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwimTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Fluke stroke: a vertical wave travelling tailward, growing from
        // nothing ahead of the fins to full at the flukes (~4 s a beat)
        float along = clamp((position.z + ${(WHALE_LENGTH * 0.15).toFixed(3)}) / ${(WHALE_LENGTH * 0.65).toFixed(3)}, 0.0, 1.0);
        transformed.y += sin(uSwimTime * 1.55 - position.z * 0.9) * along * along * ${(WHALE_LENGTH * 0.07).toFixed(3)};`,
      );
  };
  return m;
}
