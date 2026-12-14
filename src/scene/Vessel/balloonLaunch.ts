import { shipToWorld, type Vec3 } from './droneMission';

/**
 * balloonLaunch — the ship's automatic weather-balloon launcher on the aft
 * deck, sending up a radiosonde to profile the atmosphere.
 *
 * A launch, repeated every few minutes (real ships launch every 6–12 h):
 *
 *   closed    the launcher sits shut
 *   opening   the roof hatch swings open
 *   inflate   the balloon fills, swelling up out of the open hatch
 *   flight    released: it climbs away, speeding up to its 5 m/s ascent,
 *             and drifts downwind, faster the higher it gets. The unwinder
 *             pays out the line, and the radiosonde dangles below on it,
 *             swinging after the jerk of release. The hatch shuts behind.
 *
 * Until release the balloon rides the ship (heave, pitch, roll); after it
 * the flight is world-fixed, starting from where the ship put it, so there
 * is no jump. Pure and deterministic in time, so testable; Radiosonde
 * draws it.
 */

/** The launcher on the starboard side of the aft working deck, in the
 *  ship's frame: the centre of its base on the deck. */
export const LAUNCHER: Vec3 = [4.5, 4.8, 21];
/** Launcher box: width (x), height, depth (z), metres. */
export const BOX: Vec3 = [2.4, 2.6, 2.4];

/** Balloon diameter when full at the deck, and when first showing. */
export const BALLOON_D = 2.0;
export const BALLOON_D0 = 0.5;
/** Line from balloon to radiosonde once fully paid out (shortened from the
 *  real ~30 m, so both stay in the same view). */
export const LINE = 14;
export const UNWIND = 7;
/** The balloon climbs this far, lifting the sonde clear, before line pays out. */
export const LIFT_OUT = 1.5;

/** Steady ascent rate, m/s, reached with this time constant. */
export const ASCENT = 5;
export const ASCENT_LAG = 3;
/** Wind just clear of the ship, and how it strengthens with height (per metre). */
export const WIND_DECK = 3;
export const WIND_SHEAR = 0.03;
/** Height over which the deck's shelter gives way to the full wind. */
export const SHELTER = 5;
/** Downwind direction (unit, horizontal): off the starboard quarter. */
export const WIND_DIR: Vec3 = [0.8, 0, 0.6];

export const CLOSED = 20;
export const OPENING = 3;
export const INFLATE = 9;
/** Seconds after release the hatch starts to close, and takes to close. */
export const SHUT_AFTER = 3;
export const SHUTTING = 3;
/** The balloon is gone from view by then. */
export const FLIGHT = 110;
export const CYCLE = CLOSED + OPENING + INFLATE + FLIGHT;
export const RELEASE = CLOSED + OPENING + INFLATE;

/** Pendulum swing of the sonde after release: amplitude (rad), decay (s). */
const SWING = 0.5;
const SWING_DECAY = 9;
const G = 9.81;

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const smooth = (u: number) => {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
};

/** Height climbed `tau` seconds after release (accelerating to ASCENT). */
export function climbed(tau: number): number {
  const k = ASCENT_LAG;
  return ASCENT * (tau - k * (1 - Math.exp(-tau / k)));
}

/** Wind speed at `h` metres above the release point: sheltered in the lee
 *  of the deck at first, then strengthening with height. */
export function windAt(h: number): number {
  return (WIND_DECK + WIND_SHEAR * h) * (1 - Math.exp(-Math.max(h, 0) / SHELTER));
}

/** Distance drifted downwind `tau` seconds after release: the wind at the
 *  balloon's height, integrated over its flight (Simpson's rule). */
export function drifted(tau: number): number {
  if (tau <= 0) return 0;
  const n = 48;
  const step = tau / n;
  let sum = windAt(climbed(0)) + windAt(climbed(tau));
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * windAt(climbed(i * step));
  return (sum * step) / 3;
}

/** The radiosonde waits in the launcher this far below the full balloon's
 *  centre, and the line starts at that length. */
export const SONDE_GAP = BALLOON_D * 0.42 + BOX[1] * 0.15;

/** Where the balloon's centre sits in the hatch, in the ship's frame. */
export function nestPoint(d: number): Vec3 {
  return [LAUNCHER[0], LAUNCHER[1] + BOX[1] + d * 0.42, LAUNCHER[2]];
}

export interface Launch {
  phase: 'closed' | 'opening' | 'inflate' | 'flight';
  /** Hatch open, 0 … 1. */
  hatch: number;
  /** Balloon diameter (0 while there is none). */
  diameter: number;
  /** Balloon centre and radiosonde, world. */
  balloon: Vec3;
  sonde: Vec3;
  /** Seconds since release (0 before). */
  flight: number;
}

/** The launcher and its balloon at time t. */
export function launchAt(t: number): Launch {
  const c = ((t % CYCLE) + CYCLE) % CYCLE;
  if (c < RELEASE) {
    const opening = c - CLOSED;
    const inflating = c - CLOSED - OPENING;
    const hatch = smooth(opening / OPENING);
    const fill = smooth(inflating / INFLATE);
    const diameter = inflating > 0 ? BALLOON_D0 + (BALLOON_D - BALLOON_D0) * fill : 0;
    const centre = shipToWorld(nestPoint(diameter), t);
    const full = nestPoint(BALLOON_D);
    const sonde = shipToWorld([full[0], full[1] - SONDE_GAP, full[2]], t);
    return {
      phase: c < CLOSED ? 'closed' : c < CLOSED + OPENING ? 'opening' : 'inflate',
      hatch,
      diameter,
      balloon: centre,
      sonde,
      flight: 0,
    };
  }
  const tau = c - RELEASE;
  // Released from where the ship had it at that instant
  const start = shipToWorld(nestPoint(BALLOON_D), t - tau);
  const up = climbed(tau);
  const along = drifted(tau);
  const balloon: Vec3 = [
    start[0] + WIND_DIR[0] * along,
    start[1] + up,
    start[2] + WIND_DIR[2] * along,
  ];
  // The line pays out; the sonde hangs on it, swinging in the wind's plane
  // (left behind upwind at first, then swinging through and settling)
  // The sonde is lifted straight out of the launcher first; only then
  // does the unwinder pay out line (never more than has been climbed)
  const line =
    SONDE_GAP + Math.min(LINE * smooth(tau / UNWIND), Math.max(0, up - LIFT_OUT));
  const w = Math.sqrt(G / (LINE + SONDE_GAP));
  // The swing builds once the sonde is clear of the launcher
  const clear = smooth(up / 8);
  const swing = -SWING * clear * Math.exp(-tau / SWING_DECAY) * Math.sin(w * tau);
  const sonde: Vec3 = [
    balloon[0] + WIND_DIR[0] * Math.sin(swing) * line,
    balloon[1] - Math.cos(swing) * line,
    balloon[2] + WIND_DIR[2] * Math.sin(swing) * line,
  ];
  const shut = (tau - SHUT_AFTER) / SHUTTING;
  return {
    phase: 'flight',
    hatch: 1 - smooth(shut),
    // Latex stretches as the air thins (exaggerated for the short climb)
    diameter: BALLOON_D * (1 + up / 900),
    balloon,
    sonde,
    flight: tau,
  };
}
