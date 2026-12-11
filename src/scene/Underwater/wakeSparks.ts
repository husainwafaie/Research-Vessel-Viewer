/**
 * wakeSparks — bioluminescence stirred up by motion.
 *
 * Dinoflagellates flash when the water around them is sheared: a swimmer,
 * a thruster, or a camera pushed through the dark leaves a trail of blue
 * sparks that blink on in tens of milliseconds and fade over a second or
 * two. This is the pool those sparks live in — a fixed-size ring buffer
 * (oldest spark overwritten first), so emitters can spawn freely without
 * allocating and the GPU buffers never resize.
 *
 * Anything that moves through the deep water can emit (the camera, the
 * ROV's thrusters); WakeSparks draws the pool.
 */

/** Seconds from stir to peak: dinoflagellate flashes rise in ~0.1 s. */
export const FLASH_RISE = 0.06;
/** e-folding decay of the glow, seconds. */
export const FLASH_DECAY = 0.9;
/** A spark is recycled after this long (glow below 4% of peak). */
export const SPARK_LIFETIME = FLASH_RISE + FLASH_DECAY * 3.2;

/** Brightness of a spark `age` seconds after it was stirred, 0…1. */
export function flashBrightness(age: number): number {
  if (!(age >= 0) || age >= SPARK_LIFETIME) return 0;
  if (age < FLASH_RISE) return age / FLASH_RISE;
  return Math.exp(-(age - FLASH_RISE) / FLASH_DECAY);
}

export class SparkPool {
  readonly capacity: number;
  /** xyz per spark (GPU position buffer). */
  readonly positions: Float32Array;
  /** Seconds since birth per spark; ≥ SPARK_LIFETIME means dead. */
  readonly ages: Float32Array;
  /** Per-spark brightness, written by update() (GPU attribute). */
  readonly brightness: Float32Array;
  private readonly velocities: Float32Array;
  private next = 0;
  /** Fractional spawns carried between frames, per emitter key. */
  private readonly carry = new Map<string, number>();

  constructor(capacity: number) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.velocities = new Float32Array(capacity * 3);
    this.ages = new Float32Array(capacity).fill(SPARK_LIFETIME);
    this.brightness = new Float32Array(capacity);
  }

  /** Stir one spark at (x, y, z), drifting at (vx, vy, vz). */
  spawn(x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.positions.set([x, y, z], i * 3);
    this.velocities.set([vx, vy, vz], i * 3);
    this.ages[i] = 0;
  }

  /**
   * How many sparks an emitter should spawn this frame at `rate` per
   * second, carrying the fraction so low rates still emit at the right
   * average instead of rounding to zero every frame.
   */
  quota(key: string, rate: number, dt: number): number {
    const want = (this.carry.get(key) ?? 0) + Math.max(0, rate) * dt;
    const n = Math.floor(want);
    this.carry.set(key, want - n);
    return n;
  }

  /** Age, move and re-brighten every spark. Drift slows as the water
   *  the stir set moving settles. */
  update(dt: number): void {
    const drag = Math.exp(-dt * 1.5);
    for (let i = 0; i < this.capacity; i++) {
      if (this.ages[i] >= SPARK_LIFETIME) {
        this.brightness[i] = 0;
        continue;
      }
      this.ages[i] += dt;
      const p = i * 3;
      for (let k = 0; k < 3; k++) {
        this.positions[p + k] += this.velocities[p + k] * dt;
        this.velocities[p + k] *= drag;
      }
      this.brightness[i] = flashBrightness(this.ages[i]);
    }
  }

  /** Sparks still glowing. */
  get alive(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.ages[i] < SPARK_LIFETIME) n++;
    return n;
  }

  clear(): void {
    this.ages.fill(SPARK_LIFETIME);
    this.brightness.fill(0);
    this.carry.clear();
  }
}

/** The scene's one pool, shared by every emitter. */
export const wakeSparks = new SparkPool(700);
