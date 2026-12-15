import * as THREE from 'three';
import { HULL_WATERPLANE } from '@scene/Vessel/hullWaterplane';
import type { VesselPose } from '@scene/Vessel/seaKeeping';
import { FLOOR_CLAMP_Y } from '@scene/Underwater/seafloorHeight';

/**
 * flyMotion — the free-flying camera's movement, pure and frame-rate
 * independent: look angles, eased velocity, speed steps, and keeping the
 * camera out of the ship and inside the world.
 *
 * Conventions: yaw 0 looks down −Z (three's camera default), positive yaw
 * turns left; pitch is elevation, positive up. Forward follows the full
 * look direction (fly, not walk); strafing stays level; up is world up.
 */

/** Radians of look per pixel dragged. */
export const LOOK_SPEED = 0.0032;
/** Pitch stops short of straight up/down so yaw never degenerates. */
export const MAX_PITCH = Math.PI / 2 - 0.05;

/** Metres per second at speed step 0, and the ratio between steps. */
export const BASE_SPEED = 10;
export const SPEED_RATIO = 1.35;
export const MIN_SPEED_STEP = -6;
export const MAX_SPEED_STEP = 8;

/**
 * Touch boost: touch screens have no wheel, so holding the thumbstick at
 * its rim builds speed instead — from 0 to 1 over BOOST_RAMP seconds,
 * multiplying speed by up to BOOST_MAX (geometrically, so each second
 * feels like the same step up). Easing off drops it back within a second.
 */
export const BOOST_MAX = 10;
export const BOOST_RAMP = 3;
/** Stick deflection (0..1) that counts as pushed to the rim. */
export const BOOST_DEFLECTION = 0.95;
/** Per second: how fast the boost falls away once the stick eases off. */
export const BOOST_DECAY = 5;

export function stepBoost(boost: number, deflection: number, dt: number): number {
  if (deflection >= BOOST_DEFLECTION) return Math.min(1, boost + dt / BOOST_RAMP);
  const next = boost * Math.exp(-BOOST_DECAY * dt);
  // Snap the last few percent of a metre per second away
  return next < 0.01 ? 0 : next;
}

export function boostFactor(boost: number): number {
  return Math.pow(BOOST_MAX, boost);
}

/** Per second: how fast velocity closes on the wished-for velocity. */
export const RESPONSE = 6;

/** World bounds: the seafloor clamp below, a ceiling, and a radius that
 *  keeps the view over the 2 km seafloor plane. */
export const MIN_Y = FLOOR_CLAMP_Y;
export const MAX_Y = 600;
export const MAX_RANGE = 900;

/** Distance the camera keeps from the ship's surfaces, metres. */
export const SHIP_MARGIN = 2;
/** Lowest point of the hull, ship-local metres. */
export const KEEL_Y = -4;
/** The radar nest and mast above the bridge, ship-local box. */
export const MAST_BOX = { minX: -3, maxX: 3, minZ: -7, maxZ: -1, top: 25.5 } as const;

/** Longest single move resolved against the ship, so a fast frame
 *  cannot carry the camera through the hull. */
const SUBSTEP = 0.5;

/** Top of the ship's superstructure at ship-local z (bow is −Z), not
 *  counting the mast: forecastle, bridge block, aft working deck. */
export function shipTop(z: number): number {
  if (z < -17) return 14.5;
  if (z < 9) return 19;
  return 13;
}

export function speedFor(step: number): number {
  return BASE_SPEED * Math.pow(SPEED_RATIO, step);
}

export function clampSpeedStep(step: number): number {
  return Math.min(MAX_SPEED_STEP, Math.max(MIN_SPEED_STEP, Math.round(step)));
}

export function clampPitch(pitch: number): number {
  return Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch));
}

/** Unit look direction for a yaw and pitch. */
export function lookDirection(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}

/** Yaw and pitch that look along `dir` (need not be unit length). */
export function anglesFrom(dir: THREE.Vector3): { yaw: number; pitch: number } {
  const len = dir.length() || 1;
  return {
    yaw: Math.atan2(-dir.x, -dir.z),
    pitch: clampPitch(Math.asin(Math.min(1, Math.max(-1, dir.y / len)))),
  };
}

export interface FlyInput {
  /** −1..1 each: back/forward, left/right, down/up. */
  forward: number;
  right: number;
  up: number;
}

/** World-space velocity the input asks for at `speed`. */
export function wishVelocity(
  input: FlyInput,
  yaw: number,
  pitch: number,
  speed: number,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const f = lookDirection(yaw, pitch);
  out.copy(f).multiplyScalar(input.forward);
  out.x += Math.cos(yaw) * input.right;
  out.z += -Math.sin(yaw) * input.right;
  out.y += input.up;
  // Diagonals are no faster than straight moves
  const len = out.length();
  if (len > 1) out.divideScalar(len);
  return out.multiplyScalar(speed);
}

/** Ease `velocity` toward `wish` over `dt` seconds (exact exponential,
 *  so the result does not depend on how the time is split into frames). */
export function easeVelocity(velocity: THREE.Vector3, wish: THREE.Vector3, dt: number): THREE.Vector3 {
  const k = 1 - Math.exp(-RESPONSE * dt);
  return velocity.lerp(wish, k);
}

const scratch = {
  q: new THREE.Quaternion(),
  qInv: new THREE.Quaternion(),
  euler: new THREE.Euler(),
  local: new THREE.Vector3(),
};

/** The ship's rotation for a pose, as VesselMotion applies it. */
function poseRotation(pose: VesselPose): THREE.Quaternion {
  scratch.euler.set(pose.pitch, 0, pose.roll);
  return scratch.q.setFromEuler(scratch.euler);
}

/**
 * Nearest point on the superellipse |x/A|^P + |z/B|^P = 1 from a point
 * inside it: Newton steps along the gradient, then a radial rescale to
 * land exactly on the outline. Pushing out along the surface normal,
 * rather than away from the centre, means flying into the side stops the
 * camera instead of sliding it along the hull.
 */
function sideExit(x0: number, z0: number, A: number, B: number, P: number): [number, number] {
  const f = (x: number, z: number) => Math.pow(Math.abs(x / A), P) + Math.pow(Math.abs(z / B), P);
  let x = x0;
  let z = z0;
  for (let i = 0; i < 4; i++) {
    const gx = (P * Math.sign(x) * Math.pow(Math.abs(x / A), P - 1)) / A;
    const gz = (P * Math.sign(z) * Math.pow(Math.abs(z / B), P - 1)) / B;
    const g2 = gx * gx + gz * gz;
    if (g2 < 1e-12) break;
    const k = (1 - f(x, z)) / g2;
    x += gx * k;
    z += gz * k;
  }
  // Near the centre the gradient vanishes and Newton stalls: fall back to
  // the ray from the centre, on which the value scales as r^P
  const v = f(x, z);
  if (v < 1e-9) {
    const v0 = f(x0, z0);
    if (v0 < 1e-9) return [Infinity, Infinity];
    const s = Math.pow(v0, -1 / P);
    return [x0 * s, z0 * s];
  }
  const s = Math.pow(v, -1 / P);
  return [x * s, z * s];
}

/** Push a ship-local point out of the hull and superstructure (with the
 *  margin) by the shortest way. Returns true if it moved. */
export function pushOutOfShipLocal(p: THREE.Vector3): boolean {
  let moved = false;
  const m = SHIP_MARGIN;
  const A = HULL_WATERPLANE.halfBeam + m;
  const B = HULL_WATERPLANE.halfLength + m;
  const P = HULL_WATERPLANE.exponent;
  const v = Math.pow(Math.abs(p.x / A), P) + Math.pow(Math.abs(p.z / B), P);
  const bottom = KEEL_Y - m;
  const top = shipTop(p.z) + m;
  if (v < 1 && p.y > bottom && p.y < top) {
    const up = top - p.y;
    const down = p.y - bottom;
    const exit = sideExit(p.x, p.z, A, B, P);
    const side = Math.hypot(exit[0] - p.x, exit[1] - p.z);
    if (side <= up && side <= down) {
      p.x = exit[0];
      p.z = exit[1];
    } else if (up <= down) {
      p.y = top;
    } else {
      p.y = bottom;
    }
    moved = true;
  }
  const b = MAST_BOX;
  if (
    p.x > b.minX - m && p.x < b.maxX + m &&
    p.z > b.minZ - m && p.z < b.maxZ + m &&
    p.y < b.top + m && p.y >= shipTop(p.z) + m - 1e-6
  ) {
    const exits: [number, () => void][] = [
      [p.x - (b.minX - m), () => { p.x = b.minX - m; }],
      [b.maxX + m - p.x, () => { p.x = b.maxX + m; }],
      [p.z - (b.minZ - m), () => { p.z = b.minZ - m; }],
      [b.maxZ + m - p.z, () => { p.z = b.maxZ + m; }],
      [b.top + m - p.y, () => { p.y = b.top + m; }],
    ];
    exits.sort((a, c) => a[0] - c[0]);
    exits[0][1]();
    moved = true;
  }
  return moved;
}

/** Push a world point out of the ship at its current pose. */
export function keepOutOfShip(p: THREE.Vector3, pose: VesselPose): THREE.Vector3 {
  const q = poseRotation(pose);
  scratch.qInv.copy(q).invert();
  const local = scratch.local.copy(p);
  local.y -= pose.heave;
  local.applyQuaternion(scratch.qInv);
  if (pushOutOfShipLocal(local)) {
    local.applyQuaternion(q);
    local.y += pose.heave;
    p.copy(local);
  }
  return p;
}

/** Hold a world point inside the world bounds. */
export function keepInWorld(p: THREE.Vector3): THREE.Vector3 {
  p.y = Math.min(MAX_Y, Math.max(MIN_Y, p.y));
  const r = Math.hypot(p.x, p.z);
  if (r > MAX_RANGE) {
    p.x *= MAX_RANGE / r;
    p.z *= MAX_RANGE / r;
  }
  return p;
}

/** Move `position` by `step`, in substeps short enough that the ship
 *  cannot be skipped through, and keep it clear of the ship and in bounds. */
export function moveCamera(position: THREE.Vector3, step: THREE.Vector3, pose: VesselPose): THREE.Vector3 {
  // At least one pass even standing still: the heaving ship can rise
  // into a camera that is not moving
  const n = Math.max(1, Math.ceil(step.length() / SUBSTEP));
  for (let i = 0; i < n; i++) {
    position.addScaledVector(step, 1 / n);
    keepOutOfShip(position, pose);
  }
  return keepInWorld(position);
}
