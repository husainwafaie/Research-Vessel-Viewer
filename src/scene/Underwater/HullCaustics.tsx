import { useFrame } from '@react-three/fiber';
import { useSceneStore } from '@store/scene.store';
import { HULL_UNIFORMS } from './hullCausticMaterial';

/**
 * HullCaustics — refracted-sunlight shimmer on the vessel itself.
 *
 * The CausticProjector planes float in the water column but never light the
 * hull, so underwater the ship reads as an inert silhouette. This module
 * injects (hullCausticMaterial.ts) a world-space caustic term into every
 * tuned hull material via onBeforeCompile (the same technique as the fish
 * tail-wag), added to totalEmissiveRadiance so it rides the standard
 * lighting/tone-mapping pipeline — and gets picked up by Bloom at its peaks.
 *
 * Two masks keep it physical:
 *   - waterline fade: only surfaces below y ≈ 0 receive caustics
 *   - upness: up-facing surfaces get full intensity, vertical hull sides
 *     half, down-facing keel none
 *
 * All patched materials share ONE uniforms object; the <HullCaustics />
 * driver (always mounted, renders null) ticks uTime and lerps
 * uCausticStrength toward 1 underwater / 0 at the surface, so the shimmer
 * fades smoothly across mode changes with zero per-material bookkeeping.
 *
 * Note: MeshHighlighter swaps in plain clones while a component is selected
 * (Material.clone() does not carry onBeforeCompile) — highlighted parts
 * briefly lose the shimmer, which is invisible under the pulse highlight.
 */

const STRENGTH_TARGET = 0.9; // peak emissive ≈ 1.0 → clears bloom threshold
const LERP_SPEED = 2.5;      // matches CameraController transition feel

/**
 * Driver — always mounted (like Atmosphere): ticks the shared clock and
 * eases the global caustic strength in/out on mode changes.
 */
export function HullCaustics() {
  useFrame(({ clock }, delta) => {
    HULL_UNIFORMS.uTime.value = clock.getElapsedTime();
    const target = useSceneStore.getState().isSubmerged ? STRENGTH_TARGET : 0;
    const current = HULL_UNIFORMS.uCausticStrength.value;
    HULL_UNIFORMS.uCausticStrength.value +=
      (target - current) * Math.min(1, LERP_SPEED * delta);
  });

  return null;
}
