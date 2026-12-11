import { mulberry32 } from '@lib/random';
import { DERIVED_WAVES } from '@scene/Environment/oceanWaves';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import { SURVEY_ALTITUDE_Y } from './rovDive';

/**
 * seafloorGarden — layout and motion of the deep-water coral garden: tall
 * sea whips (gorgonians) and short feather-shaped sea pens, growing in
 * patches on the dunes.
 *
 * Kelp and seagrass need sunlight and stop tens of metres up; at 150 m the
 * standing life is soft coral. What moves it is also different: a surface
 * wave's orbital motion decays as e^(−k·depth), so even the long swell
 * barely reaches the bottom (see swellReach). The garden leans in a steady
 * bottom current, swings with the slow tide, and flutters stalk by stalk,
 * with the swell's true, tiny share on top.
 */

export type GardenSpecies = 'whip' | 'pen';

export interface GardenPlant {
  species: GardenSpecies;
  x: number;
  /** Ground height under the plant (world y). */
  y: number;
  z: number;
  height: number;
  /** Flutter phase, radians. */
  phase: number;
  /** Index into the species palette. */
  tint: number;
}

/**
 * Patches placed where the view goes: either side of the ROV's bottom run
 * (its lamps sweep them), by the boulder field off the starboard quarter,
 * and ahead of the bow under the dive views. The rest scatter in a ring.
 */
const ANCHOR_PATCHES: [number, number][] = [
  [-36, -18],
  [-24, -34],
  [-22, 10],
  [32, 56],
  [14, -42],
];
const RANDOM_PATCHES = 7;
export const PATCH_COUNT = ANCHOR_PATCHES.length + RANDOM_PATCHES;
const PLANTS_PER_PATCH = 42;
const PATCH_RADIUS = 9;
const RING_MIN = 40;
const RING_MAX = 150;
/** Tallest stalks stop this far under the ROV's bottom flight height. */
export const ROV_CLEARANCE = 1;

const HEIGHTS: Record<GardenSpecies, [number, number]> = {
  whip: [1.6, 4.2],
  pen: [0.9, 1.8],
};

/** Deterministic layout: anchored and ring-scattered patches, plants
 *  clustered within each, seated on the terrain. */
export function layoutGarden(seed = 0x9a2de0): GardenPlant[] {
  const rand = mulberry32(seed);
  const plants: GardenPlant[] = [];
  for (let p = 0; p < PATCH_COUNT; p++) {
    let cx: number;
    let cz: number;
    if (p < ANCHOR_PATCHES.length) {
      [cx, cz] = ANCHOR_PATCHES[p];
    } else {
      const a = rand() * Math.PI * 2;
      const r = RING_MIN + Math.sqrt(rand()) * (RING_MAX - RING_MIN);
      cx = Math.cos(a) * r;
      cz = Math.sin(a) * r;
    }
    // Patches lean one way or the other: whip thickets, pen meadows
    const whipShare = 0.25 + rand() * 0.5;
    for (let i = 0; i < PLANTS_PER_PATCH; i++) {
      // Denser at the patch centre
      const pa = rand() * Math.PI * 2;
      const pr = Math.pow(rand(), 1.6) * PATCH_RADIUS;
      const x = cx + Math.cos(pa) * pr;
      const z = cz + Math.sin(pa) * pr;
      const y = FLOOR_Y + terrainHeight(x, z);
      const species: GardenSpecies = rand() < whipShare ? 'whip' : 'pen';
      const [hMin, hMax] = HEIGHTS[species];
      const room = SURVEY_ALTITUDE_Y - ROV_CLEARANCE - y;
      const height = Math.min(hMin + rand() * (hMax - hMin), room);
      const phase = rand() * Math.PI * 2;
      const tint = Math.floor(rand() * 3);
      if (height < hMin * 0.6) continue; // crest too close to the ROV's track
      plants.push({ species, x, y, z, height, phase, tint });
    }
  }
  return plants;
}

/** Fraction of the dominant swell's orbital motion left at `depth`
 *  world units below the surface: e^(−k·depth). */
export function swellReach(depth: number): number {
  return Math.exp(-DERIVED_WAVES[0].k * Math.max(depth, 0));
}

/** Bottom current: a steady set, swung by a slow tide (world units/s of
 *  lean per unit stalk height, roughly). */
export const CURRENT_DIR: [number, number] = [0.6, -0.8];
export const CURRENT_LEAN = 0.14;
export const TIDE_SWING = 0.09;
export const TIDE_PERIOD = 26;
export const FLUTTER = 0.05;

/**
 * GLSL: `vec2 gardenSway(vec2 baseXZ, float phase, float t)` — horizontal
 * lean of a stalk's tip per unit height. The swell term uses the first
 * wave's real orbital decay at the floor; it is a few percent of the rest.
 */
export const GARDEN_SWAY_GLSL = /* glsl */ `
  uniform float uSwellAtFloor; // swellReach(floor depth) × live sea amplitude × wave amplitude
  vec2 gardenSway(vec2 baseXZ, float phase, float t) {
    vec2 setDir = normalize(vec2(${CURRENT_DIR[0].toFixed(2)}, ${CURRENT_DIR[1].toFixed(2)}));
    float tide = sin(t * ${((2 * Math.PI) / TIDE_PERIOD).toFixed(5)} + dot(baseXZ, vec2(0.004, 0.003)));
    float lean = ${CURRENT_LEAN.toFixed(3)} + ${TIDE_SWING.toFixed(3)} * tide;
    vec2 flutter = vec2(sin(t * 1.3 + phase), cos(t * 1.1 + phase * 1.7)) * ${FLUTTER.toFixed(3)};
    vec2 swellDir = normalize(vec2(${DERIVED_WAVES[0].dx.toFixed(4)}, ${DERIVED_WAVES[0].dz.toFixed(4)}));
    float swellPhase = dot(baseXZ, swellDir) * ${DERIVED_WAVES[0].k.toFixed(5)} - t * ${DERIVED_WAVES[0].omega.toFixed(5)};
    vec2 surge = swellDir * cos(swellPhase) * uSwellAtFloor;
    return setDir * lean + flutter + surge;
  }
`;
