import * as THREE from 'three';

/**
 * Direction-aware underwater fog, installed by overriding three's shared
 * fog shader chunks — so every fogged material (PBR, points, custom shaders
 * that include the chunks) gets it with no per-material work.
 *
 * Underwater, light arrives from above: looking up you see bright, scattered
 * daylight; looking down, near-black depths. A single flat fog colour gets
 * this backwards at depth (everything fades to one shade). Here the fog
 * colour is scaled by exp2(stops × view-ray elevation), so objects fade
 * toward a bright tint above the camera and a dark one below it, while
 * horizontal views keep exactly the scene's fog colour.
 *
 * Two implementation notes:
 *   - World-space view direction without new uniforms or instancing
 *     special-cases: mvPosition is the vertex's view-space offset from the
 *     camera, and `vec4(v, 0.0) * viewMatrix` multiplies by the transpose —
 *     the inverse rotation — giving that offset in world space.
 *   - Gated on cameraPosition.y (available in every non-raw fragment shader)
 *     so above-water fog is byte-for-byte the stock behaviour.
 */

/** exp2 stops between horizontal and straight up (+) / straight down (−). */
export const FOG_GRADIENT_STOPS = 1.6;

const PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG

	varying float vFogDepth;
	varying vec3 vFogWorldDir;

#endif
`;

const VERTEX = /* glsl */ `
#ifdef USE_FOG

	vFogDepth = - mvPosition.z;
	vFogWorldDir = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;

#endif
`;

const PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG

	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorldDir;

	#ifdef FOG_EXP2

		uniform float fogDensity;

	#else

		uniform float fogNear;
		uniform float fogFar;

	#endif

#endif
`;

const FRAGMENT = /* glsl */ `
#ifdef USE_FOG

	#ifdef FOG_EXP2

		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );

	#else

		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );

	#endif

	float fogSubmerged = 1.0 - smoothstep( - 1.0, 0.0, cameraPosition.y );
	float fogElevation = normalize( vFogWorldDir ).y;
	vec3 fogTint = fogColor * mix( 1.0, exp2( fogElevation * ${FOG_GRADIENT_STOPS.toFixed(2)} ), fogSubmerged );

	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );

#endif
`;

/**
 * Install the override. Must run before the first material compiles —
 * call at module load. Idempotent.
 */
export function installDirectionalFog(): void {
  THREE.ShaderChunk.fog_pars_vertex = PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = PARS_FRAGMENT;
  THREE.ShaderChunk.fog_fragment = FRAGMENT;
}
