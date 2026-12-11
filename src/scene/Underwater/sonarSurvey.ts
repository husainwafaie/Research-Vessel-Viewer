import type { CameraTarget } from '@domain/types';
import { FLOOR_Y, TERRAIN_MAX } from './seafloorHeight';
import { DEPTH_SCALE } from './depthScale';

/**
 * sonarSurvey — timeline and geometry of a multibeam survey line, shared by
 * the swath painted on the seafloor and the acoustic fan in the water.
 *
 * A multibeam echo sounder fires a fan of beams across the track, from a
 * transducer flush with the keel; each ping measures depth along a thin
 * strip of seafloor, and successive pings stack into a swath. Here the fan
 * sweeps from ahead of the bow (−Z) to astern, as if the vessel had run the
 * line, painting a depth-coloured swath behind it that holds, then fades.
 *
 * Everything is a pure function of seconds since the survey started, so the
 * floor and the fan agree frame-exactly and a recorded clip is repeatable.
 */

/** Transducer: flush with the keel, amidships (world units). */
export const SONAR_ORIGIN = { x: 0, y: -4.5, z: -6 } as const;

/** Where a survey flies the camera: level with mid-water beside the hull,
 *  keel above, swath below, the line running toward the bow. Other scenery
 *  (the jellyfish blooms) keeps out of this line of sight. */
export const SURVEY_CAMERA: CameraTarget = {
  position: [36, -22, 30],
  target: [0, -28, -14],
};

/** Fan half-angle either side of straight down: a 130° swath. */
export const SWATH_HALF_ANGLE = (65 * Math.PI) / 180;

/** Survey line along the track (world z), ahead of the bow to astern. */
export const LINE_START_Z = -110;
export const LINE_END_Z = 90;

/** Phases, in seconds. The camera flies down during LEAD_IN. */
export const LEAD_IN = 2.5;
export const SWEEP = 11;
export const HOLD = 9;
export const FADE = 3;
export const SURVEY_DURATION = LEAD_IN + SWEEP + HOLD + FADE;

/** Ping repetition: each pulse runs down the fan to the floor in PULSE_TRAVEL. */
export const PING_PERIOD = 0.45;
export const PULSE_TRAVEL = 0.3;

export interface SonarFrame {
  /** Survey running (fan in the water or swath still showing). */
  active: boolean;
  /** World z the fan is ensonifying; the swath runs LINE_START_Z → front. */
  front: number;
  /** Fan visible: pinging during the sweep only. */
  pinging: boolean;
  /** Swath opacity, 0…1 — full through the sweep and hold, then fading. */
  coverage: number;
  /** Pulse radius from the transducer as a fraction of the range to the
   *  floor (0…1), or −1 between pulses. */
  pulse: number;
  /** Echo brightness of the strip, 0…1: flashes as each pulse reaches the
   *  floor, decaying until the next. */
  echo: number;
}

const IDLE: SonarFrame = {
  active: false,
  front: LINE_START_Z,
  pinging: false,
  coverage: 0,
  pulse: -1,
  echo: 0,
};

const smooth = (x: number): number => x * x * (3 - 2 * x);

export function sonarFrameAt(elapsed: number): SonarFrame {
  if (!(elapsed >= 0) || elapsed >= SURVEY_DURATION) return IDLE;

  const sweepT = (elapsed - LEAD_IN) / SWEEP;
  if (sweepT < 0) return { ...IDLE, active: true };

  const pinging = sweepT < 1;
  // Constant ground speed, as a vessel running a line
  const front = LINE_START_Z + Math.min(sweepT, 1) * (LINE_END_Z - LINE_START_Z);

  const fadeT = (elapsed - LEAD_IN - SWEEP - HOLD) / FADE;
  const coverage = fadeT <= 0 ? 1 : 1 - smooth(Math.min(fadeT, 1));

  const sincePing = (elapsed - LEAD_IN) % PING_PERIOD;
  const pulse = pinging && sincePing < PULSE_TRAVEL ? sincePing / PULSE_TRAVEL : -1;
  const echo =
    pinging && sincePing >= PULSE_TRAVEL ? Math.exp(-(sincePing - PULSE_TRAVEL) * 12) : 0;

  return { active: true, front, pinging, coverage, pulse, echo };
}

export interface SurveyStatus {
  phase: string;
  /** Whole-survey progress, 0…1. */
  progress: number;
}

/** Human-readable phase of the survey, for the operation readout. */
export function surveyStatusAt(elapsed: number): SurveyStatus {
  const progress = Math.min(Math.max(elapsed / SURVEY_DURATION, 0), 1);
  if (elapsed < LEAD_IN) return { phase: 'Lowering to survey depth', progress };
  if (elapsed < LEAD_IN + SWEEP) {
    const line = Math.round(((elapsed - LEAD_IN) / SWEEP) * 100);
    return { phase: `Running line · ${line}%`, progress };
  }
  return { phase: 'Swath complete', progress };
}

/** Half-width of the swath across the track at a world height y. */
export function swathHalfWidth(y: number): number {
  return Math.max(0, SONAR_ORIGIN.y - y) * Math.tan(SWATH_HALF_ANGLE);
}

/** Slant range from the transducer to the deepest floor at the fan edge —
 *  the fan geometry's radius, so it always reaches the bottom. */
export const FAN_RANGE = (SONAR_ORIGIN.y - FLOOR_Y) / Math.cos(SWATH_HALF_ANGLE);

/**
 * GLSL: `vec4 sonarSwath(vec3 worldPos, vec3 worldNormal)` — the survey's
 * bathymetry paint at a seafloor point: rgb is the colour to show (linear,
 * self-lit like a chart), a its blend weight over the lit surface.
 *
 * Depth is coloured on a bathymetric ramp (deep indigo → cyan → green →
 * yellow on the crests), hillshaded from a fixed north-west light as charts
 * are, with a contour every metre of relief. The fan's current strip glows
 * on each ping.
 */
export const SONAR_GLSL = /* glsl */ `
  uniform float uSonarFront;    // world z of the ensonified strip
  uniform float uSonarCoverage; // swath opacity, 0 = no survey
  uniform float uSonarPing;     // 0…1 brightness of the latest ping's strip

  vec3 bathyRamp(float h) {
    vec3 c = mix(vec3(0.05, 0.03, 0.35), vec3(0.0, 0.35, 0.75), smoothstep(0.0, 0.3, h));
    c = mix(c, vec3(0.0, 0.7, 0.55), smoothstep(0.25, 0.55, h));
    c = mix(c, vec3(0.55, 0.8, 0.1), smoothstep(0.5, 0.78, h));
    return mix(c, vec3(1.0, 0.62, 0.08), smoothstep(0.75, 1.0, h));
  }

  vec4 sonarSwath(vec3 worldPos, vec3 worldNormal) {
    if (uSonarCoverage <= 0.0) return vec4(0.0);

    float halfWidth = max(${SONAR_ORIGIN.y.toFixed(2)} - worldPos.y, 0.0) * ${Math.tan(SWATH_HALF_ANGLE).toFixed(5)};
    float across = abs(worldPos.x - ${SONAR_ORIGIN.x.toFixed(2)});
    // Soft outer beams (lower SNR) and a crisp leading edge
    float inSwath = 1.0 - smoothstep(halfWidth * 0.88, halfWidth, across);
    float behind = step(${LINE_START_Z.toFixed(1)}, worldPos.z) * (1.0 - smoothstep(uSonarFront - 0.4, uSonarFront, worldPos.z));
    float mask = inSwath * behind;
    if (mask <= 0.0) return vec4(0.0);

    float h = clamp((worldPos.y - ${FLOOR_Y.toFixed(1)}) / ${TERRAIN_MAX.toFixed(2)}, 0.0, 1.0);
    vec3 shade = bathyRamp(h) * (0.35 + 0.65 * max(dot(worldNormal, normalize(vec3(-0.6, 1.2, -0.6))), 0.0));

    // A contour every metre of relief, anti-aliased by its screen width
    float level = worldPos.y * ${DEPTH_SCALE.toFixed(2)}; // metres
    float fw = max(fwidth(level), 1e-4);
    float contour = 1.0 - smoothstep(0.0, fw * 1.5, abs(fract(level + 0.5) - 0.5));
    shade = mix(shade, shade * 0.35, contour * 0.8);

    // The strip under the fan flashes as each ping returns
    float strip = exp(-abs(worldPos.z - uSonarFront) * 0.6);
    shade += vec3(0.25, 0.9, 1.0) * strip * (0.4 + 0.8 * uSonarPing) * inSwath;

    return vec4(shade * 0.9, mask * uSonarCoverage * 0.85);
  }
`;

/** One uniform set for every material that shows the swath. */
export const sonarUniforms = {
  uSonarFront: { value: LINE_START_Z },
  uSonarCoverage: { value: 0 },
  uSonarPing: { value: 0 },
};

export function writeSonarUniforms(frame: SonarFrame): void {
  sonarUniforms.uSonarFront.value = frame.front;
  sonarUniforms.uSonarCoverage.value = frame.coverage;
  sonarUniforms.uSonarPing.value = frame.echo;
}
