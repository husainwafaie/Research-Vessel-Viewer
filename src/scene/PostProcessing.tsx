import {
  EffectComposer,
  Bloom,
  DepthOfField,
  Vignette,
  WaterEffect,
  ToneMapping,
} from '@react-three/postprocessing';
import { Fragment } from 'react';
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
 *   DepthOfField   — mounted only in 'focused' mode
 *   ToneMapping    — ACES Filmic, after every HDR effect. The
 *                    EffectComposer forces the renderer to NoToneMapping
 *                    while mounted, so the Canvas `toneMapping` prop never
 *                    applies — without this pass HDR values (sky, sun glint)
 *                    clip straight to white. Exposure still comes from
 *                    gl.toneMappingExposure.
 *   WaterEffect    — mounted only underwater, last; UV-warp distortion that
 *                    makes the scene shimmer as if seen through moving water
 *                    (factor 0.55: visible warp without nausea)
 *
 * The two conditional effects are mounted rather than zeroed: idle, they
 * still cost a full-screen pass or four each frame (~10 ms together on an
 * integrated GPU at 1600×900), against a one-off pass rebuild when focus or
 * submersion changes (the chain remounts whole, to keep its order). Above
 * water and unfocused, the rest merge into a single pass.
 */
export function PostProcessing() {
  const isFocused    = useSceneStore((s) => s.cameraMode === 'focused');
  const isUnderwater = useSceneStore((s) => s.isSubmerged);

  return (
    // 4× MSAA, not the default 8×: edges look the same at these pixel
    // ratios, and the scene render costs ~20% less GPU time on an
    // integrated GPU
    <EffectComposer multisampling={4}>
      {/* Keyed on the effect set: R3F appends a late-mounted effect to the
          end of the chain (after tone mapping), so the whole chain remounts
          instead, in this order */}
      <Fragment key={`${isFocused}-${isUnderwater}`}>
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

        {/* Mounted only while focused: even at bokehScale 0 it renders its
            circle-of-confusion, mask and bokeh passes every frame */}
        {isFocused && <DepthOfField focusDistance={0.008} focalLength={0.018} bokehScale={2.5} />}

        {/* After bloom and the rest: they work in linear HDR */}
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />

        {/* Mounted only underwater: it samples offset pixels, so it needs a
            full-screen pass of its own, which at factor 0 would only copy.
            Last, after tone mapping: a pure displacement reads the same
            either side of it, and here tone mapping merges into the bloom
            pass rather than needing a full-screen pass of its own */}
        {isUnderwater && <WaterEffect factor={0.55} />}
      </Fragment>
    </EffectComposer>
  );
}
