import { mulberry32 } from '@lib/random';
import { floorAt } from './octopusLife';

/**
 * gardenEels — a colony of spotted garden eels on the sand, near the
 * octopus in front of the dive tour's seafloor stop.
 *
 * Each eel lives in its own burrow, standing half out of it, body curved
 * into the current to pick plankton out of the water, swaying as the
 * current pulses. They are famously shy: bring the camera close and they
 * sink back into the sand, nearest first, so the colony empties in a
 * wave that runs ahead of you. Each has its own nerve, so the wave is
 * ragged. Once the camera is gone they wait, then rise again one by one,
 * slowly, far slower than they went down.
 *
 * Pure: the layout is seeded and stepEel is deterministic given the
 * camera distance, so both are tested; GardenEels draws them.
 */

export type Vec3 = [number, number, number];

/** The colony's centre (x, z) and radius on the sand. */
export const COLONY: [number, number] = [14, 6];
export const COLONY_RADIUS = 6;
/** Burrows sit at least this far apart. */
export const MIN_SPACING = 0.9;

/** Length standing out of the burrow when fully up, metres: a little
 *  larger than life, so the colony reads from the tour camera. */
export const HEIGHT_MIN = 0.8;
export const HEIGHT_MAX = 1.2;

/** Each eel ducks when the camera comes within its own radius. */
export const SHY_MIN = 6;
export const SHY_MAX = 10;
/** Duck fast, rise slowly (fractions of full height per second). */
export const DUCK_RATE = 3;
export const RISE_RATE = 0.22;
/** After the camera leaves, each waits this long before rising. */
export const WAIT_MIN = 2;
export const WAIT_MAX = 7;

/** The current flows toward −X; eels face into it (+X). */
export const CURRENT_HEADING = Math.PI / 2; // yaw facing +X (0 faces −Z)

export interface Eel {
  /** Burrow mouth, on the sand. */
  burrow: Vec3;
  height: number;
  shy: number;
  wait: number;
  /** Phase of the sway. */
  phase: number;
}

/** Lay out the colony: a jittered scatter, kept apart, seeded. */
export function layoutColony(count: number, seed = 7): Eel[] {
  const rand = mulberry32(seed);
  const eels: Eel[] = [];
  let tries = 0;
  while (eels.length < count && tries < count * 200) {
    tries++;
    // Uniform over the disc, thinning toward the edge
    const r = COLONY_RADIUS * Math.sqrt(rand()) * (0.6 + 0.4 * rand());
    const a = rand() * Math.PI * 2;
    const x = COLONY[0] + r * Math.cos(a);
    const z = COLONY[1] + r * Math.sin(a);
    if (eels.some((e) => Math.hypot(e.burrow[0] - x, e.burrow[2] - z) < MIN_SPACING))
      continue;
    eels.push({
      burrow: [x, floorAt(x, z), z],
      height: HEIGHT_MIN + (HEIGHT_MAX - HEIGHT_MIN) * rand(),
      shy: SHY_MIN + (SHY_MAX - SHY_MIN) * rand(),
      wait: WAIT_MIN + (WAIT_MAX - WAIT_MIN) * rand(),
      phase: rand() * Math.PI * 2,
    });
  }
  return eels;
}

export interface EelState {
  /** How far out of the burrow, 0 (hidden) … 1 (fully up). */
  out: number;
  /** Seconds the camera has been beyond this eel's radius. */
  clear: number;
}

/** Advance one eel by dt, with the camera `distance` from its burrow. */
export function stepEel(eel: Eel, s: EelState, distance: number, dt: number): EelState {
  if (distance < eel.shy) {
    return { out: Math.max(0, s.out - DUCK_RATE * dt), clear: 0 };
  }
  const clear = s.clear + dt;
  const out = clear > eel.wait ? Math.min(1, s.out + RISE_RATE * dt) : s.out;
  return { out, clear };
}

/** Sway (radians of lean) at time t: the current pulses, so the colony
 *  sways together with a little individual lag. */
export function swayAt(eel: Eel, t: number): number {
  return (
    0.12 * Math.sin(0.9 * t + eel.phase * 0.3) + 0.05 * Math.sin(2.3 * t + eel.phase)
  );
}
