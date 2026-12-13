/**
 * Fog cutoff — lets a fragment shader skip its lighting where the fog has
 * already swallowed the surface.
 *
 * Under FogExp2 a fragment's final colour is mix(lit, fogColor, 1 − v) with
 * visibility v = exp(−(ρd)²). Below FOG_CUTOFF visibility the lit colour
 * contributes under FOG_CUTOFF × its value: for the brightest surfaces here
 * (≈ 1.3 before tone mapping) that is less than one 8-bit step, so writing
 * fogColor outright is indistinguishable, and costs nothing. Down here, at
 * ρ ≈ 0.02, that is everything past ~125 units: much of the floor towards
 * the horizon.
 */

/** Visibility below which a fragment is drawn as plain fog. */
export const FOG_CUTOFF = 0.002;

/** Brightest lit colour channel any cut-off surface reaches, pre tone map. */
export const BRIGHTEST_LIT = 1.3;

/**
 * GLSL `bool foggedOut()`. Include after `#include <fog_pars_fragment>`;
 * always false when the scene has no exponential fog.
 */
export const FOGGED_OUT_GLSL = /* glsl */ `
  bool foggedOut() {
  #ifdef FOG_EXP2
    return exp(-fogDensity * fogDensity * vFogDepth * vFogDepth) < ${FOG_CUTOFF.toFixed(4)};
  #else
    return false;
  #endif
  }
`;
