import { DERIVED_WAVES } from '@scene/Environment/oceanWaves';

/**
 * fishSeaResponse — how schools answer the weather overhead.
 *
 * Surface waves stir the water in orbits whose speed falls off as
 * e^(−k·depth): long swell reaches deep, short chop dies within metres.
 * Fish keep out of the worst of it. Each school's band holds where it is
 * up to a moderate sea; in rougher water it sinks until its top is back
 * at the depth where the wave-driven flow is no stronger than a moderate
 * sea's at the silversides' ceiling — and schools pack tighter, as they
 * do when the water turns hostile. Calm seas leave both alone.
 *
 * Everything follows the live (eased) sea amplitude, so schools drift down
 * as a storm builds and rise again as it lays down.
 */

/** Orbital speed of wave-driven flow `depth` units down, at sea amplitude
 *  `amplitude` (1 = the reference moderate sea): Σ a·ω·e^(−k·depth). */
export function surgeAtDepth(depth: number, amplitude: number): number {
  let s = 0;
  for (const w of DERIVED_WAVES) s += w.a * w.omega * Math.exp(-w.k * Math.max(depth, 0));
  return s * amplitude;
}

/** Shallowest depth the fish will hold in a moderate sea: the
 *  silversides' ceiling. Its flow speed is the comfort threshold. */
export const COMFORT_CEILING = 5;
export const COMFORT_SURGE = surgeAtDepth(COMFORT_CEILING, 1);
/** Schools sink at most this far (keeps bands apart and off the floor). */
export const MAX_SINK = 9;

/** Depth below which the wave-driven flow is under the comfort threshold
 *  (never shallower than the ceiling). */
export function comfortDepth(amplitude: number): number {
  if (surgeAtDepth(COMFORT_CEILING, amplitude) <= COMFORT_SURGE) return COMFORT_CEILING;
  let lo = COMFORT_CEILING;
  let hi = 200;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (surgeAtDepth(mid, amplitude) > COMFORT_SURGE) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** How far a school whose band tops out at world y `bandTopY` sinks. */
export function schoolSink(bandTopY: number, amplitude: number): number {
  return Math.min(MAX_SINK, Math.max(0, comfortDepth(amplitude) + bandTopY));
}

/** Scale on fish offsets within a school: 1 up to a moderate sea, packing
 *  to 0.65 in the roughest. */
export function schoolTightness(amplitude: number): number {
  const stress = Math.min(1, Math.max(0, (amplitude - 1) / 2));
  return 1 - 0.35 * stress;
}
