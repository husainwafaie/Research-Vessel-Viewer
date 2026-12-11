/**
 * emitterQuota — how many particles an emitter spawns this frame.
 *
 * A rate of 12/s at 60 fps is 0.2 per frame: rounding per frame would
 * emit nothing. Each emitter (by key) carries its fraction to the next
 * frame instead, so every rate is met on average at any frame rate.
 * Shared by the particle pools (wake sparks, sediment puffs).
 */
export class EmitterQuota {
  private readonly carry = new Map<string, number>();

  /** Whole particles emitter `key` owes after `dt` seconds at `rate`/s
   *  (negative rates emit nothing). */
  take(key: string, rate: number, dt: number): number {
    const want = (this.carry.get(key) ?? 0) + Math.max(0, rate) * dt;
    const n = Math.floor(want);
    this.carry.set(key, want - n);
    return n;
  }

  clear(): void {
    this.carry.clear();
  }
}
