import { SUN_AZIMUTH_DEG } from '../Environment/sunConfig';

/**
 * rainbowBands — the colour of a rainbow, by angle from the antisolar
 * point (the point in the sky straight away from the sun).
 *
 * Sunlight refracted into a raindrop, reflected once off its back and
 * refracted out leaves at a minimum deviation that bunches the light at
 * ~42° from the antisolar point, red outermost (42.3°) and violet inside
 * (40.6°): the primary bow. Two reflections inside the drop give the
 * fainter secondary bow at ~51°, its colours reversed; inside the primary
 * the sky is lit a little brighter by the light that leaves at larger
 * deviations. Each colour is modelled as a gaussian band at its angle,
 * widened by the sun's half-degree disk.
 *
 * The scene's sun stands 50° up, and a bow sits 42° from a point as far
 * below the horizon as the sun is above it: at 50° the whole of it would
 * be below the sea. The bow is drawn for a sun BOW_SUN_ELEVATION_DEG up
 * (late afternoon) in the scene sun's azimuth, so it stands in the sky
 * opposite the sun, as a real one does.
 *
 * Pure, with a GLSL twin (BOW_GLSL) for the rain shader to draw it on the
 * curtain.
 */

export type Vec3 = [number, number, number];

export const BOW_SUN_ELEVATION_DEG = 30;

/** Unit vector from the eye toward the antisolar point. */
export function antisolarDirection(): Vec3 {
  const e = (BOW_SUN_ELEVATION_DEG * Math.PI) / 180;
  const a = (SUN_AZIMUTH_DEG * Math.PI) / 180;
  // Same convention as sunConfig (Spherical θ from +Z toward +X), reversed
  return [-Math.cos(e) * Math.sin(a), -Math.sin(e), -Math.cos(e) * Math.cos(a)];
}

/** Band centres (degrees from the antisolar point) and widths. */
export const PRIMARY = { red: 42.3, green: 41.5, blue: 40.7, width: 0.75, gain: 1 };
export const SECONDARY = { red: 50.4, green: 51.3, blue: 52.4, width: 1.1, gain: 0.42 };
/** Inside the primary the sky is brightened a little. */
export const INNER_GLOW = 0.1;

const band = (theta: number, at: number, width: number) => Math.exp(-(((theta - at) / width) ** 2));

/** Linear RGB added to the rain at `theta` degrees from the antisolar point. */
export function bowColour(theta: number): Vec3 {
  const p = PRIMARY;
  const s = SECONDARY;
  // Pale glow inside the primary, fading out toward the antisolar point
  const glow = INNER_GLOW * smooth(p.blue - 0.5, p.blue - 1.5, theta) * smooth(20, 34, theta);
  return [
    p.gain * band(theta, p.red, p.width) + s.gain * band(theta, s.red, s.width) + glow,
    p.gain * band(theta, p.green, p.width) + s.gain * band(theta, s.green, s.width) + glow,
    p.gain * band(theta, p.blue, p.width) + s.gain * band(theta, s.blue, s.width) + glow,
  ];
}

/** GLSL-style smoothstep, edges in either order. */
function smooth(e0: number, e1: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return u * u * (3 - 2 * u);
}

const f = (n: number) => n.toFixed(3);

/** `vec3 bowColour(float thetaDeg)`, the twin of bowColour. */
export const BOW_GLSL = /* glsl */ `
  float bowBand(float t, float at, float w) { float d = (t - at) / w; return exp(-d * d); }
  vec3 bowColour(float t) {
    float glow = ${f(INNER_GLOW)} * smoothstep(${f(PRIMARY.blue - 0.5)}, ${f(PRIMARY.blue - 1.5)}, t)
               * smoothstep(20.0, 34.0, t);
    return vec3(
      ${f(PRIMARY.gain)} * bowBand(t, ${f(PRIMARY.red)}, ${f(PRIMARY.width)}) + ${f(SECONDARY.gain)} * bowBand(t, ${f(SECONDARY.red)}, ${f(SECONDARY.width)}),
      ${f(PRIMARY.gain)} * bowBand(t, ${f(PRIMARY.green)}, ${f(PRIMARY.width)}) + ${f(SECONDARY.gain)} * bowBand(t, ${f(SECONDARY.green)}, ${f(SECONDARY.width)}),
      ${f(PRIMARY.gain)} * bowBand(t, ${f(PRIMARY.blue)}, ${f(PRIMARY.width)}) + ${f(SECONDARY.gain)} * bowBand(t, ${f(SECONDARY.blue)}, ${f(SECONDARY.width)})
    ) + glow;
  }
`;
