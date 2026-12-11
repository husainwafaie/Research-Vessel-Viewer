import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { operationElapsed, useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import type { CameraTarget } from '@domain/types';
import { DIVE_DURATION, LARS_TIP, rovPoseAt, tetherPoints, type Vec3 } from './rovDive';
import { buildRov } from './rovModel';
import { setSeafloorLamp } from './seafloorLight';

/**
 * RovOperation — flies the ROV through its dive while the 'rov_deploy'
 * operation runs: the vehicle, its umbilical back to the LARS sheave, the
 * beams of its lamps in the water, and the pool of light they throw on the
 * seafloor (via the shared seafloor light uniforms).
 *
 * The camera opens on the launch from the port side, then follows the
 * vehicle down: each frame the orbit target eases onto the ROV and the
 * camera moves by the same amount, so the user can still orbit and zoom
 * around it while it travels. Runs before OrbitControls' own update (−1).
 */

const LAUNCH_CAMERA: CameraTarget = { position: [-24, 8, 27], target: [LARS_TIP[0], 3, LARS_TIP[2]] };
const TETHER_SEGMENTS = 40;
// Lamp beams tilt down from the vehicle's heading
const LAMP_PITCH = 0.45;
const BEAM_LENGTH = 16;
const BEAM_RADIUS = 4.2;
// How quickly the orbit target settles onto the vehicle (1/s)
const FOLLOW_RATE = 2;

const BEAM_VERT = /* glsl */ `
  attribute float aAlong; // 0 at the lamp → 1 at the beam's far end
  varying float vAlong;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  #include <fog_pars_vertex>
  void main() {
    vAlong = aAlong;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDirW = normalize(cameraPosition - world.xyz);
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform float uStrength;
  varying float vAlong;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  #include <fog_pars_fragment>
  void main() {
    // Bright at the lamp, scattering away down the beam; soft at the rim
    float thickness = abs(dot(normalize(vNormalW), normalize(vViewDirW)));
    // Clamped: interpolation can overshoot 1, and pow() of a negative base
    // is NaN — which bloom's blur chain would spread over the whole frame
    float along = pow(clamp(1.0 - vAlong, 0.0, 1.0), 2.2);
    #if defined( USE_FOG ) && defined( FOG_EXP2 )
      float fogVisibility = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogVisibility = 1.0;
    #endif
    gl_FragColor = vec4(vec3(1.0, 0.95, 0.85), 0.16 * along * thickness * fogVisibility * uStrength);
  }
`;

const toVec = (v: Vec3, out: THREE.Vector3) => out.set(v[0], v[1], v[2]);

export function RovOperation() {
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const groupRef = useRef<THREE.Group>(null);
  const following = useRef(false);

  const rov = useMemo(() => buildRov(), []);

  const beam = useMemo(() => {
    const geometry = new THREE.ConeGeometry(BEAM_RADIUS, BEAM_LENGTH, 24, 1, true);
    // Apex to the origin, opening along −Z (the vehicle's forward)
    geometry.translate(0, -BEAM_LENGTH / 2, 0);
    const y = geometry.getAttribute('position');
    const along = new Float32Array(y.count);
    for (let i = 0; i < y.count; i++) along[i] = -y.getY(i) / BEAM_LENGTH;
    geometry.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    geometry.rotateX(Math.PI / 2);
    geometry.rotateX(-LAMP_PITCH);
    const material = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uStrength: { value: 0 } }]),
    });
    return { geometry, material };
  }, []);

  const tether = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TETHER_SEGMENTS * 3), 3));
    const material = new THREE.LineBasicMaterial({ color: '#d98b1f' });
    return { geometry, material, line: new THREE.Line(geometry, material) };
  }, []);

  useEffect(
    () => () => {
      rov.dispose();
      beam.geometry.dispose();
      beam.material.dispose();
      tether.geometry.dispose();
      tether.material.dispose();
    },
    [rov, beam, tether],
  );

  // Open on the launch whenever a dive starts
  useEffect(
    () =>
      useOperationStore.subscribe(
        (s) => s.operation,
        (op) => {
          following.current = false;
          if (op === 'rov_deploy') useSceneStore.getState().flyCamera(LAUNCH_CAMERA);
        },
      ),
    [],
  );

  const scratch = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      top: new THREE.Vector3(),
      lamp: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      step: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
      lampStrength: 0,
    }),
    [],
  );

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const elapsed = operationElapsed('rov_deploy');
    if (elapsed >= DIVE_DURATION) useOperationStore.getState().stopOperation();

    const pose = rovPoseAt(elapsed);
    const active = pose.phase !== 'idle';
    group.visible = active;
    tether.line.visible = active;

    // Lamps ease on and off rather than snapping
    const lampTarget = pose.lampsOn ? 1 : 0;
    scratch.lampStrength += (lampTarget - scratch.lampStrength) * Math.min(1, delta * 3);
    if (!active) scratch.lampStrength = 0;
    beam.material.uniforms.uStrength.value = scratch.lampStrength;

    if (!active) {
      setSeafloorLamp(scratch.pos, scratch.dir.set(0, -1, 0), 0);
      return;
    }

    toVec(pose.position, scratch.pos);
    group.position.copy(scratch.pos);
    group.rotation.set(0, pose.heading, 0);
    group.updateMatrixWorld();

    // Umbilical from the sheave to the top of the frame
    scratch.top.copy(rov.tetherPoint).applyMatrix4(group.matrixWorld);
    const pts = tetherPoints([scratch.top.x, scratch.top.y, scratch.top.z], TETHER_SEGMENTS);
    const attr = tether.geometry.getAttribute('position') as THREE.BufferAttribute;
    pts.forEach((p, i) => attr.setXYZ(i, p[0], p[1], p[2]));
    attr.needsUpdate = true;
    tether.geometry.computeBoundingSphere();

    // One floor light from between the two lamps, along the beams' axis
    scratch.lamp.set(0, rov.lamps[0].y, rov.lamps[0].z).applyMatrix4(group.matrixWorld);
    scratch.quat.setFromEuler(scratch.euler.set(-LAMP_PITCH, pose.heading, 0));
    scratch.dir.set(0, 0, -1).applyQuaternion(scratch.quat);
    setSeafloorLamp(scratch.lamp, scratch.dir, scratch.lampStrength);

    // Follow: ease the orbit target onto the vehicle, carrying the camera
    const { isTransitioning } = useSceneStore.getState();
    if (!controls || isTransitioning) return;
    following.current = true;
    scratch.step.copy(scratch.pos).sub(controls.target).multiplyScalar(1 - Math.exp(-FOLLOW_RATE * delta));
    controls.target.add(scratch.step);
    controls.object.position.add(scratch.step);
  }, -1.5);

  return (
    <>
      <group ref={groupRef} visible={false}>
        <primitive object={rov.group} />
        {rov.lamps.map((p, i) => (
          <mesh
            key={i}
            geometry={beam.geometry}
            material={beam.material}
            position={p}
            renderOrder={2}
            frustumCulled={false}
          />
        ))}
      </group>
      <primitive object={tether.line} visible={false} frustumCulled={false} />
    </>
  );
}
