import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { operationElapsed, useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import type { CameraTarget } from '@domain/types';
import { TERRAIN_GLSL, FLOOR_Y } from './seafloorHeight';
import {
  FAN_RANGE,
  SONAR_ORIGIN,
  SURVEY_DURATION,
  SWATH_HALF_ANGLE,
  sonarFrameAt,
  writeSonarUniforms,
} from './sonarSurvey';

/**
 * MultibeamSurvey — runs a multibeam survey line while the 'sonar_sweep'
 * operation is active: writes the shared swath uniforms the seafloor and
 * rocks paint from, and draws the acoustic fan in the water.
 *
 * The fan is a vertical sector across the track, from the keel transducer
 * to the floor (clipped against the terrain height field): faint beam
 * striations, a spherical wavefront running out on each ping, all faded
 * by fog visibility and added — sound made visible, not a solid.
 *
 * The camera flies to a vantage beside the hull as the survey starts; the
 * operation ends itself when the timeline runs out.
 */

// Level with mid-water beside the hull: keel above, swath below, the line
// running toward the bow
const SURVEY_CAMERA: CameraTarget = { position: [36, -22, 30], target: [0, -28, -14] };

const FAN_VERT = /* glsl */ `
  varying vec2 vLocal;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vLocal = position.xy;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FAN_FRAG = /* glsl */ `
  uniform float uPulse;   // wavefront radius / FAN_RANGE, < 0 between pings
  uniform float uOpacity;
  varying vec2 vLocal;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${TERRAIN_GLSL}

  void main() {
    // Below the seafloor surface: the beam has already returned
    if (vWorld.y < ${FLOOR_Y.toFixed(1)} + terrainHeight(vWorld.xz)) discard;

    float r = length(vLocal) / ${FAN_RANGE.toFixed(3)};
    float across = atan(vLocal.x, -vLocal.y) / ${SWATH_HALF_ANGLE.toFixed(5)}; // −1…1

    // Individual beams — a multibeam forms hundreds; suggest a few dozen
    float beams = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(across * 3.14159 * 24.0), 6.0);
    float edge = 1.0 - smoothstep(0.82, 1.0, abs(across));
    float nearFade = smoothstep(0.0, 0.06, r);

    float front = uPulse >= 0.0 ? exp(-abs(r - uPulse) * 60.0) : 0.0;
    float wake = uPulse >= 0.0 ? step(r, uPulse) * 0.25 : 0.0;

    #if defined( USE_FOG ) && defined( FOG_EXP2 )
      float fogVisibility = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogVisibility = 1.0;
    #endif

    float a = (0.05 * beams + 0.05 * wake + 0.55 * front) * edge * nearFade * fogVisibility * uOpacity;
    gl_FragColor = vec4(vec3(0.35, 0.95, 1.0), a);
  }
`;

export function MultibeamSurvey() {
  const meshRef = useRef<THREE.Mesh>(null);

  // Fly down to watch whenever a survey starts
  useEffect(
    () =>
      useOperationStore.subscribe(
        (s) => s.operation,
        (op) => {
          if (op === 'sonar_sweep') useSceneStore.getState().flyCamera(SURVEY_CAMERA);
        },
      ),
    [],
  );

  const geometry = useMemo(
    // Sector in the local XY plane centred on straight down (−Y)
    () => new THREE.CircleGeometry(FAN_RANGE, 96, -Math.PI / 2 - SWATH_HALF_ANGLE, 2 * SWATH_HALF_ANGLE),
    [],
  );
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FAN_VERT,
        fragmentShader: FAN_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          { uPulse: { value: -1 }, uOpacity: { value: 0 } },
        ]),
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame(() => {
    const elapsed = operationElapsed('sonar_sweep');
    if (elapsed >= SURVEY_DURATION) useOperationStore.getState().stopOperation();
    const frame = sonarFrameAt(elapsed);
    writeSonarUniforms(frame);

    const mesh = meshRef.current;
    if (!mesh) return;
    // Only in the water: from above, the fan would cut through the ocean
    mesh.visible = frame.pinging && useSceneStore.getState().isSubmerged;
    mesh.position.z = frame.front;
    material.uniforms.uPulse.value = frame.pulse;
    material.uniforms.uOpacity.value = frame.pinging ? 1 : 0;
  });

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      position={[SONAR_ORIGIN.x, SONAR_ORIGIN.y, SONAR_ORIGIN.z]}
      visible={false}
      renderOrder={2}
      frustumCulled={false}
    />
  );
}
