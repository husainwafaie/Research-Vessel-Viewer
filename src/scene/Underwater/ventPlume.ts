import { CURRENT_DIR } from './seafloorGarden';
import { CURRENT_SPEED } from './sedimentPuffs';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';

/**
 * ventPlume — a shallow hydrothermal vent's plume and gas streams.
 *
 * At 150 m this is a shallow-water vent (as on Kolbeinsey Ridge or off
 * Milos): no black smoker, but a crusted mound venting warm, mineral-hazed
 * water and streams of gas bubbles, ringed by white bacterial mat.
 *
 * The warm water rises as a buoyant plume. Classical plume theory (Morton,
 * Taylor & Turner) gives a rise speed falling as height^(−1/3) as it mixes
 * in ambient water, and a width growing linearly with height; the bottom
 * current bends it downstream. Bubbles rise at a small bubble's terminal
 * speed in a helical wobble. Every particle is a pure function of time
 * (recycled on a fixed cycle), so nothing is stored or simulated.
 */

export const VENT_X = 12;
export const VENT_Z = -18;
/** Mound height above the bed, world units. */
export const MOUND_HEIGHT = 2.2;
export const VENT_TOP_Y = FLOOR_Y + terrainHeight(VENT_X, VENT_Z) + MOUND_HEIGHT;

/** Plume exit speed (units/s) and the height scale over which it slows. */
export const PLUME_W0 = 1.2;
export const PLUME_Z0 = 2;
/** Source radius and spreading rate (6/5·α with entrainment α ≈ 0.1). */
export const PLUME_R0 = 0.35;
export const PLUME_SPREAD = 0.12;
/** Seconds each plume parcel lives before it is recycled. */
export const PLUME_LIFE = 14;

/** Bubble rise speed, units/s (terminal speed of a few-mm gas bubble). */
export const BUBBLE_RISE = 0.3;
/** Seconds each bubble lives (fading out as it dissolves and dims). */
export const BUBBLE_LIFE = 50;
/** Gas orifices on the mound: offsets from the vent axis. */
export const ORIFICES: [number, number][] = [
  [0.15, -0.1],
  [-0.9, 0.5],
  [0.7, 0.8],
];

const len = Math.hypot(CURRENT_DIR[0], CURRENT_DIR[1]);
/** Downstream drift, units/s (the bottom current). */
export const DRIFT_X = (CURRENT_DIR[0] / len) * CURRENT_SPEED;
export const DRIFT_Z = (CURRENT_DIR[1] / len) * CURRENT_SPEED;

/** Height a plume parcel reaches `age` s after leaving the vent: the
 *  integral of w = W0·(1 + z/Z0)^(−1/3). */
export function plumeHeightAt(age: number): number {
  const a = Math.max(age, 0);
  return PLUME_Z0 * (Math.pow(1 + (4 * PLUME_W0 * a) / (3 * PLUME_Z0), 0.75) - 1);
}

/** Rise speed at height z above the vent. */
export function plumeRiseSpeed(z: number): number {
  return PLUME_W0 * Math.pow(1 + Math.max(z, 0) / PLUME_Z0, -1 / 3);
}

/** Plume radius at height z above the vent. */
export function plumeRadius(z: number): number {
  return PLUME_R0 + PLUME_SPREAD * Math.max(z, 0);
}

/** Age of particle `i` of `count` (spread evenly through a `life`-second
 *  cycle) at time t. */
export function cycleAge(i: number, count: number, life: number, t: number): number {
  const u = t / life + i / count;
  return (u - Math.floor(u)) * life;
}

/**
 * Position of a plume parcel `age` s old, sitting at angle `angle` and
 * radial fraction `radial` (0 axis … 1 edge) of the plume's cross-section.
 */
export function plumeParcelAt(age: number, angle: number, radial: number): [number, number, number] {
  const z = plumeHeightAt(age);
  const r = plumeRadius(z) * radial;
  // Slow swirl as eddies turn over
  const a = angle + age * 0.35;
  return [VENT_X + Math.cos(a) * r + DRIFT_X * age, VENT_TOP_Y + z, VENT_Z + Math.sin(a) * r + DRIFT_Z * age];
}

/** Opacity of a plume parcel: fades in at the vent, out as it mixes away. */
export function plumeDensity(age: number): number {
  const fadeIn = Math.min(age / 1.2, 1);
  const fadeOut = 1 - Math.max(0, (age - PLUME_LIFE * 0.45) / (PLUME_LIFE * 0.55));
  return Math.max(0, fadeIn * fadeOut);
}

/** Position of a bubble `age` s out of orifice `o`, wobble phase `phase`. */
export function bubbleAt(o: number, age: number, phase: number): [number, number, number] {
  const [ox, oz] = ORIFICES[o % ORIFICES.length];
  const w = age * 9 + phase; // helical wobble, ~1.5 Hz
  const r = 0.06 + Math.min(age * 0.01, 0.1);
  // Bubbles sit higher in the current than the plume: drift at half speed
  return [
    VENT_X + ox + Math.cos(w) * r + DRIFT_X * age * 0.5,
    VENT_TOP_Y - 0.3 + BUBBLE_RISE * age,
    VENT_Z + oz + Math.sin(w) * r + DRIFT_Z * age * 0.5,
  ];
}

/** Brightness of a bubble: pops into view, dims as it shrinks away. */
export function bubbleFade(age: number): number {
  return Math.min(age / 0.3, 1) * Math.max(0, 1 - age / BUBBLE_LIFE);
}

/** Bacterial mat around the vent: inner and (longest) outer radius. */
export const MAT_INNER = 1.8;
export const MAT_OUTER = 6.5;

/**
 * GLSL: `vec4 ventMat(vec2 p)` — the bacterial mat as a decal in the sand
 * shader: rgb albedo, a coverage. Painted in the floor's own fragment
 * shader rather than laid on as a mesh, so it follows the terrain exactly
 * (the sand's coarse facets would bury a mesh in places) and takes the
 * sand's lighting. Needs terrainNoise (TERRAIN_GLSL) in scope.
 */
export const VENT_MAT_GLSL = /* glsl */ `
  vec4 ventMat(vec2 p) {
    vec2 d = p - vec2(${VENT_X.toFixed(2)}, ${VENT_Z.toFixed(2)});
    float r = length(d);
    if (r > ${MAT_OUTER.toFixed(2)}) return vec4(0.0);
    float a = atan(d.y, d.x);
    // Ragged edge: lobes reaching out unevenly, broken by noise
    float reach = 0.6 + 0.25 * sin(a * 3.0 + 1.3) * sin(a * 5.0) + 0.2 * terrainNoise(p * 0.9);
    float u = (r - ${MAT_INNER.toFixed(2)}) / ${(MAT_OUTER - MAT_INNER).toFixed(2)};
    float cover = 1.0 - smoothstep(reach * 0.65, reach, u);
    // Patchy, not a solid sheet
    cover *= smoothstep(0.25, 0.55, terrainNoise(p * 2.3 + 7.0) + 0.3 * (1.0 - u));
    // Mostly white (sulphur-oxidising bacteria), in yellow patches: yellow
    // reflects little of the blue-green light down here, so a yellow
    // majority would read as a dark olive stain
    float yellow = pow(max(0.0, sin(a * 5.0 + u * 9.0)), 3.0) * 0.6;
    vec3 albedo = mix(vec3(0.86, 0.85, 0.8), vec3(0.78, 0.66, 0.26), yellow);
    return vec4(albedo, clamp(cover, 0.0, 1.0) * 0.92);
  }
`;
