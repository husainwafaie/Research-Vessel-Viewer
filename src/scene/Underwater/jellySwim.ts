import { mulberry32 } from '@lib/random';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import { SURVEY_CAMERA } from './sonarSurvey';

/**
 * jellySwim — where the jellyfish drift and how they swim.
 *
 * A jellyfish swims by jet: the bell snaps shut (CONTRACT of each cycle),
 * shoving it up, then slowly reopens while it coasts and sinks. Each
 * stroke's rise is paid back by the sink, so over a cycle a jelly holds its
 * depth and its height is periodic — bobAt integrates the zero-mean
 * velocity in closed form. Horizontally they only wander slowly with the
 * water. Everything is a pure function of time, so instances need no
 * stored state and captures repeat.
 */

export interface Jelly {
  /** Rest position (world). */
  x: number;
  y: number;
  z: number;
  /** Bell radius, world units. */
  radius: number;
  /** Seconds per swim stroke. */
  period: number;
  /** Stroke offset, 0…1 of a cycle. */
  offset: number;
  /** Wander phase, radians. */
  wander: number;
}

/** Fraction of a stroke spent contracting. */
export const CONTRACT = 0.3;
/** Peak upward speed of a stroke, in bell radii per second. */
export const THRUST = 1.6;

export const BLOOM_COUNT = 4;
const JELLIES_PER_BLOOM = 16;
const BLOOM_RADIUS = 14;
/** Mid-water band (world y): below the keel, well above the coral. */
export const BAND_TOP = -16;
export const BAND_BOTTOM = -44;
/** Blooms keep this far (centres) from the survey camera's line of sight,
 *  and single jellies at least KEEP_CLEAR_JELLY, so none hides the fan. */
export const KEEP_CLEAR_BLOOM = 22;
export const KEEP_CLEAR_JELLY = 8;

/** Distance from point p to the survey camera's sight line (camera → target). */
export function distanceToSurveySight(x: number, y: number, z: number): number {
  const [ax, ay, az] = SURVEY_CAMERA.position;
  const [bx, by, bz] = SURVEY_CAMERA.target;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const u = Math.min(
    1,
    Math.max(
      0,
      ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz),
    ),
  );
  return Math.hypot(x - (ax + dx * u), y - (ay + dy * u), z - (az + dz * u));
}

/** Bell contraction at stroke phase u (0…1): eases shut over CONTRACT,
 *  then reopens slowly over the rest. 0 = open, 1 = fully closed. */
export function contractionAt(u: number): number {
  const p = u - Math.floor(u);
  if (p < CONTRACT) return Math.sin((p / CONTRACT) * Math.PI * 0.5);
  const r = (p - CONTRACT) / (1 - CONTRACT);
  return Math.pow(1 - r, 2);
}

/**
 * Vertical offset at stroke phase u for a stroke of `period` seconds and a
 * bell of `radius`. Velocity is THRUST·radius·sin(π·p/CONTRACT) while
 * contracting, minus the constant sink that cancels its mean; integrated,
 * and shifted so the mean over the cycle is zero.
 */
export function bobAt(u: number, period: number, radius: number): number {
  const p = u - Math.floor(u);
  const peak = THRUST * radius;
  // Rise over one contraction, per unit of phase → world units
  const strokeRise = (peak * period * CONTRACT * 2) / Math.PI;
  const sink = strokeRise; // per unit of phase, spread over the whole cycle
  const thrustPart =
    p < CONTRACT
      ? ((peak * period * CONTRACT) / Math.PI) * (1 - Math.cos((Math.PI * p) / CONTRACT))
      : strokeRise;
  return thrustPart - sink * p - meanOffset(strokeRise);
}

/** Mean over a cycle of thrustPart − sink·p (closed form), so bobAt
 *  averages to zero. */
function meanOffset(strokeRise: number): number {
  // ∫₀ᶜ (R/2)(1 − cos(πp/c)) dp = R·c/2 ; ∫꜀¹ R dp = R(1 − c) ; ∫₀¹ R·p dp = R/2
  return strokeRise * (CONTRACT / 2 + (1 - CONTRACT) - 0.5);
}

/** Seeded blooms ("smacks") of jellies in mid-water around the vessel,
 *  clear of the hull. */
export function layoutJellies(seed = 0x7e11f): Jelly[] {
  const rand = mulberry32(seed);
  const jellies: Jelly[] = [];
  for (let b = 0; b < BLOOM_COUNT; b++) {
    // One bloom per quadrant, so a look in any direction may find one;
    // redrawn (within its quadrant) while it would crowd the survey view
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let tries = 0; tries < 24; tries++) {
      const a = (b / BLOOM_COUNT) * Math.PI * 2 + rand() * (Math.PI / 2);
      const r = 28 + rand() * 22;
      cx = Math.cos(a) * r;
      cz = Math.sin(a) * r;
      cy = BAND_TOP - 5 - rand() * (BAND_TOP - BAND_BOTTOM - 10);
      if (distanceToSurveySight(cx, cy, cz) >= KEEP_CLEAR_BLOOM) break;
    }
    for (let i = 0; i < JELLIES_PER_BLOOM; i++) {
      const pa = rand() * Math.PI * 2;
      const pr = Math.sqrt(rand()) * BLOOM_RADIUS;
      const x = cx + Math.cos(pa) * pr;
      const z = cz + Math.sin(pa) * pr;
      if (
        Math.abs(x) < HULL_WATERPLANE.halfBeam + 3 &&
        Math.abs(z) < HULL_WATERPLANE.halfLength + 3
      )
        continue;
      const y = Math.min(
        BAND_TOP - 3,
        Math.max(BAND_BOTTOM + 3, cy + (rand() - 0.5) * 10),
      );
      if (distanceToSurveySight(x, y, z) < KEEP_CLEAR_JELLY) continue;
      jellies.push({
        x,
        y,
        z,
        radius: 0.35 + rand() * 0.45,
        period: 2.2 + rand() * 1.6,
        offset: rand(),
        wander: rand() * Math.PI * 2,
      });
    }
  }
  return jellies;
}

/** World position of a jelly at time t: rest + stroke bob + slow wander. */
export function jellyPositionAt(j: Jelly, t: number): [number, number, number] {
  const u = t / j.period + j.offset;
  const w = t * 0.05 + j.wander;
  return [
    j.x + Math.sin(w) * 1.5,
    j.y + bobAt(u, j.period, j.radius),
    j.z + Math.cos(w * 0.8) * 1.5,
  ];
}
