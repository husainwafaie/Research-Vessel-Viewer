import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { operationElapsed } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { rovPoseAt } from './rovDive';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import { SEAFLOOR_LIGHT_GLSL, seafloorLightUniforms } from './seafloorLight';
import { PuffPool } from './sedimentPuffs';

/**
 * SiltClouds — sediment lifted off the bottom, and what lifts it.
 *
 * Two emitters feed one PuffPool: the ROV, whose thruster wash scours the
 * bed when it flies low (more the lower it goes), and the camera skimming
 * the dunes faster than a drift. Each puff is a soft sprite of the sand's
 * own colour, lit by the seafloor's light — so silt that drifts into the
 * ROV's lamp beams lights up as backscatter, the haze familiar from real
 * ROV footage — then fogged like any surface.
 */

const POOL_SIZE = 600;
/** ROV wash: puffs/s at full scour, and the altitudes it fades between.
 *  Its vertical thrusters drive wash straight down, reaching the bed from
 *  the 6–8 units it flies its bottom run at. */
const ROV_RATE = 18;
const ROV_SCOUR_HIGH = 10;
const ROV_SCOUR_LOW = 5;
/** Camera: below this speed (units/s) it lifts nothing. */
const CAMERA_STIR = 1.5;
const CAMERA_RATE_PER_SPEED = 10;
const CAMERA_MAX_RATE = 50;
const CAMERA_SCOUR_HIGH = 4.5;
const CAMERA_SCOUR_LOW = 2;

const bedAt = (x: number, z: number) => FLOOR_Y + terrainHeight(x, z);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const SILT_VERT = /* glsl */ `
  #include <fog_pars_vertex>
  uniform float uPixelScale;
  attribute float aRadius;
  attribute float aDensity;
  varying float vDensity;
  varying vec3 vWorldPos;
  void main() {
    vDensity = aDensity;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_PointSize = aDensity > 0.0 ? min(2.0 * aRadius * uPixelScale / -mvPosition.z, 512.0) : 0.0;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SILT_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying float vDensity;
  varying vec3 vWorldPos;
  ${SEAFLOOR_LIGHT_GLSL}
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    // Soft, uneven cloud: a falloff broken by a little positional noise
    float lumpy = 0.8 + 0.2 * sin(gl_PointCoord.x * 9.0 + vWorldPos.x) * sin(gl_PointCoord.y * 7.0 + vWorldPos.z);
    float alpha = vDensity * 0.7 * pow(1.0 - r, 1.3) * lumpy;

    // Suspended fines scatter more than the packed bed: paler than the sand
    vec3 silt = vec3(0.78, 0.72, 0.6);
    // The water's own glow, the sunlight reaching the bed — averaged, not
    // the caustic web: a cloud scatters light evenly, and veiling the
    // sand's caustics is what makes it read as a cloud — and the lamp
    // scattering straight back
    vec3 light = fogColor * 3.0
      + uFloorSun * 1.25
      + seafloorLampLight(normalize(uLampPos - vWorldPos), vWorldPos) * 1.5;
    gl_FragColor = vec4(silt * light, alpha);
    #include <fog_fragment>
  }
`;

export function SiltClouds() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const pool = useMemo(() => new PuffPool(POOL_SIZE), []);

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(pool.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    g.setAttribute(
      'aRadius',
      new THREE.BufferAttribute(pool.radius, 1).setUsage(THREE.DynamicDrawUsage),
    );
    g.setAttribute(
      'aDensity',
      new THREE.BufferAttribute(pool.density, 1).setUsage(THREE.DynamicDrawUsage),
    );
    return g;
  }, [pool]);
  const uniforms = useMemo(
    () => ({
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...seafloorLightUniforms, // shared by reference: same light as the sand
      uPixelScale: { value: 600 },
    }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  // A fresh dive starts with settled water
  useEffect(() => {
    if (!isUnderwater) pool.clear();
  }, [isUnderwater, pool]);

  const scratch = useMemo(
    () => ({ last: new THREE.Vector3(), has: false, fwd: new THREE.Vector3() }),
    [],
  );

  useFrame(({ camera, size, gl }, delta) => {
    if (!isUnderwater || delta <= 0) {
      scratch.has = false;
      return;
    }
    const dt = Math.min(delta, 0.1);
    const scale = useUIStore.getState().quality === 'low' ? 0.5 : 1;

    // ── ROV thruster wash scouring the bed
    const pose = rovPoseAt(operationElapsed('rov_deploy'));
    if (pose.phase !== 'idle') {
      const [x, y, z] = pose.position;
      const altitude = y - bedAt(x, z);
      const rate = ROV_RATE * smoothstep(ROV_SCOUR_HIGH, ROV_SCOUR_LOW, altitude) * scale;
      const n = pool.quota('rov', rate, dt);
      // Wash is thrown aft: the ROV faces (−sin h, −cos h)
      const ax = Math.sin(pose.heading);
      const az = Math.cos(pose.heading);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.sqrt(Math.random()) * 1.4;
        const px = x + Math.cos(a) * d + ax * 0.8;
        const pz = z + Math.sin(a) * d + az * 0.8;
        pool.spawn(
          px,
          bedAt(px, pz) + 0.2,
          pz,
          Math.cos(a) * 0.7 + ax * 0.6,
          0.25 + Math.random() * 0.3,
          Math.sin(a) * 0.7 + az * 0.6,
          0.8 + Math.random() * 0.6,
        );
      }
    }

    // ── The camera skimming the dunes
    const cam = camera.position;
    const speed = scratch.has ? cam.distanceTo(scratch.last) / delta : 0;
    scratch.last.copy(cam);
    scratch.has = true;
    const camAltitude = cam.y - bedAt(cam.x, cam.z);
    const camRate =
      Math.min(CAMERA_MAX_RATE, (speed - CAMERA_STIR) * CAMERA_RATE_PER_SPEED) *
      smoothstep(CAMERA_SCOUR_HIGH, CAMERA_SCOUR_LOW, camAltitude) *
      scale;
    const m = pool.quota('camera', camRate, dt);
    if (m > 0) {
      camera.getWorldDirection(scratch.fwd);
      scratch.fwd.y = 0;
      scratch.fwd.normalize();
      for (let i = 0; i < m; i++) {
        // On the bed just ahead, where it can be seen
        const ahead = 1.5 + Math.random() * 3;
        const px = cam.x + scratch.fwd.x * ahead + (Math.random() - 0.5) * 2.5;
        const pz = cam.z + scratch.fwd.z * ahead + (Math.random() - 0.5) * 2.5;
        pool.spawn(
          px,
          bedAt(px, pz) + 0.15,
          pz,
          (Math.random() - 0.5) * 0.5,
          0.15 + Math.random() * 0.2,
          (Math.random() - 0.5) * 0.5,
          0.45 + Math.random() * 0.35,
        );
      }
    }

    pool.update(dt, bedAt);
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('aRadius').needsUpdate = true;
    geometry.getAttribute('aDensity').needsUpdate = true;

    const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
    uniforms.uPixelScale.value =
      (size.height * gl.getPixelRatio()) /
      (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  });

  if (!isUnderwater) return null;

  return (
    // Puffs go wherever the emitters went — no meaningful bounds
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        vertexShader={SILT_VERT}
        fragmentShader={SILT_FRAG}
        uniforms={uniforms}
        fog
        transparent
        depthWrite={false}
      />
    </points>
  );
}
