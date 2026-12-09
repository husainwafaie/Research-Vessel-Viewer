import * as THREE from 'three';

/**
 * Single source of truth for sun position.
 * Imported by VesselSky, Ocean, and Lighting so they all agree.
 *
 * Azimuth 45° (NE) + elevation 50° keeps the sun well overhead
 * and roughly behind the default camera, so the vessel faces the
 * camera are front-lit from the overview angle.
 */
export const SUN_ELEVATION_DEG = 50;
export const SUN_AZIMUTH_DEG   = 45; // NE — aligns with default camera direction

function calcSunPosition(elevationDeg: number, azimuthDeg: number): THREE.Vector3 {
  const phi   = THREE.MathUtils.degToRad(90 - elevationDeg);
  const theta = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
}

export const SUN_POSITION  = calcSunPosition(SUN_ELEVATION_DEG, SUN_AZIMUTH_DEG);
export const SUN_DIRECTION = SUN_POSITION.clone().normalize();

/** Refractive index of seawater (air ≈ 1). */
export const WATER_IOR = 1.333;

/**
 * Snell refraction of a unit ray `incident` at a surface with unit normal
 * `normal` (facing the incident side), η = n₁/n₂. Same contract as GLSL
 * refract(): returns the zero vector under total internal reflection.
 */
export function refractRay(
  incident: THREE.Vector3,
  normal: THREE.Vector3,
  eta: number,
): THREE.Vector3 {
  const cosI = normal.dot(incident);
  const k = 1 - eta * eta * (1 - cosI * cosI);
  if (k < 0) return new THREE.Vector3();
  return incident
    .clone()
    .multiplyScalar(eta)
    .sub(normal.clone().multiplyScalar(eta * cosI + Math.sqrt(k)));
}

/**
 * Direction sunlight travels once it has entered the water — downward and
 * bent toward vertical (sun at 50° elevation → ~29° from vertical below the
 * surface). Every underwater light ray is parallel to this.
 */
export const UNDERWATER_LIGHT_DIRECTION = refractRay(
  SUN_DIRECTION.clone().negate(),
  new THREE.Vector3(0, 1, 0),
  1 / WATER_IOR,
).normalize();
