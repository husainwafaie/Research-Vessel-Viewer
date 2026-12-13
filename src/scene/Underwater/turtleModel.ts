import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TURTLE_LENGTH } from './turtleSwim';

/**
 * turtleModel — a procedural green sea turtle, TURTLE_LENGTH long, head
 * toward −Z, for one InstancedMesh holding all of them.
 *
 * A domed, teardrop carapace patterned with scutes (olive-brown plates
 * with paler radiating streaks and dark seams), a flat cream plastron,
 * a blunt head on a short neck, long wing-like front flippers and small
 * rear paddles.
 *
 * Turtles "fly" with the front flippers — a slow downstroke, sweeping
 * back — and steer with the rear. `aLimb` tags the front (1) and rear (2)
 * flipper vertices; the vertex shader swings each about its root, and
 * each instance carries `aStroke` = (phase, strength).
 */

const L = TURTLE_LENGTH;

const PLATE = new THREE.Color('#5a4a2c');
const STREAK = new THREE.Color('#8f7a46');
const SEAM = new THREE.Color('#2c2416');
const PLASTRON = new THREE.Color('#d8cfa6');
const SKIN = new THREE.Color('#6a6346');
const SCALE_EDGE = new THREE.Color('#c9c3a1');

/** Where the flippers hinge, out from the midline (shader and geometry). */
export const FRONT_ROOT = L * 0.15;
export const REAR_ROOT = L * 0.1;

function finish(
  g: THREE.BufferGeometry,
  limb: number,
  colorAt: (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color,
) {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const c = colorAt(p, n);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute(
    'aLimb',
    new THREE.BufferAttribute(new Float32Array(pos.count).fill(limb), 1),
  );
  return g;
}

const c = new THREE.Color();

/** Scute pattern on the carapace: a central row of plates flanked by two
 *  side rows, seams dark, each plate streaked paler from its centre. */
function carapace(p: THREE.Vector3, n: THREE.Vector3): THREE.Color {
  if (n.y < -0.2) return c.copy(PLASTRON);
  const u = p.x / (L * 0.3); // −1 … 1 across
  const v = (p.z + L * 0.35) / (L * 0.7); // 0 (front) … 1 (rear)
  const col = Math.abs(u) < 0.3 ? 0 : 1; // central vs side rows
  const rows = col === 0 ? 5 : 4;
  const fv = v * rows - Math.floor(v * rows);
  const fu = col === 0 ? Math.abs(u) / 0.3 : (Math.abs(u) - 0.3) / 0.7;
  const seam = Math.min(fv, 1 - fv, col === 0 ? 1 - fu : Math.min(fu, 1 - fu));
  const streak = 0.5 + 0.5 * Math.sin(Math.atan2(fv - 0.5, fu - 0.5) * 7);
  c.copy(PLATE).lerp(STREAK, streak * 0.22 * fv);
  return c.lerp(SEAM, (1 - THREE.MathUtils.smoothstep(seam, 0.03, 0.12)) * 0.85);
}

/** Skin with paler scale edges, in a coarse grid. */
function skin(p: THREE.Vector3): THREE.Color {
  const g = Math.sin(p.x * 70) * Math.sin(p.z * 70);
  return c
    .copy(SKIN)
    .lerp(SCALE_EDGE, THREE.MathUtils.smoothstep(Math.abs(g), 0.85, 1) * 0.6);
}

/** A mirrored mesh is wound inside out: flip it back and relight it. */
function unmirror(g: THREE.BufferGeometry): void {
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  g.computeVertexNormals();
}

export function turtleGeometry(): THREE.BufferGeometry {
  // Shell: a squashed sphere, domed on top, flat underneath, tapering aft
  // Poles fore and aft, not on top, so the scute colours have an even
  // spread of vertices over the dome instead of converging on a point
  const shell = new THREE.SphereGeometry(1, 36, 24).rotateX(Math.PI / 2);
  const pos = shell.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const taper = 1 - 0.3 * Math.max(z, 0); // narrower toward the tail
    x *= L * 0.3 * taper;
    y = y > 0 ? y * L * 0.16 : y * L * 0.06;
    z *= L * 0.36;
    pos.setXYZ(i, x, y, z);
  }
  shell.computeVertexNormals();
  finish(shell, 0, carapace);

  const head = new THREE.SphereGeometry(1, 12, 8)
    .scale(L * 0.075, L * 0.06, L * 0.1)
    .translate(0, L * 0.02, -L * 0.45);
  finish(head, 0, (p) => skin(p));
  const neck = new THREE.CylinderGeometry(L * 0.06, L * 0.07, L * 0.12, 10)
    .rotateX(Math.PI / 2)
    .translate(0, 0, -L * 0.36);
  finish(neck, 0, (p) => skin(p));

  const flippers: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Front: a long blade, swept back, root at FRONT_ROOT
    const front = new THREE.SphereGeometry(1, 14, 6)
      .scale(L * 0.24, L * 0.018, L * 0.07)
      .translate(L * 0.24, 0, 0) // root at the origin
      .rotateY(-0.55) // swept back (for +X; mirrored below)
      .scale(side, 1, 1)
      .translate(side * FRONT_ROOT, -L * 0.01, -L * 0.18);
    if (side < 0) unmirror(front);
    flippers.push(finish(front, 1, (p) => skin(p)));
    // Rear: a short rounded paddle, root at REAR_ROOT
    const rear = new THREE.SphereGeometry(1, 10, 5)
      .scale(L * 0.09, L * 0.015, L * 0.06)
      .translate(L * 0.08, 0, 0)
      .rotateY(-1.0)
      .scale(side, 1, 1)
      .translate(side * REAR_ROOT, -L * 0.02, L * 0.28);
    if (side < 0) unmirror(rear);
    flippers.push(finish(rear, 2, (p) => skin(p)));
  }

  const parts = [shell, head, neck, ...flippers];
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function turtleMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aLimb;
        attribute vec2 aStroke; // phase, strength
        // Swing a point about a hinge running fore and aft at |x| = root,
        // by angle a (positive = tip down); inboard of the hinge, nothing
        vec3 swing(vec3 p, float root, float a) {
          vec2 r = vec2(abs(p.x) - root, p.y);
          if (r.x <= 0.0) return p;
          vec2 q = vec2(r.x * cos(a) + r.y * sin(a), -r.x * sin(a) + r.y * cos(a));
          return vec3(sign(p.x) * (root + q.x), q.y, p.z);
        }
        float limbAngle() {
          if (aLimb < 0.5) return 0.0;
          // Front: the power stroke is the downstroke; rear: a gentle trim
          return aLimb < 1.5
            ? (0.15 + 0.75 * sin(aStroke.x)) * aStroke.y
            : 0.25 * sin(aStroke.x * 0.5 + 1.0) * aStroke.y;
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aLimb > 0.5) {
          float root = aLimb < 1.5 ? ${FRONT_ROOT.toFixed(4)} : ${REAR_ROOT.toFixed(4)};
          transformed = swing(transformed, root, limbAngle());
          // The front flipper's tip also sweeps back on the downstroke
          if (aLimb < 1.5) transformed.z += (abs(position.x) - root) * 0.35 * max(sin(aStroke.x), 0.0) * aStroke.y;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'turtle';
  return m;
}
