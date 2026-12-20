import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { FLOOR_CLAMP_Y } from './seafloorHeight';

/**
 * combJellyDrift — comb jellies (ctenophores) drifting round the diver.
 *
 * Small animals only read up close, so instead of fixed places in the
 * ocean they live in a cube of water that follows the camera: each has a
 * home in an endless lattice of such cubes, drifts slowly with the water,
 * and its position is wrapped into the cube round the camera. A jelly
 * leaving one face comes back in at the other, so there are always a few
 * near; it is faded out well before the faces (and right by the lens, and
 * near the surface, the keel and the floor) so the wrap is never seen.
 *
 * Each swims mouth-first (up, here) at a few cm/s with its eight comb rows
 * beating, turning slowly on its long axis and leaning with the water.
 * Pure and deterministic in time and camera position.
 */

export type Vec3 = [number, number, number];

/** Edge of the cube of water that follows the camera. */
export const CUBE = 26;
/** Faded out from this far (as a fraction of the half-edge) to the face. */
const FADE_FROM = 0.72;
/** Faded out this close to the lens. */
export const NEAR = 1.2;
const NEAR_FADE = 1.2;
/** Kept this far under the surface, off the keel and above the floor. */
const SURFACE_CLEAR = 4;
const HULL_CLEAR = 2.5;
const FLOOR_CLEAR = 2;

export const COUNT_HIGH = 34;
export const COUNT_LOW = 18;

export interface CombJelly {
  home: Vec3;
  /** Water drift, m/s. */
  drift: Vec3;
  /** Body length, m. */
  size: number;
  /** Swim speed along its axis, m/s. */
  swim: number;
  /** Phases for the lean, spin and comb beat. */
  seed: number;
}

export function layoutCombJellies(count: number, seed = 0xc7e0): CombJelly[] {
  const r = mulberry32(seed);
  return Array.from({ length: count }, () => ({
    home: [r() * CUBE, r() * CUBE, r() * CUBE] as Vec3,
    drift: [(r() - 0.5) * 0.12, (r() - 0.5) * 0.04, (r() - 0.5) * 0.12] as Vec3,
    size: 0.16 + r() * 0.16,
    swim: 0.03 + r() * 0.04,
    seed: r() * 100,
  }));
}

export interface CombJellyPose {
  position: Vec3;
  /** Lean of its long axis off vertical, about x and z, and spin about it. */
  lean: [number, number];
  spin: number;
  /** 0…1 visibility. */
  fade: number;
}

/** Wrap a into [c − h, c + h). */
function wrap(a: number, c: number): number {
  const h = CUBE / 2;
  const u = (a - (c - h)) / CUBE;
  return c - h + (u - Math.floor(u)) * CUBE;
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export function combJellyAt(j: CombJelly, t: number, camera: Vec3): CombJellyPose {
  const lx = Math.sin(t * 0.21 + j.seed) * 0.35;
  const lz = Math.cos(t * 0.17 + j.seed * 1.3) * 0.35;
  // Carried by the water, and swimming slowly up, mouth first
  const x = j.home[0] + j.drift[0] * t;
  const y = j.home[1] + (j.drift[1] + j.swim) * t;
  const z = j.home[2] + j.drift[2] * t;
  const p: Vec3 = [wrap(x, camera[0]), wrap(y, camera[1]), wrap(z, camera[2])];

  const h = CUBE / 2;
  const edge = Math.max(
    Math.abs(p[0] - camera[0]),
    Math.abs(p[1] - camera[1]),
    Math.abs(p[2] - camera[2]),
  ) / h;
  let fade = 1 - smooth(FADE_FROM, 0.97, edge);
  const d = Math.hypot(p[0] - camera[0], p[1] - camera[1], p[2] - camera[2]);
  fade *= smooth(NEAR, NEAR + NEAR_FADE, d);
  fade *= 1 - smooth(-SURFACE_CLEAR - 2, -SURFACE_CLEAR, p[1]);
  fade *= smooth(FLOOR_CLAMP_Y + FLOOR_CLEAR, FLOOR_CLAMP_Y + FLOOR_CLEAR + 2, p[1]);
  // Off the hull: fade out near its waterplane outline, under the keel
  const { halfBeam, halfLength } = HULL_WATERPLANE;
  const inside = Math.max(
    Math.abs(p[0]) - (halfBeam + HULL_CLEAR),
    Math.abs(p[2]) - (halfLength + HULL_CLEAR),
    -(p[1] + 12),
  );
  fade *= smooth(0, 2, inside);

  return { position: p, lean: [lx, lz], spin: t * 0.25 + j.seed, fade };
}
