import { Environment } from '@react-three/drei';
import { VesselSky } from './VesselSky';

/**
 * SkyEnvironment — image-based lighting from the scene's own sky.
 *
 * Renders VesselSky once into a cube map and installs it as
 * scene.environment, so every PBR material (steel hull plating, bridge
 * glass, painted superstructure) reflects the actual sky above it instead
 * of nothing. One capture at mount (frames = 1): the sky is static.
 *
 * Surface only — Scene unmounts it while submerged, which also clears
 * scene.environment, so nothing underwater is lit as if under open sky.
 *
 * Intensity is below 1 because the direct lights (sun + hemisphere) were
 * tuned before any environment existed; IBL here adds reflections and a
 * little sky fill rather than re-lighting the scene.
 */
export function SkyEnvironment() {
  return (
    <Environment frames={1} resolution={256} environmentIntensity={0.6}>
      <VesselSky />
    </Environment>
  );
}
