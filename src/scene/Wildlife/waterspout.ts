/**
 * waterspout — now and then a fair-weather waterspout forms out on the
 * horizon, somewhere in the view.
 *
 * The life of one, compressed from the 10–20 minutes a real spout lives
 * into about a minute and a quarter:
 *
 *   form     a condensation funnel lowers out of the cloud base; when it
 *            is most of the way down, a ring of spray kicks up off the sea
 *            beneath it, the "spray vortex"
 *   mature   funnel on the water, spray swirling and climbing round its
 *            foot, the whole thing creeping across the sea and leaning as
 *            its foot drags behind
 *   decay    the funnel ropes out, thinning and lifting back into the
 *            cloud; the spray dies away
 *
 * Planned from wherever the camera is looking, a few hundred metres out
 * and off to one side of the view centre (the ship is usually there).
 * Pure and deterministic in time, so testable; Waterspout draws it.
 */

export type Vec3 = [number, number, number];

/** Height of the cloud base the funnel hangs from, metres: low, so the
 *  whole funnel fits in a view from the deck. */
export const CLOUD_BASE = 260;
/** Funnel radius at the cloud base and at the sea, at full strength. */
export const TOP_RADIUS = 28;
export const FOOT_RADIUS = 7;

export const FORM = 14;
export const MATURE = 42;
export const DECAY = 16;
export const LIFE = FORM + MATURE + DECAY;

/** Spray starts once the funnel is this far down. */
export const SPRAY_REACH = 0.75;

/** Distance from the camera, metres. */
export const NEAR = 420;
export const FAR = 720;
/** Bearing off the view direction, radians (≈ 10–25°). */
export const OFF_CENTRE_MIN = 0.18;
export const OFF_CENTRE_MAX = 0.42;
/** Speed the foot creeps across the sea, m/s. */
export const DRIFT_SPEED = 2.5;
/** How far the foot trails the top by the end of its life, metres. */
export const MAX_LEAN = 60;

/** First spout this long after the page loads; then a gap between. */
export const FIRST_DELAY = 30;
export const GAP_MIN = 80;
export const GAP_MAX = 140;

export interface Spout {
  /** Where the foot touches down (x, z). */
  x: number;
  z: number;
  /** Unit direction the spout creeps. */
  dx: number;
  dz: number;
  /** Seed for its own wobble. */
  phase: number;
}

export function planSpout(camera: Vec3, forward: Vec3, rand: () => number): Spout {
  let fx = forward[0];
  let fz = forward[2];
  const len = Math.hypot(fx, fz);
  if (len < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= len;
    fz /= len;
  }
  const bearing =
    (rand() < 0.5 ? -1 : 1) *
    (OFF_CENTRE_MIN + rand() * (OFF_CENTRE_MAX - OFF_CENTRE_MIN));
  const cb = Math.cos(bearing);
  const sb = Math.sin(bearing);
  const bx = fx * cb - fz * sb;
  const bz = fx * sb + fz * cb;
  const distance = NEAR + rand() * (FAR - NEAR);
  // Creep across the line of sight, so the motion shows
  const side = rand() < 0.5 ? -1 : 1;
  return {
    x: camera[0] + bx * distance,
    z: camera[2] + bz * distance,
    dx: -bz * side,
    dz: bx * side,
    phase: rand() * Math.PI * 2,
  };
}

export interface SpoutState {
  phase: 'form' | 'mature' | 'decay' | 'gone';
  /** How far down the funnel reaches, 0 (in the cloud) … 1 (on the sea). */
  reach: number;
  /** Funnel girth, 0 … 1 of full width. */
  girth: number;
  /** Funnel opacity, 0 … 1. */
  opacity: number;
  /** Spray strength at the foot, 0 … 1. */
  spray: number;
  /** Where the funnel meets the cloud and the sea. */
  top: Vec3;
  foot: Vec3;
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
};

/** The spout `t` seconds into its life. */
export function spoutAt(s: Spout, t: number): SpoutState {
  const tt = Math.min(Math.max(t, 0), LIFE);
  let reach: number;
  let girth: number;
  let opacity: number;
  let phase: SpoutState['phase'];
  if (tt < FORM) {
    phase = 'form';
    const u = tt / FORM;
    reach = ease(u);
    girth = 0.55 + 0.45 * ease(u * 1.3);
    opacity = ease(u * 3);
  } else if (tt < FORM + MATURE) {
    phase = 'mature';
    reach = 1;
    girth = 1;
    opacity = 1;
  } else {
    const u = (tt - FORM - MATURE) / DECAY;
    phase = t >= LIFE ? 'gone' : 'decay';
    // Ropes out: thins first, then lifts back up and fades
    girth = 1 - 0.75 * ease(u * 1.6);
    reach = 1 - ease((u - 0.3) / 0.7);
    opacity = 1 - ease((u - 0.45) / 0.55);
  }
  // Spray once the funnel's circulation reaches the sea, and only then
  const spray =
    ease((reach - SPRAY_REACH) / (1 - SPRAY_REACH)) *
    (phase === 'decay' ? 1 - ease(((tt - FORM - MATURE) / DECAY) * 1.8) : 1);

  // The foot creeps; the top follows, lagging, so the funnel leans
  const along = DRIFT_SPEED * (tt - LIFE / 2);
  const fx = s.x + s.dx * along;
  const fz = s.z + s.dz * along;
  const lean = MAX_LEAN * ease(tt / LIFE) + 6 * Math.sin(tt * 0.13 + s.phase);
  return {
    phase,
    reach,
    girth,
    opacity,
    spray,
    top: [fx - s.dx * lean, CLOUD_BASE, fz - s.dz * lean],
    foot: [fx, 0, fz],
  };
}

/** Seconds from one spout's start to the next's. */
export function nextGap(rand: () => number): number {
  return LIFE + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
