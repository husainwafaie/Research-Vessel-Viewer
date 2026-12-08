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
const WATER_SHADER_PATCHES: [string, string][] = [
  ['float rf0 = 0.3;', 'float rf0 = 0.02;'],
  ['sunColor * diffuseLight * 0.3', 'sunColor * diffuseLight * 0.03'],
];

function patchWaterShader(material: THREE.ShaderMaterial): void {
  for (const [from, to] of WATER_SHADER_PATCHES) {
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
