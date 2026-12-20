/**
 * horizonWeather — one weather cell on the horizon at a time.
 *
 * A rain squall and a thunderstorm are both big billboards a kilometre or
 * two off; planned on their own clocks they can come up together in the
 * same part of the sky, one cloud pasted over the other. Each claims the
 * horizon for its life before it plans; a claim refused means wait a
 * little and ask again.
 */

export type Weather = 'squall' | 'storm';

let owner: Weather | null = null;
let until = -Infinity;

/**
 * Claim the horizon from `now` (clock seconds) to `end`. Refused while the
 * other kind holds it.
 */
export function claimHorizon(who: Weather, now: number, end: number): boolean {
  if (owner !== null && owner !== who && now < until) return false;
  owner = who;
  until = end;
  return true;
}

/** How long to wait before asking again after a refusal, seconds. */
export const RETRY = 20;

/** For tests: forget any claim. */
export function resetHorizon(): void {
  owner = null;
  until = -Infinity;
}
