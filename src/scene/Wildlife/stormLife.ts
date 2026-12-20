import { mulberry32 } from '@lib/random';

/**
 * stormLife — now and then a thunderstorm grows out on the horizon.
 *
 * A cumulonimbus a kilometre and a half or two off, off to one side of the view,
 * drifting slowly across it. Its life, compressed to about three minutes:
 *
 *   build    the tower swells up out of the haze and spreads its anvil;
 *            heavy rain lowers out of its base to the sea
 *   mature   lightning: flickers lighting the cloud from inside, and now
 *            and then a bolt to the sea, each flash a few return strokes
 *            a fraction of a second apart; the thunder of each arrives
 *            seconds later, as late as sound takes to cover the distance
 *   decay    the strikes die away, the rain lifts, the cell fades
 *
 * Pure and deterministic in time: Thunderstorm draws it and plays the
 * thunder.
 */

export type Vec3 = [number, number, number];

/** Cloud base, the tower's height and width, and the anvil's span:
 *  squashed from a real one's ten kilometres, so that from the deck it
 *  stands in the frame rather than off the top of it. */
export const CLOUD_BASE = 110;
export const TOWER_HEIGHT = 300;
export const TOWER_WIDTH = 400;
export const ANVIL_WIDTH = 950;
/** Width of the rain under it. */
export const RAIN_WIDTH = 280;

export const BUILD = 32;
export const MATURE = 115;
export const DECAY = 35;
export const LIFE = BUILD + MATURE + DECAY;

export const NEAR = 1500;
export const FAR = 2100;
const OFF_MIN = 0.22;
const OFF_MAX = 0.6;
export const DRIFT_SPEED = 4;

export const FIRST_DELAY = 110;
const GAP_MIN = 200;
const GAP_MAX = 330;

/** Speed of sound, m/s. */
export const SOUND_SPEED = 343;
/** Strikes come about this often through the mature stage (s). */
const STRIKE_EVERY = 6.5;
const STRIKE_GAP_MIN = 1.6;

export type StrikeKind = 'cloud' | 'ground';

export interface Strike {
  at: number;
  kind: StrikeKind;
  /** Across the cell (−1 … 1 of the tower's half width) and the height
   *  of the flash within the cloud (0 base … 1 top). */
  x: number;
  y: number;
  /** Return strokes: offsets (s) and relative brightness. */
  strokes: [number, number][];
  /** Seed for the bolt's shape. */
  seed: number;
}

export interface Storm {
  x: number;
  z: number;
  dx: number;
  dz: number;
  phase: number;
  strikes: Strike[];
}

export function planStorm(camera: Vec3, forward: Vec3, rand: () => number): Storm {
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
  const bearing = (rand() < 0.5 ? -1 : 1) * (OFF_MIN + rand() * (OFF_MAX - OFF_MIN));
  const bx = fx * Math.cos(bearing) - fz * Math.sin(bearing);
  const bz = fx * Math.sin(bearing) + fz * Math.cos(bearing);
  const d = NEAR + rand() * (FAR - NEAR);
  const away = Math.sign(bearing);

  // Strikes: a Poisson stream through the mature stage, thinning out
  // into the decay, never two flashes on top of each other
  const r = mulberry32(Math.floor(rand() * 1e9));
  const strikes: Strike[] = [];
  let t = BUILD - 6;
  for (;;) {
    t += Math.max(STRIKE_GAP_MIN, -Math.log(1 - r()) * STRIKE_EVERY);
    // Thinning: fewer once it decays
    const keep = t < BUILD + MATURE ? 1 : 1 - (t - BUILD - MATURE) / (DECAY * 0.6);
    if (keep <= 0) break;
    if (r() > keep) continue;
    const kind: StrikeKind = r() < 0.38 ? 'ground' : 'cloud';
    const n = 1 + Math.floor(r() * 3) + (kind === 'ground' ? 1 : 0);
    const strokes: [number, number][] = [];
    let o = 0;
    for (let k = 0; k < n; k++) {
      strokes.push([o, k === 0 ? 1 : 0.45 + r() * 0.5]);
      o += 0.05 + r() * 0.12;
    }
    strikes.push({
      at: t,
      kind,
      x: (r() - 0.5) * (kind === 'ground' ? 0.9 : 1.3),
      y: kind === 'ground' ? 0.05 : 0.2 + r() * 0.6,
      strokes,
      seed: r() * 100,
    });
  }

  return {
    x: camera[0] + bx * d,
    z: camera[2] + bz * d,
    dx: -bz * away,
    dz: bx * away,
    phase: rand() * 100,
    strikes,
  };
}

export interface StormState {
  phase: 'build' | 'mature' | 'decay' | 'gone';
  /** Cloud opacity and how far the tower has grown (0 … 1). */
  cloud: number;
  grow: number;
  /** How far the rain reaches down, and how heavy it is. */
  reach: number;
  rain: number;
  centre: Vec3;
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
};

export function stormAt(s: Storm, t: number): StormState {
  const tt = Math.min(Math.max(t, 0), LIFE);
  let phase: StormState['phase'];
  let cloud: number;
  let grow: number;
  let reach: number;
  let rain: number;
  if (tt < BUILD) {
    phase = 'build';
    const u = tt / BUILD;
    cloud = ease(u * 2);
    grow = 0.45 + 0.55 * ease(u);
    reach = ease((u - 0.4) / 0.6);
    rain = ease((u - 0.4) / 0.4);
  } else if (tt < BUILD + MATURE) {
    phase = 'mature';
    cloud = 1;
    grow = 1;
    reach = 1;
    rain = 1;
  } else {
    const u = (tt - BUILD - MATURE) / DECAY;
    phase = t >= LIFE ? 'gone' : 'decay';
    rain = 1 - ease(u * 1.5);
    reach = 1 - ease((u - 0.2) / 0.6);
    cloud = 1 - ease((u - 0.35) / 0.65);
    grow = 1;
  }
  const along = DRIFT_SPEED * (tt - LIFE / 2);
  return { phase, cloud, grow, reach, rain, centre: [s.x + s.dx * along, 0, s.z + s.dz * along] };
}

/** One return stroke's flash: a near-instant rise, a fast fall. */
function pulse(s: number): number {
  if (s < 0) return 0;
  return Math.exp(-s / 0.045) * Math.min(1, s / 0.008);
}

export interface Flash {
  strike: Strike | null;
  /** Brightness now, 0 … ~1. */
  intensity: number;
  /** Whether the channel (the bolt itself) is showing. */
  bolt: boolean;
}

/** The flash lighting the storm `t` seconds into its life. */
export function flashAt(s: Storm, t: number): Flash {
  let best: Flash = { strike: null, intensity: 0, bolt: false };
  for (const strike of s.strikes) {
    const local = t - strike.at;
    if (local < -0.01) break;
    if (local > 1.2) continue;
    let i = 0;
    for (const [o, b] of strike.strokes) i += pulse(local - o) * b;
    // A faint glow lingers between strokes, as the channel stays lit
    const last = strike.strokes[strike.strokes.length - 1][0];
    if (local >= 0 && local < last + 0.06) i = Math.max(i, 0.12);
    if (i > best.intensity) {
      best = { strike, intensity: Math.min(1.2, i), bolt: strike.kind === 'ground' && local >= 0 && local < last + 0.09 };
    }
  }
  return best;
}

/** When each strike's thunder reaches the camera, and how loud it is. */
export interface Thunder {
  at: number;
  /** 0 … 1: ground strikes are louder; further is softer. */
  loudness: number;
  distance: number;
}

export function thunderFor(s: Storm, strike: Strike, camera: Vec3): Thunder {
  const c = stormAt(s, strike.at).centre;
  const d = Math.hypot(c[0] - camera[0], c[2] - camera[2]);
  return {
    at: strike.at + d / SOUND_SPEED,
    loudness: (strike.kind === 'ground' ? 1 : 0.6) * Math.min(1, NEAR / d),
    distance: d,
  };
}

export function nextGap(rand: () => number): number {
  return LIFE + GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
}
