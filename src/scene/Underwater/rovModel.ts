import * as THREE from 'three';

/**
 * rovModel — a low-poly work-class ROV built from primitives: the yellow
 * syntactic-foam buoyancy block on top, an open frame and skids below,
 * four horizontal thrusters at the corners, a camera dome and two lamps
 * at the front. About 2.2 × 1.4 × 1.5 units (≈ 3 m long at the vessel's
 * scale). Faces −Z.
 *
 * Lamp heads are emissive so bloom gives them a glow; their beams and the
 * light they throw are the dive component's business. Returns the group
 * plus the lamp positions (local) and a dispose for everything it made.
 */

export interface RovModel {
  group: THREE.Group;
  /** Lamp head positions in the model's local space. */
  lamps: THREE.Vector3[];
  /** Local top of the frame, where the umbilical attaches. */
  tetherPoint: THREE.Vector3;
  dispose: () => void;
}

export function buildRov(): RovModel {
  const group = new THREE.Group();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => (geometries.add(g), g);

  const foam = new THREE.MeshStandardMaterial({
    color: '#f0b400',
    emissive: '#7a5400', // reads yellow even where little light reaches
    roughness: 0.55,
  });
  const frame = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.7, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: '#0a1218', roughness: 0.1, metalness: 0.6 });
  const lampFace = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff1d6',
    emissiveIntensity: 6,
  });
  materials.push(foam, frame, glass, lampFace);

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(track(geometry), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  // Buoyancy block
  add(new THREE.BoxGeometry(1.4, 0.55, 2.2), foam, 0, 0.45, 0);

  // Frame: four posts and two skids
  const post = track(new THREE.BoxGeometry(0.09, 0.8, 0.09));
  for (const x of [-0.62, 0.62]) {
    for (const z of [-0.95, 0.95]) add(post, frame, x, -0.2, z);
    add(new THREE.BoxGeometry(0.12, 0.1, 2.3), frame, x, -0.62, 0);
  }
  // Cross members under the foam
  add(new THREE.BoxGeometry(1.34, 0.08, 0.08), frame, 0, 0.12, -0.95);
  add(new THREE.BoxGeometry(1.34, 0.08, 0.08), frame, 0, 0.12, 0.95);

  // Horizontal thrusters, angled at the corners as vectored rigs are
  const thruster = track(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 12, 1, true));
  for (const x of [-0.72, 0.72]) {
    for (const z of [-0.75, 0.75]) {
      const t = add(thruster, frame, x, -0.15, z);
      t.rotation.set(Math.PI / 2, 0, Math.sign(x) * Math.sign(z) * 0.6);
    }
  }

  // Camera dome front and centre
  add(new THREE.SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, -0.15, -1.08).rotation.x =
    -Math.PI / 2;

  // Lamp heads high on the front corners, faces forward
  const lamps = [new THREE.Vector3(-0.5, 0.1, -1.12), new THREE.Vector3(0.5, 0.1, -1.12)];
  const housing = track(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12));
  const face = track(new THREE.CircleGeometry(0.095, 12));
  for (const p of lamps) {
    add(housing, frame, p.x, p.y, p.z + 0.08).rotation.x = Math.PI / 2;
    add(face, lampFace, p.x, p.y, p.z - 0.005).rotation.y = Math.PI;
  }

  return {
    group,
    lamps,
    tetherPoint: new THREE.Vector3(0, 0.75, 0.3),
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
