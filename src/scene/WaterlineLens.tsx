import { useContext, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposerContext } from '@react-three/postprocessing';
import { Effect, EffectAttribute, EffectPass } from 'postprocessing';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { SHALLOW_WATER_COLOR, SHALLOW_WATER_DENSITY } from '@scene/Environment/waterPalette';
import { FOG_GRADIENT_STOPS } from '@scene/Environment/directionalFog';
import {
  computeLens,
  createLensState,
  createLensUniforms,
  LENS_GLSL,
  writeLensUniforms,
  type LensState,
  type LensUniforms,
} from '@scene/Environment/waterlineLens';

/**
 * WaterlineLens — renders the under-water half of a split "dome port" shot
 * when the camera sits at the sea surface (see waterlineLens.ts for the
 * meniscus model the ocean shader shares).
 *
 * Below the meniscus each pixel gets what the water would do to it:
 * refractive warp, a slight blur, red-first absorption, and distance fog in
 * the same tone and vertical gradient as the dive. The meniscus itself is a
 * dark refracting film with a bright rim of light caught just above it.
 *
 * CONVOLUTION (it samples neighbours) puts it in its own pass; mounted
 * first, it reads the raw scene render and depth. That pass is a full-screen
 * copy even when the lens is idle, so it is switched off entirely whenever
 * the camera is away from the surface — which is almost always.
 */
const FRAGMENT = /* glsl */ `
  uniform mat4 uProjInv;
  uniform mat4 uCamWorld;
  uniform vec3 uWaterColor;
  uniform float uFogDensity;
  ${LENS_GLSL}

  vec3 viewRay(vec2 uv) {
    vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
    return p.xyz / p.w;
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    if (uLensActive < 0.5) { outputColor = inputColor; return; }

    vec3 dir = normalize(mat3(uCamWorld) * viewRay(uv));
    float side = lensWaterSide(dir);
    if (side > 0.03) { outputColor = inputColor; return; } // clear air

    float under = 1.0 - smoothstep(-0.0015, 0.0015, side);

    // Refractive shimmer, then a 3×3 blur: water is never optically crisp
    vec2 warp = vec2(sin(uv.y * 40.0 + uLensTime * 1.3), cos(uv.x * 30.0 + uLensTime * 1.1));
    vec2 suv = uv + warp * texelSize * 3.0 * under;
    vec3 blurred = vec3(0.0);
    for (int i = -1; i <= 1; i++) {
      for (int j = -1; j <= 1; j++) {
        blurred += texture2D(inputBuffer, suv + vec2(float(i), float(j)) * texelSize * 2.0).rgb;
      }
    }
    blurred /= 9.0;

    // Distance along the ray (background = effectively infinite)
    float d = readDepth(suv);
    vec3 ray = viewRay(suv);
    float dist = d > 0.9999 ? 1e4 : getViewZ(d) * length(ray) / ray.z;

    // Red is absorbed first; then exp² fog in the dive's tone, brighter
    // looking up and darker looking down like directionalFog
    vec3 absorbed = blurred * vec3(0.35, 0.7, 0.8);
    vec3 fogColor = uWaterColor * exp2(dir.y * ${FOG_GRADIENT_STOPS.toFixed(2)});
    float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
    vec3 water = mix(absorbed, fogColor, fog);

    vec3 col = mix(inputColor.rgb, water, under);
    // Meniscus: dark film on the line, light caught in the rim just above
    col *= 1.0 - 0.55 * exp(-pow(side / 0.0025, 2.0));
    col += 0.25 * vec3(0.8, 0.9, 1.0) * exp(-pow((side - 0.004) / 0.003, 2.0));

    outputColor = vec4(col, inputColor.a);
  }
`;

class WaterlineLensEffect extends Effect {
  readonly lens: LensState = createLensState();
  private readonly lensUniforms: LensUniforms;

  constructor(
    private readonly camera: THREE.Camera,
    private readonly clock: THREE.Clock,
  ) {
    const lensUniforms = createLensUniforms();
    super('WaterlineLensEffect', FRAGMENT, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ...Object.entries(lensUniforms),
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uWaterColor', new THREE.Uniform(SHALLOW_WATER_COLOR.clone())],
        ['uFogDensity', new THREE.Uniform(SHALLOW_WATER_DENSITY)],
      ]),
    });
    this.lensUniforms = lensUniforms;
  }

  /** Recomputes the meniscus; returns whether the lens shows this frame. */
  refresh(): boolean {
    // Same clock as the ocean shader, so both draw the same meniscus
    const { isSubmerged } = useSceneStore.getState();
    computeLens(this.camera.position, this.clock.elapsedTime, isSubmerged, this.lens);
    return this.lens.active;
  }

  override update(): void {
    const t = this.clock.elapsedTime;
    writeLensUniforms(this.lensUniforms, this.lens, t);
    this.uniforms.get('uProjInv')!.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.get('uCamWorld')!.value.copy(this.camera.matrixWorld);
  }
}

export function WaterlineLens() {
  const camera = useThree((s) => s.camera);
  const clock = useThree((s) => s.clock);
  const effect = useMemo(() => new WaterlineLensEffect(camera, clock), [camera, clock]);
  useEffect(() => () => effect.dispose(), [effect]);

  // The composer builds its passes in a layout effect, so look ours up lazily
  // (and again if the composer rebuilds them)
  const { composer } = useContext(EffectComposerContext);
  const pass = useRef<EffectPass | null>(null);

  // After the camera has settled (controls, drift, waterline bob) and before
  // the composer renders at priority 1. A disabled pass is skipped outright:
  // the next pass simply reads the untouched scene buffer.
  useFrame(() => {
    if (!pass.current || !composer.passes.includes(pass.current)) {
      pass.current =
        (composer.passes.find(
          (p) => p instanceof EffectPass && (p as unknown as { effects: Effect[] }).effects.includes(effect),
        ) as EffectPass | undefined) ?? null;
    }
    const active = effect.refresh();
    if (pass.current) pass.current.enabled = active;
  }, 0.5);

  // No dispose={null}: R3F would assign it onto the effect, replacing
  // Effect.dispose; primitives are never auto-disposed anyway
  return <primitive object={effect} />;
}
