import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROTOR_HEIGHT, ROTOR_RADIUS, TAIL_REACH } from './helicopterFlight';

/**
 * helicopterModel — a light twin-engine utility helicopter, procedural.
 *
 * Origin at the skids' contact point under the rotor mast, nose toward −Z.
 * White with a red belly band to match the ship's hull, dark glazing round
 * the cockpit and cabin, a tapering tail boom with a red fin and a small
 * stabiliser, tubular skids. The rotors are separate pieces so they can
 * spin: four main blades with a faint blur disc, a two-blade tail rotor on
 * the port side of the fin.
 */

const WHITE = new THREE.Color('#eceae5');
const RED = new THREE.Color('#b3262a');
const GLASS = new THREE.Color('#1a2630');
const DARK = new THREE.Color('#3a3d40');
const BLADE = new THREE.Color('#2d2f31');

/** Tail rotor hub, relative to the origin. */
export const TAIL_ROTOR: [number, number, number] = [-0.32, 2.45, TAIL_REACH - 0.1];
/** Main rotor hub. */
export const MAIN_ROTOR: [number, number, number] = [0, ROTOR_HEIGHT, 0];

function colour(g: THREE.BufferGeometry, pick: (p: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = pick(p);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function tidy(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) {
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
  }
  const merged = mergeGeometries(flat)!;
  parts.forEach((g) => g.dispose());
  flat.forEach((g) => g.dispose());
  return merged;
}

/** A tube between two points. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 8, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  g.applyQuaternion(q);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

export function helicopterBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Cabin: a long egg, nose rounded, belly flatter
  const cabin = new THREE.SphereGeometry(1, 28, 18).scale(1.1, 1.05, 2.9).translate(0, 1.75, -0.9);
  const pos = cabin.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 1.2) pos.setY(i, 1.2 - (1.2 - y) * 0.55); // flatten the belly
  }
  cabin.computeVertexNormals();
  parts.push(
    colour(cabin, (p) => {
      // Windscreen wrapping the nose, side windows along the cabin
      const screen = p.z < -2.35 && p.y > 1.55;
      const side = Math.abs(p.x) > 0.75 && p.y > 1.8 && p.y < 2.45 && p.z > -2.2 && p.z < 0.7;
      const doorGap = side && Math.abs(p.z + 0.75) < 0.05;
      if ((screen || side) && !doorGap) return GLASS;
      return p.y < 1.4 ? RED : WHITE;
    }),
  );

  // Engine cowling on the roof, and the rotor mast
  parts.push(
    colour(
      new THREE.CapsuleGeometry(0.55, 2.0, 4, 12).rotateX(Math.PI / 2).scale(1, 0.75, 1).translate(0, 2.72, 0.5),
      () => WHITE,
    ),
  );
  parts.push(colour(new THREE.CylinderGeometry(0.13, 0.16, 0.5, 10).translate(0, ROTOR_HEIGHT - 0.25, 0), () => DARK));

  // Tail boom, tapering, rising slightly
  const boom = tube(new THREE.Vector3(0, 1.95, 1.6), new THREE.Vector3(0, 2.35, TAIL_REACH), 1);
  const bp = boom.getAttribute('position');
  for (let i = 0; i < bp.count; i++) {
    // Taper: radius 0.45 at the root to 0.2 at the tip
    const z = bp.getZ(i);
    const u = (z - 1.6) / (TAIL_REACH - 1.6);
    const r = 0.45 + (0.2 - 0.45) * Math.min(1, Math.max(0, u));
    const cy = 1.95 + 0.4 * u;
    bp.setX(i, bp.getX(i) * r);
    bp.setY(i, cy + (bp.getY(i) - cy) * r);
  }
  boom.computeVertexNormals();
  parts.push(colour(boom, (p) => (p.z > TAIL_REACH - 0.9 ? RED : WHITE)));

  // Fin, swept back, and the horizontal stabiliser
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.lineTo(0.9, 0);
  fin.lineTo(1.25, 1.5);
  fin.lineTo(0.75, 1.55);
  fin.lineTo(0, 0);
  parts.push(
    colour(
      new THREE.ExtrudeGeometry(fin, { depth: 0.08, bevelEnabled: false })
        .rotateY(-Math.PI / 2)
        .translate(0.04, 2.25, TAIL_REACH - 0.9),
      () => RED,
    ),
  );
  parts.push(colour(new THREE.BoxGeometry(2.3, 0.06, 0.5).translate(0, 2.2, TAIL_REACH - 1.6), () => WHITE));

  // Skids and their cross tubes
  for (const sx of [-1, 1]) {
    const skid = tube(new THREE.Vector3(sx * 1.15, 0.07, -2.6), new THREE.Vector3(sx * 1.15, 0.07, 1.2), 0.065);
    parts.push(colour(skid, () => DARK));
    // Upturned toe
    parts.push(colour(tube(new THREE.Vector3(sx * 1.15, 0.07, -2.6), new THREE.Vector3(sx * 1.15, 0.32, -2.95), 0.065), () => DARK));
    for (const z of [-1.7, 0.5]) {
      parts.push(colour(tube(new THREE.Vector3(sx * 1.15, 0.07, z), new THREE.Vector3(sx * 0.55, 0.95, z), 0.055), () => DARK));
    }
  }
  return tidy(parts);
}

/** Four main blades around the hub (at the origin of this geometry). */
export function mainRotor(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(colour(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 12), () => DARK));
  for (let k = 0; k < 4; k++) {
    const blade = new THREE.BoxGeometry(ROTOR_RADIUS - 0.3, 0.05, 0.3)
      .translate((ROTOR_RADIUS - 0.3) / 2 + 0.3, 0.02, 0)
      .rotateY((k * Math.PI) / 2);
    parts.push(colour(blade, () => BLADE));
  }
  return tidy(parts);
}

/** The blur of the turning blades: a faint disc. */
export function rotorDisc(): THREE.BufferGeometry {
  return new THREE.RingGeometry(0.4, ROTOR_RADIUS, 48, 1).rotateX(-Math.PI / 2);
}

/** Two tail-rotor blades, turning about X. */
export function tailRotor(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(colour(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 8).rotateZ(Math.PI / 2), () => DARK));
  for (const s of [-1, 1]) {
    parts.push(colour(new THREE.BoxGeometry(0.03, 0.75, 0.14).translate(0, s * 0.4, 0), () => BLADE));
  }
  return tidy(parts);
}

export function helicopterMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
}

export function discMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: '#4a4d50',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
