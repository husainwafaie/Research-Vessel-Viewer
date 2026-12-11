import { EmitterQuota } from './emitterQuota';
import { CURRENT_DIR } from './seafloorGarden';

/**
 * sedimentPuffs — silt kicked up off the bottom.
 *
 * Fine sediment lifted by a thruster's wash or a close pass blooms into a
 * cloud that thickens in under a second, keeps spreading as it thins, is
 * carried off by the same bottom current the coral leans in, and slowly
 * settles back — it never sinks through the sand. The pool is a fixed ring
 * buffer like the wake sparks: emitters spawn freely, nothing allocates.
 */

/** Seconds for a puff to reach full density. */
export const PUFF_RISE = 0.5;
/** e-folding thinning time, seconds. */
export const PUFF_DECAY = 3;
/** A puff is recycled after this long (density under 4%). */
export const PUFF_LIFETIME = PUFF_RISE + PUFF_DECAY * 3.2;
/** A puff spreads to this multiple of its spawn radius. */
export const PUFF_SPREAD = 3.5;
/** Bottom current carrying the silt, units/s along CURRENT_DIR. */
export const CURRENT_SPEED = 0.35;
/** Settling speed of fine silt, units/s. */
export const SETTLE_SPEED = 0.05;

/** Opacity factor of a puff `age` seconds old, 0…1. */
export function puffDensity(age: number): number {
  if (!(age >= 0) || age >= PUFF_LIFETIME) return 0;
  if (age < PUFF_RISE) return age / PUFF_RISE;
  return Math.exp(-(age - PUFF_RISE) / PUFF_DECAY);
}

/** Radius multiplier of a puff `age` seconds old: spreads fast at first,
 *  then ever more slowly, toward PUFF_SPREAD. */
export function puffGrowth(age: number): number {
  return 1 + (PUFF_SPREAD - 1) * (1 - Math.exp(-Math.max(age, 0) / 2.5));
}

const currentLen = Math.hypot(CURRENT_DIR[0], CURRENT_DIR[1]);
const CURRENT_X = (CURRENT_DIR[0] / currentLen) * CURRENT_SPEED;
const CURRENT_Z = (CURRENT_DIR[1] / currentLen) * CURRENT_SPEED;

export class PuffPool {
  readonly capacity: number;
  /** xyz per puff (GPU position buffer). */
  readonly positions: Float32Array;
  /** Seconds since birth; ≥ PUFF_LIFETIME means dead. */
  readonly ages: Float32Array;
  /** Per-puff opacity, written by update() (GPU attribute). */
  readonly density: Float32Array;
  /** Per-puff current radius, written by update() (GPU attribute). */
  readonly radius: Float32Array;
  private readonly baseRadius: Float32Array;
  private readonly velocities: Float32Array;
  private readonly quotas = new EmitterQuota();
  private next = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.velocities = new Float32Array(capacity * 3);
    this.ages = new Float32Array(capacity).fill(PUFF_LIFETIME);
    this.density = new Float32Array(capacity);
    this.radius = new Float32Array(capacity);
    this.baseRadius = new Float32Array(capacity);
  }

  /** Lift one puff of `size` radius at (x, y, z), thrown at (vx, vy, vz). */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.positions.set([x, y, z], i * 3);
    this.velocities.set([vx, vy, vz], i * 3);
    this.baseRadius[i] = size;
    this.ages[i] = 0;
  }

  /** How many puffs emitter `key` should lift this frame at `rate`/s. */
  quota(key: string, rate: number, dt: number): number {
    return this.quotas.take(key, rate, dt);
  }

  /**
   * Age, spread, carry and settle every puff. The throw dies away in the
   * water; the current and settling remain. `floorAt(x, z)` is the bed
   * height: a puff's centre stays half its radius above it.
   */
  update(dt: number, floorAt: (x: number, z: number) => number): void {
    const drag = Math.exp(-dt * 0.9);
    for (let i = 0; i < this.capacity; i++) {
      if (this.ages[i] >= PUFF_LIFETIME) {
        this.density[i] = 0;
        continue;
      }
      const age = (this.ages[i] += dt);
      const p = i * 3;
      const v = this.velocities;
      this.positions[p] += (v[p] + CURRENT_X) * dt;
      this.positions[p + 1] += (v[p + 1] - SETTLE_SPEED) * dt;
      this.positions[p + 2] += (v[p + 2] + CURRENT_Z) * dt;
      v[p] *= drag;
      v[p + 1] *= drag;
      v[p + 2] *= drag;

      const r = this.baseRadius[i] * puffGrowth(age);
      const bed = floorAt(this.positions[p], this.positions[p + 2]) + r * 0.5;
      if (this.positions[p + 1] < bed) this.positions[p + 1] = bed;
      this.radius[i] = r;
      this.density[i] = puffDensity(age);
    }
  }

  /** Puffs still visible. */
  get alive(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.ages[i] < PUFF_LIFETIME) n++;
    return n;
  }

  clear(): void {
    this.ages.fill(PUFF_LIFETIME);
    this.density.fill(0);
    this.quotas.clear();
  }
}
