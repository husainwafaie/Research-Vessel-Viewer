import * as THREE from 'three';
import { waveHeight } from './oceanWaves';

/**
 * waterlineLens — the split "half above, half below" view when the camera
 * sits at the sea surface, like a camera in a dome port.
 *
 * Model: the lens is a dome of radius LENS_RADIUS around the camera. The
 * point where a view ray leaves the dome is camera + dir·R; it is under
 * water when it lies below the local sea surface, approximated as the plane
 * through the wave height at the camera, tilted to the wave normal there:
 *
 *     dot(dir, n)·R + (cameraY − waterY)·n.y < 0
 *  ⇔ dot(dir, n) < (waterY − cameraY)·n.y / R  =: offset
 *
 * So the meniscus is the line dot(dir, n) = offset on screen: it rises and
 * falls as waves wash over the dome and tilts with the wave slope. Two
 * consumers share this definition, which must agree pixel-for-pixel:
 *   - the ocean shader cuts its surface away below the meniscus (so the
 *     submerged hull is visible through it)
 *   - the WaterlineLens post effect tints, blurs, and fogs that region
 */

/** Dome radius: larger = the meniscus swings less as waves pass. The
 *  camera rides most of each wave (WaterlineBob), so only the rest washes
 *  over the dome; at 4 a crest moves the line about an eighth of the
 *  frame — visibly lapping without hiding the hull for seconds at a time. */
export const LENS_RADIUS = 4;

export interface LensState {
  /** False when no part of the dome can be under water (or the scene is in
   *  full underwater mode, which already renders everything below). */
  active: boolean;
  /** Meniscus threshold on dot(dir, normal). */
  offset: number;
  /** Sea-surface normal at the camera. */
  normal: THREE.Vector3;
}

const SLOPE_STEP = 0.5;

/** Fills `out` with the lens state for a camera at `cam`, time `t`. */
export function computeLens(
  cam: THREE.Vector3,
  t: number,
  submerged: boolean,
  out: LensState,
): LensState {
  const h = waveHeight(cam.x, cam.z, t);
  const dhdx = (waveHeight(cam.x + SLOPE_STEP, cam.z, t) - h) / SLOPE_STEP;
  const dhdz = (waveHeight(cam.x, cam.z + SLOPE_STEP, t) - h) / SLOPE_STEP;
  out.normal.set(-dhdx, 1, -dhdz).normalize();
  out.offset = ((h - cam.y) * out.normal.y) / LENS_RADIUS;
  // dot(dir, n) ≥ −1, so below −1 no ray can reach the water
  out.active = !submerged && out.offset > -1;
  return out;
}

export function createLensState(): LensState {
  return { active: false, offset: -2, normal: new THREE.Vector3(0, 1, 0) };
}

/**
 * GLSL: the shared meniscus test. `lensWaterSide(dir)` is positive where the
 * dome is in air along world-space view direction `dir`, negative under
 * water. Small travelling ripples keep the line from looking ruled — they
 * depend only on the ray's azimuth and the shared clock, so both shaders
 * draw the same wobble.
 */
export const LENS_GLSL = /* glsl */ `
  uniform float uLensActive;
  uniform float uLensOffset;
  uniform vec3 uLensNormal;
  uniform float uLensTime;

  float lensWaterSide(vec3 dir) {
    float azimuth = atan(dir.x, dir.z);
    float ripple = 0.010 * sin(azimuth * 23.0 + uLensTime * 1.7)
                 + 0.005 * sin(azimuth * 61.0 - uLensTime * 2.9);
    return dot(dir, uLensNormal) - uLensOffset - ripple;
  }
`;

/** Uniforms matching LENS_GLSL, for a material or effect to own. */
export function createLensUniforms() {
  return {
    uLensActive: new THREE.Uniform(0),
    uLensOffset: new THREE.Uniform(-2),
    uLensNormal: new THREE.Uniform(new THREE.Vector3(0, 1, 0)),
    uLensTime: new THREE.Uniform(0),
  };
}

export type LensUniforms = ReturnType<typeof createLensUniforms>;

export function writeLensUniforms(u: LensUniforms, lens: LensState, t: number): void {
  u.uLensActive.value = lens.active ? 1 : 0;
  u.uLensOffset.value = lens.offset;
  u.uLensNormal.value.copy(lens.normal);
  u.uLensTime.value = t;
}
