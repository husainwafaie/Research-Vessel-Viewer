import { mulberry32 } from '@lib/random';

/**
 * lanternfishRise — a wave of lanternfish rising out of the deep.
 *
 * Every dusk the biggest migration on Earth happens: lanternfish and
 * other mid-water animals swim up hundreds of metres from the twilight
 * zone to feed near the surface, and go back down at dawn. Here a wave of
 * them rises in a loose column in front of the camera whenever it is down
 * in the twilight zone: they appear out of the dark near the bottom,
 * spiral slowly upward, head-up, belly lights glowing, and fade as they
 * climb into the lit water above.
 *
 * Each fish has its own start delay, radius in the column, climb speed
 * and spiral, so the wave arrives as a ragged stream, not a block. Pure
 * and deterministic, so testable; DielMigration draws them.
 */

export type Vec3 = [number, number, number];

export const LANTERNFISH_LENGTH = 0.28;

/** Where they rise from and where they have faded out (world y). */
export const START_Y = -48;
export const END_Y = -12;
/** Fade in over this much climb, fade out over this much below END_Y. */
export const FADE_IN = 4;
export const FADE_OUT = 10;
/** Mean climb rate (m/s); each fish varies ±20%. */
export const CLIMB_SPEED = 0.9;
/** The column: fish spread over this radius round its axis. */
export const COLUMN_RADIUS = 9;
/** Start delays spread over this long, so the wave streams past. */
export const DELAY_SPREAD = 16;
/** Horizontal swimming speed round the spiral (m/s). */
export const SPIRAL_SPEED = 0.65;

/** The camera must be this deep for a wave to start. */
export const TRIGGER_Y = -24;
/** The column's axis is placed this far ahead of the camera. */
export const AHEAD = 20;
/** After a wave ends, wait this long before another can start. */
export const COOLDOWN = 20;
/** Only start once the camera has settled (m/s): mid-flight, as on the
 *  guided tour's descent, "ahead" would soon be somewhere else. */
export const SETTLED_SPEED = 1.5;

export interface Migrant {
  radius: number;
  angle: number;
  delay: number;
  /** Climb rate, m/s. */
  climb: number;
  /** +1 / −1: which way round it spirals. */
  dir: number;
  scale: number;
  /** Photophore twinkle phase. */
  twinkle: number;
}

export function createMigrants(count: number, seed = 61): Migrant[] {
  const rand = mulberry32(seed);
  const out: Migrant[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      radius: COLUMN_RADIUS * Math.sqrt(rand()),
      angle: rand() * Math.PI * 2,
      // Front-loaded: most arrive early, a long tail of stragglers
      delay: DELAY_SPREAD * rand() ** 1.6,
      climb: CLIMB_SPEED * (0.8 + 0.4 * rand()),
      dir: rand() < 0.75 ? 1 : -1,
      scale: 0.8 + 0.4 * rand(),
      twinkle: rand() * Math.PI * 2,
    });
  }
  return out;
}

/** How long a wave lasts, from its start to the slowest straggler gone. */
export const WAVE_TIME = DELAY_SPREAD + (END_Y - START_Y) / (CLIMB_SPEED * 0.8);

export interface MigrantPose {
  position: Vec3;
  /** Unit swimming direction (head points along it). */
  heading: Vec3;
  /** 0 hidden … 1 fully shown. */
  fade: number;
}

const HIDDEN: MigrantPose = { position: [0, START_Y, 0], heading: [0, 1, 0], fade: 0 };

/** Pose `tw` seconds into a wave whose column axis is at `centre` (x, z). */
export function migrantAt(m: Migrant, centre: [number, number], tw: number): MigrantPose {
  const s = tw - m.delay;
  if (s <= 0) return HIDDEN;
  const y = START_Y + m.climb * s;
  if (y >= END_Y) return HIDDEN;
  // Round the spiral at SPIRAL_SPEED: angular rate depends on the radius,
  // floored so fish near the axis don't spin in place
  const r = Math.max(m.radius, 2);
  const w = (m.dir * SPIRAL_SPEED) / r;
  const a = m.angle + w * s;
  const position: Vec3 = [
    centre[0] + m.radius * Math.cos(a),
    y,
    centre[1] + m.radius * Math.sin(a),
  ];
  // Velocity: tangent round the spiral plus the climb
  const tx = -Math.sin(a) * m.radius * w;
  const tz = Math.cos(a) * m.radius * w;
  const len = Math.hypot(tx, m.climb, tz);
  const fadeIn = smoothstep(START_Y, START_Y + FADE_IN, y);
  const fadeOut = 1 - smoothstep(END_Y - FADE_OUT, END_Y, y);
  return {
    position,
    heading: [tx / len, m.climb / len, tz / len],
    fade: fadeIn * fadeOut,
  };
}

/** Whether a new wave may start, with the camera at `cameraY` moving at
 *  `cameraSpeed` (m/s). */
export function canStartWave(
  cameraY: number,
  cameraSpeed: number,
  sinceLastStart: number,
): boolean {
  return (
    cameraY < TRIGGER_Y &&
    cameraSpeed < SETTLED_SPEED &&
    sinceLastStart > WAVE_TIME + COOLDOWN
  );
}

/** Column axis for a new wave: AHEAD metres in front of the camera, level. */
export function waveCentre(
  camera: Vec3,
  forward: Vec3,
): [number, number] {
  let fx = forward[0];
  let fz = forward[2];
  const len = Math.hypot(fx, fz);
  // Looking straight up or down: any horizontal direction will do
  if (len < 1e-3) {
    fx = 0;
    fz = -1;
  } else {
    fx /= len;
    fz /= len;
  }
  return [camera[0] + fx * AHEAD, camera[2] + fz * AHEAD];
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
