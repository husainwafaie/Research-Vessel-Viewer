import * as THREE from 'three';

/**
 * fishMaterial — the open-water fish look shared by every school: tail
 * undulation on the GPU, countershading and the silver flank glint.
 *
 * MeshStandardMaterial is patched via onBeforeCompile (rather than a raw
 * ShaderMaterial) so fish keep scene lighting AND the FogExp2 that
 * Atmosphere maintains. Geometry comes from createFishGeometry at unit
 * length, head toward +Z; each instance carries an `aPhase` attribute so
 * tails never wag in sync.
 */

// Injected after <common>: uniforms + per-instance wag phase
const FISH_VERT_DECLS = /* glsl */ `
  uniform float uTime;
  uniform float uTailFreq;
  uniform float uWagAmp;
  uniform float uHalfHeight;
  attribute float aPhase;
  varying float vDorsal;
`;

// Injected after <begin_vertex> ("transformed" now exists). Local z runs
// tail (−0.7 incl. fin) → head (+0.5); the wag weight ramps up toward the
// tail and the position.z term turns the sine into a travelling body wave.
// vDorsal is local height normalised to −1 (belly) … +1 (back).
const FISH_VERT_WAG = /* glsl */ `
  float tailWeight = 1.0 - smoothstep(-0.5, 0.35, position.z);
  transformed.x += sin(uTime * uTailFreq + aPhase + position.z * 4.0)
                   * uWagAmp * tailWeight;
  vDorsal = position.y / uHalfHeight;
`;

const FISH_FRAG_DECLS = /* glsl */ `
  varying float vDorsal;
`;

// Countershading, injected after <color_fragment> so it scales the
// per-instance tint: dark back, silvery flanks and belly — the camouflage
// almost every open-water fish wears. Shading by body height rather than by
// normal keeps the flattened flanks (what side views mostly see) graded.
const FISH_FRAG_COUNTERSHADE = /* glsl */ `
  diffuseColor.rgb *= mix(1.55, 0.35, smoothstep(-0.2, 0.7, vDorsal));
`;

// Silver glint, injected after <lights_fragment_end> (view-space `normal`
// and geometryViewDir exist there). Fish scales are near-mirrors: when a
// flank's reflection of the eye ray points up, it throws the bright light
// overhead back at the viewer — the flash that makes a turning school
// sparkle. "Overhead light" is the directional fog's up-tint (fogColor ×
// 2^1.6), so glints dim with depth exactly as the water above does.
/**
 * The glint as a chunk for any fish material, `mask` a GLSL expression for
 * how silver the fragment is (0 dark back … 1 mirror flank). Besides the
 * mirror flash, silver picks up a little of the overhead light off-mirror
 * too, as a fish's flanks hold the colour of the water above them, so a
 * school reads as silver bodies in dim water and not as dark ones.
 */
export function silverGlint(mask: string, sheen = 0): string {
  return /* glsl */ `
  {
    vec3 fishUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float mirrorUp = max(dot(reflect(-geometryViewDir, normal), fishUpView), 0.0);
    float silverMask = ${mask};
    #ifdef USE_FOG
      vec3 overheadLight = fogColor * 3.0;
    #else
      vec3 overheadLight = vec3(0.1, 0.3, 0.45);
    #endif
    totalEmissiveRadiance += overheadLight * silverMask
      * (pow(mirrorUp, 4.0) * 0.9 + ${sheen.toFixed(3)} * (0.5 + 0.5 * dot(normal, fishUpView)));
  }
`;
}

const FISH_FRAG_GLINT = silverGlint('1.0 - smoothstep(-0.2, 0.7, vDorsal)'); // not the dark back

/** Silver by vertex colour: the pale-painted parts of a model (vertex
 *  colours are linear, so a light grey such as #c3ccd3 is about 0.55). */
export const VERTEX_SILVER = 'smoothstep(0.25, 0.5, dot(vColor.rgb, vec3(0.3333)))';

const WAG_AMP = 0.07; // lateral tail sweep at unit body length

export interface FishLook {
  /** Names the shader program (one per look). */
  name: string;
  color: THREE.ColorRepresentation;
  /** Tail beats, radians per second of the wag sine. */
  tailFreq: number;
  /** Body height at unit length, as passed to createFishGeometry. */
  bodyAspect: number;
}

/**
 * Build the material. `onUniforms` receives the compiled shader's uniforms
 * (uTime among them) so the caller can tick them without recompiling.
 */
export function createFishMaterial(
  look: FishLook,
  onUniforms: (uniforms: Record<string, THREE.IUniform>) => void,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: look.color,
    roughness: 0.4,
    // Low: metals take their colour from reflections, and there is no
    // environment map underwater — the silver comes from the glint term
    metalness: 0.1,
    side: THREE.DoubleSide, // tail fin is a flat quad
  });
  mat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uTailFreq = { value: look.tailFreq };
    shader.uniforms.uWagAmp = { value: WAG_AMP };
    // Geometry is built at unit length with height = bodyAspect
    shader.uniforms.uHalfHeight = { value: look.bodyAspect / 2 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FISH_VERT_DECLS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FISH_VERT_WAG}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FISH_FRAG_DECLS}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${FISH_FRAG_COUNTERSHADE}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${FISH_FRAG_GLINT}`,
      );
    onUniforms(shader.uniforms);
  };
  // Distinct cache key: three must not share this patched program with
  // vanilla MeshStandardMaterials elsewhere in the scene
  mat.customProgramCacheKey = () => `fish-${look.name}`;
  return mat;
}
