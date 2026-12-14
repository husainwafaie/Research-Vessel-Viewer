import { mulberry32 } from '@lib/random';

/**
 * anglerfish — a deep-sea anglerfish hanging in the dark in front of the
 * dive tour's seafloor stop, fishing with the glowing lure on the rod that
 * arches over its head.
 *
 * It barely moves: a sit-and-wait hunter, drifting and bobbing a little,
 * twitching the lure. Every so often a small fish comes in out of the
 * dark, drawn to the light: in darts and pauses, as curious fish do, each
 * dart closing most of the gap. Once it hangs right at the lure, the
 * angler strikes: the jaws gape in a blink and it lunges, the fish is
 * sucked in, and the mouth closes slowly over it.
 *
 * Pure and deterministic in time (each hunt is seeded by its number), so
 * testable; Anglerfish draws it.
 */

export type Vec3 = [number, number, number];

/** Where it hangs: ~14 m in front of the seafloor stop's camera, a little
 *  above the view centre, clear of the tour panel and the vent behind. */
export const HOME: Vec3 = [16, -43, 29.3];
/** Facing across the view (the camera's right), so it is seen side-on. */
export const FACING: Vec3 = [0.921, 0, -0.39];
/** Body length (a large species, and larger than most, to read at 14 m). */
export const ANGLER_LENGTH = 1.1;
/** The lure, in the fish's frame (y up, z forward, x = y × z), at rest. */
export const LURE: Vec3 = [0, 0.5 * ANGLER_LENGTH, 0.62 * ANGLER_LENGTH];
/** The mouth's centre, in the fish's frame. */
export const MOUTH: Vec3 = [0, -0.05 * ANGLER_LENGTH, 0.42 * ANGLER_LENGTH];

/** One hunt every HUNT seconds; the prey arrives after a quiet spell. */
export const HUNT = 46;
export const QUIET = 8;
/** Prey starts this far from the lure, and each dart closes this fraction
 *  of the remaining gap. */
export const PREY_START = 7;
export const DARTS = 5;
export const DART_CLOSE = 0.65;
export const DART_TIME = 0.45;
export const PAUSE_MIN = 0.9;
export const PAUSE_MAX = 2.2;
/** The prey hangs at the lure this long before the strike. */
export const LINGER = 1.6;
/** Strike: the gape opens in GAPE_OPEN, the prey is in by SWALLOW, the
 *  mouth closes over CLOSE, and the lunge settles back over SETTLE. */
export const GAPE_OPEN = 0.08;
export const SWALLOW = 0.12;
export const CLOSE = 0.7;
export const SETTLE = 2.5;
/** How far forward it lunges. */
export const LUNGE = 0.35;

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/** Fish frame → world offset (no translation). */
export function toWorld(v: Vec3): Vec3 {
  const [fx, , fz] = FACING;
  // The frame's x axis is up × forward, as Object3D bases are built:
  // (fz, 0, −fx). Seen from the camera it points away from the viewer.
  const rx = fz;
  const rz = -fx;
  return [v[0] * rx + v[2] * fx, v[1], v[0] * rz + v[2] * fz];
}

export interface Dart {
  start: number;
  from: Vec3;
  to: Vec3;
}

export interface Hunt {
  darts: Dart[];
  /** When the angler strikes, seconds into the hunt. */
  strike: number;
}

/** The lure's rest position, world. */
export function lureRest(): Vec3 {
  const l = toWorld(LURE);
  return [HOME[0] + l[0], HOME[1] + l[1], HOME[2] + l[2]];
}

/** Plan hunt number k: where the prey comes from, and its darts. */
export function planHunt(k: number): Hunt {
  const rand = mulberry32(1000 + k);
  const lure = lureRest();
  // In from the far side of the angler (away from the camera) or from ahead
  const a = (rand() - 0.5) * 2.2;
  const ahead = toWorld([0, 0, 1]);
  const away = toWorld([1, 0, 0]);
  const dir: Vec3 = [
    ahead[0] * Math.cos(a) * 0.6 + away[0] * 0.8 * (0.6 + 0.4 * rand()),
    (rand() - 0.4) * 0.5,
    ahead[2] * Math.cos(a) * 0.6 + away[2] * 0.8 * (0.6 + 0.4 * rand()),
  ];
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  // The prey hangs just in front of the lure, not on it
  const front = toWorld([0, -0.05, 0.12]);
  const target: Vec3 = [lure[0] + front[0], lure[1] + front[1], lure[2] + front[2]];
  let from: Vec3 = [
    target[0] + (dir[0] / len) * PREY_START,
    target[1] + (dir[1] / len) * PREY_START,
    target[2] + (dir[2] / len) * PREY_START,
  ];
  const darts: Dart[] = [];
  let t = QUIET;
  for (let i = 0; i < DARTS; i++) {
    const last = i === DARTS - 1;
    const close = last ? 1 : DART_CLOSE;
    // A little sideways wander on every dart but the last, less as it
    // nears the light
    const gap = Math.hypot(target[0] - from[0], target[1] - from[1], target[2] - from[2]);
    const reach = Math.min(1, gap / PREY_START);
    const wob = last ? 0 : (rand() - 0.5) * 0.6 * reach;
    const to: Vec3 = [
      from[0] + (target[0] - from[0]) * close + wob * away[2],
      from[1] + (target[1] - from[1]) * close + (last ? 0 : (rand() - 0.5) * 0.3 * reach),
      from[2] + (target[2] - from[2]) * close - wob * away[0],
    ];
    darts.push({ start: t, from, to });
    t += DART_TIME + PAUSE_MIN + rand() * (PAUSE_MAX - PAUSE_MIN);
    from = to;
  }
  return { darts, strike: darts[DARTS - 1].start + DART_TIME + LINGER };
}

export interface AnglerPose {
  /** Angler body position (world), and how far the mouth gapes, 0 … 1. */
  position: Vec3;
  gape: number;
  /** The lure's twitch: small offsets in the fish's frame. */
  twitch: Vec3;
  /** Prey position (world) and heading, or null when there is none. */
  prey: Vec3 | null;
  preyHeading: Vec3;
}

export function anglerAt(t: number): AnglerPose {
  const k = Math.floor(t / HUNT);
  const c = t - k * HUNT;
  const hunt = planHunt(k);
  // Drifting and bobbing, barely
  const bob = 0.12 * Math.sin(t * 0.4) + 0.04 * Math.sin(t * 1.3);
  const sway = 0.15 * Math.sin(t * 0.17);
  const side = toWorld([sway, 0, 0]);

  // The strike
  const s = c - hunt.strike;
  let gape = 0;
  let lunge = 0;
  if (s >= 0) {
    gape = s < GAPE_OPEN ? s / GAPE_OPEN : 1 - smooth((s - GAPE_OPEN - 0.15) / CLOSE);
    lunge = s < GAPE_OPEN ? s / GAPE_OPEN : 1 - smooth((s - GAPE_OPEN) / SETTLE);
  }
  const fwd = toWorld([0, 0, LUNGE * lunge]);
  const position: Vec3 = [
    HOME[0] + side[0] + fwd[0],
    HOME[1] + bob,
    HOME[2] + side[2] + fwd[2],
  ];

  // The lure jiggles; a quick twitch now and then to draw the eye
  const jerk = Math.max(0, Math.sin(t * 0.9)) ** 12;
  const twitch: Vec3 = [
    0.03 * Math.sin(t * 2.1),
    0.03 * Math.sin(t * 2.7) + 0.06 * jerk * Math.sin(t * 18),
    0.02 * Math.sin(t * 1.7),
  ];

  // The prey
  let prey: Vec3 | null = null;
  let heading: Vec3 = [0, 0, 1];
  const first = hunt.darts[0];
  if (c >= first.start && s < SWALLOW) {
    let d = first;
    for (const dart of hunt.darts) if (c >= dart.start) d = dart;
    const u = smooth((c - d.start) / DART_TIME);
    prey = [
      d.from[0] + (d.to[0] - d.from[0]) * u,
      d.from[1] + (d.to[1] - d.from[1]) * u,
      d.from[2] + (d.to[2] - d.from[2]) * u,
    ];
    const hx = d.to[0] - d.from[0];
    const hy = d.to[1] - d.from[1];
    const hz = d.to[2] - d.from[2];
    const hl = Math.hypot(hx, hy, hz) || 1;
    heading = [hx / hl, hy / hl, hz / hl];
    if (s >= 0) {
      // Sucked into the mouth
      const m = toWorld(MOUTH);
      const mouth: Vec3 = [position[0] + m[0], position[1] + m[1], position[2] + m[2]];
      const v = smooth(s / SWALLOW);
      prey = [
        prey[0] + (mouth[0] - prey[0]) * v,
        prey[1] + (mouth[1] - prey[1]) * v,
        prey[2] + (mouth[2] - prey[2]) * v,
      ];
    }
  }
  return { position, gape: Math.max(0, gape), twitch, prey, preyHeading: heading };
}
