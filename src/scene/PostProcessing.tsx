import {
  EffectComposer,
  Bloom,
  DepthOfField,
  Vignette,
  WaterEffect,
  ToneMapping,
} from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useSceneStore } from '@store/scene.store';
import { WaterlineLens } from './WaterlineLens';

/**
 * PostProcessing — all post-processing passes for the main scene.
 *
 * Lives inside the R3F Canvas so it can read the scene store and vary
 * parameters based on camera mode without lifting state outside the canvas.
 *
 * Passes:
 *   WaterlineLens  — split above/below view with the camera at the surface;
 *                    a no-op elsewhere
 *   Bloom         — always on; lower threshold (0.70) catches emissive pulse
 *   Vignette       — always on; subtle edge darkening for cinematic feel
 *   DepthOfField   — active in 'focused' mode; bokehScale=0 prevents rebuild
 *   WaterEffect    — active underwater only; UV-warp distortion that makes
 *                    the scene shimmer as if seen through moving water.
 *                    factor=0 → disabled, factor=0.55 → moderate warp.
 *                    The built-in effect uses time + cos/sin on UV coords.
 *   ToneMapping    — ACES Filmic, LAST. The EffectComposer forces the
 *                    renderer to NoToneMapping while mounted, so the Canvas
 *                    `toneMapping` prop never applies — without this pass
 *                    HDR values (sky, sun glint) clip straight to white.
 *                    Exposure still comes from gl.toneMappingExposure.
 */
export function PostProcessing() {
  const isFocused    = useSceneStore((s) => s.cameraMode === 'focused');
  const isUnderwater = useSceneStore((s) => s.isSubmerged);

  return (
    <EffectComposer>
      {/* First: samples the raw scene render (its own convolution pass) */}
      <WaterlineLens />

      <Bloom
        luminanceThreshold={isUnderwater ? 0.50 : 0.70}
        luminanceSmoothing={0.85}
        intensity={isUnderwater ? 0.90 : 0.55}
        mipmapBlur
      />

      <Vignette
        eskil={false}
        offset={isUnderwater ? 0.20 : 0.38}
        darkness={isUnderwater ? 0.88 : 0.68}
      />

      <DepthOfField
        focusDistance={0.008}
        focalLength={0.018}
        bokehScale={isFocused ? 2.5 : 0}
      />

      {/* Screen-space water warp — factor=0 is a true no-op (amplitude=0),
          so we always mount it and avoid pipeline rebuilds on mode switch.
          factor=0.55 underwater → visible UV warp without nausea. */}
      <WaterEffect factor={isUnderwater ? 0.55 : 0} />

      {/* Must stay last: bloom and the other effects work in linear HDR */}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
