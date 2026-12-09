import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import { Water } from 'three/examples/jsm/objects/Water.js';
import * as THREE from 'three';
import { SUN_DIRECTION } from './sunConfig';

/**
 * Physical retune of three's example Water shader.
 *
 * Its constants are tuned for a sunset demo, and under our high sun they
 * turn the ocean into a milky grey mirror:
 *   - rf0 0.3 → 0.02: water's real normal-incidence Fresnel reflectance
 *     ((1.33−1)/(1.33+1))² ≈ 0.02. Looking down you now see into the water
 *     (dark blue); reflections still dominate toward grazing angles.
 *   - Lambertian sun term 0.3 → 0.03: water isn't a diffuse surface; the
 *     full term adds a whitish wash whenever the sun is high.
 */
const PHYSICAL_PATCHES: [string, string][] = [
  ['float rf0 = 0.3;', 'float rf0 = 0.02;'],
  ['sunColor * diffuseLight * 0.3', 'sunColor * diffuseLight * 0.03'],
];

/**
 * Waterline foam: a broken band of churned water where the hull meets the
 * sea, so the ship sits IN the ocean rather than on a sharp-edged mirror.
 *
 * The hull's waterplane is approximated by a superellipse
 * (|x|/a)^p + (|z|/b)^p = 1 — boxy amidships, tapering toward bow and stern,
 * a closer fit to a ship than an ellipse. Distance outside it is estimated
 * by scaling the normalised radius by whichever axis dominates at that
 * point, so the band keeps an even width all the way round. Two drifting
 * octaves of value noise break the band into patches.
 */
const FOAM_FUNCTIONS = /* glsl */ `
  float foamHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }
  float foamNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(foamHash(i), foamHash(i + vec2(1.0, 0.0)), f.x),
      mix(foamHash(i + vec2(0.0, 1.0)), foamHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  // Approximate distance (world units) outside the hull waterplane
  float hullWaterlineDistance(vec2 p) {
    const float A = 7.8;   // half-beam at the waterline
    const float B = 31.0;  // half-length at the waterline
    const float P = 2.6;   // superellipse exponent
    float ux = pow(abs(p.x) / A, P);
    float uz = pow(abs(p.y) / B, P);
    float radius = pow(ux + uz, 1.0 / P);
    float zWeight = uz / max(ux + uz, 1e-5);
    return (radius - 1.0) * mix(A, B, zWeight);
  }
`;

const FOAM_PATCHES: [string, string][] = [
  [
    '#include <shadowmask_pars_fragment>',
    `#include <shadowmask_pars_fragment>\n${FOAM_FUNCTIONS}`,
  ],
  [
    'vec3 outgoingLight = albedo;',
    /* glsl */ `
    float hullDist = hullWaterlineDistance(worldPosition.xz);
    // Densest right at the hull, gone ~3.5 units out
    float foamBand = 1.0 - smoothstep(0.0, 3.5, hullDist);
    vec2 fp = worldPosition.xz;
    float foamTex = foamNoise(fp * 0.9 + vec2(time * 0.6, time * 0.4)) * 0.6
                  + foamNoise(fp * 2.4 - vec2(time * 0.5, -time * 0.8)) * 0.4;
    float foam = foamBand * smoothstep(0.45, 0.75, foamTex + foamBand * 0.3);
    vec3 outgoingLight = mix(albedo, vec3(0.82, 0.88, 0.9), foam * 0.85);`,
  ],
];

function patchWaterShader(material: THREE.ShaderMaterial): void {
  for (const [from, to] of [...PHYSICAL_PATCHES, ...FOAM_PATCHES]) {
    if (!material.fragmentShader.includes(from)) {
      // three changed its Water shader — the ocean still renders, just
      // with the stock (milky) look, so warn rather than throw
      console.warn(`Ocean: Water shader patch target not found: "${from}"`);
      continue;
    }
    material.fragmentShader = material.fragmentShader.replace(from, to);
  }
}

export function Ocean() {
  const waterNormals = useTexture('/textures/waternormals.jpg');
  const waterRef = useRef<Water | null>(null);
  const { scene } = useThree();

  useEffect(() => {
    waterNormals.wrapS = THREE.RepeatWrapping;
    waterNormals.wrapT = THREE.RepeatWrapping;

    const waterGeometry = new THREE.PlaneGeometry(20000, 20000);

    const water = new Water(waterGeometry, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals,
      sunDirection: SUN_DIRECTION, // now matches VesselSky and Lighting
      sunColor: 0xfff0d0,
      // Deep open-ocean blue. The shader scales this by cos(view angle), so
      // at typical grazing angles it renders far darker than the hex reads
      waterColor: 0x0f4c75,
      distortionScale: 3.0,
      fog: true,
    });
    // Before first render, so the patched source is what compiles
    patchWaterShader(water.material as THREE.ShaderMaterial);

    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    water.renderOrder = 0;

    scene.add(water);
    waterRef.current = water;

    return () => {
      scene.remove(water);
      waterGeometry.dispose();
    };
  }, [scene, waterNormals]);

  useFrame((_, delta) => {
    if (!waterRef.current) return;
    const mat = waterRef.current.material as THREE.ShaderMaterial;
    mat.uniforms['time'].value += delta * 0.35;
  });

  return null;
}
