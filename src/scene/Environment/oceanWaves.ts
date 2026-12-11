/**
 * oceanWaves — the sea state, defined once for GPU and CPU.
 *
 * A sum of Gerstner (trochoidal) waves: each surface point moves in a
 * vertical circle, so crests sharpen and troughs flatten like real swell
 * instead of the symmetric bumps of plain sines. Two consumers share it:
 *   - WAVES_GLSL: the ocean vertex shader displaces its grid and derives
 *     per-vertex normals from it
 *   - waveHeight(): the JS mirror the vessel samples to heave, pitch, and
 *     roll on the same water the viewer sees
 *
 * The two implementations must stay formula-identical; tests guard the
 * shared constants and the physics (deep-water dispersion ω² = g·k).
 *
 * WAVES is the reference (moderate) sea. The live sea state scales it at
 * runtime — see setSeaAmplitude — through module state on the JS side and
 * two uniforms on the GPU side, so every consumer stays on the same water.
 */

export interface WaveSpec {
  /** Travel direction in world XZ (normalised on use). */
  direction: [number, number];
  /** Crest-to-crest distance, world units (≈ metres). */
  wavelength: number;
  /** Crest height above mean level. */
  amplitude: number;
  /** 0 = sine-like, 1 = sharpest crest before the surface would loop. */
  sharpness: number;
  phase: number;
}

/** Moderate sea: a long swell with shorter wind waves riding on it. */
export const WAVES: WaveSpec[] = [
  { direction: [0.8, 0.6], wavelength: 80, amplitude: 0.55, sharpness: 0.55, phase: 0.0 },
  { direction: [0.3, 1.0], wavelength: 45, amplitude: 0.3, sharpness: 0.6, phase: 1.7 },
  { direction: [-0.6, 0.8], wavelength: 22, amplitude: 0.14, sharpness: 0.7, phase: 3.1 },
  { direction: [1.0, -0.2], wavelength: 12, amplitude: 0.07, sharpness: 0.7, phase: 4.6 },
];

export const GRAVITY = 9.8;

/**
 * Shading gain on the swell's horizontal normal. True slopes of this gentle
 * sea are 2–3°, too small to read in reflections (from above) or in the
 * Snell's window rim (from below); both surfaces exaggerate them equally so
 * the swell looks the same from either side. Geometry and the vessel's
 * motion use the true, unscaled waves.
 */
export const SWELL_NORMAL_GAIN = 3.0;

/** Peak displacement above (or below) mean sea level, reference sea. */
export const MAX_WAVE_HEIGHT = WAVES.reduce((sum, w) => sum + w.amplitude, 0);

interface DerivedWave {
  dx: number;
  dz: number;
  k: number; // wavenumber 2π/λ
  omega: number; // angular frequency, deep-water dispersion √(g·k)
  q: number; // horizontal (Gerstner) displacement factor
  a: number;
  phase: number;
}

export const DERIVED_WAVES: DerivedWave[] = WAVES.map((w) => {
  const len = Math.hypot(w.direction[0], w.direction[1]);
  const k = (2 * Math.PI) / w.wavelength;
  return {
    dx: w.direction[0] / len,
    dz: w.direction[1] / len,
    k,
    omega: Math.sqrt(GRAVITY * k),
    // Spread the sharpness budget across waves: Σ q·k·a ≤ 1 keeps the
    // surface from folding over itself
    q: w.sharpness / (k * w.amplitude * WAVES.length),
    a: w.amplitude,
    phase: w.phase,
  };
});

/**
 * Live sea state. Heights scale freely, but the Gerstner horizontal motion
 * ("chop") cannot: Σ q·k·a beyond 1 folds the surface through itself, and
 * the reference sea already spends ~0.64 of it. Chop therefore follows the
 * amplitude only up to MAX_STEEPNESS; past that, rougher seas get taller
 * waves with crests pinched right to the edge — which is also what makes
 * whitecaps spread.
 */
export interface SeaScales {
  amplitude: number;
  chop: number;
}

const MAX_STEEPNESS = 0.95;
/** Σ q·k·a of the reference sea. */
export const REFERENCE_STEEPNESS = DERIVED_WAVES.reduce((s, w) => s + w.q * w.k * w.a, 0);

export function seaScalesFor(amplitude: number): SeaScales {
  return { amplitude, chop: Math.min(amplitude, MAX_STEEPNESS / REFERENCE_STEEPNESS) };
}

const sea: SeaScales = { amplitude: 1, chop: 1 };

/** Sets the live sea state as a multiple of the reference sea's heights. */
export function setSeaAmplitude(amplitude: number): void {
  Object.assign(sea, seaScalesFor(amplitude));
}

export function getSeaScales(): Readonly<SeaScales> {
  return sea;
}

/** Uniforms carrying the live sea state into WAVES_GLSL. */
export function createWaveUniforms() {
  return { uWaveAmp: { value: 1 }, uWaveChop: { value: 1 } };
}

export function writeWaveUniforms(u: ReturnType<typeof createWaveUniforms>): void {
  u.uWaveAmp.value = sea.amplitude;
  u.uWaveChop.value = sea.chop;
}

/**
 * Surface height above mean level at world (x, z), time t. Evaluates the
 * vertical component at the rest position — exact for the vertex, and a
 * close approximation of the displaced surface for these gentle slopes.
 */
export function waveHeight(x: number, z: number, t: number): number {
  let h = 0;
  for (const w of DERIVED_WAVES) {
    h += w.a * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * t + w.phase);
  }
  return h * sea.amplitude;
}

/**
 * Surface curvature ∇²h at (x, z), time t. Positive where the surface is
 * concave from above (troughs) — a converging lens that focuses sunlight
 * into the bright bands of underwater god rays; negative under crests,
 * which spread it. Short waves dominate (each term scales with k²).
 */
export function waveCurvature(x: number, z: number, t: number): number {
  let c = 0;
  for (const w of DERIVED_WAVES) {
    c -= w.k * w.k * w.a * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * t + w.phase);
  }
  return c * sea.amplitude;
}

/**
 * Jacobian determinant of the Gerstner horizontal displacement at rest
 * point (x, z): how much a patch of surface is stretched (> 1) or pinched
 * (< 1). Crests pinch, and where they pinch hardest the wave is close to
 * breaking — that is where whitecaps form. Never ≤ 0 while Σ q·k·a ≤ 1
 * (the surface would fold through itself).
 */
export function waveJacobian(x: number, z: number, t: number): number {
  let jxx = 0;
  let jzz = 0;
  let jxz = 0;
  for (const w of DERIVED_WAVES) {
    const s =
      sea.chop * w.q * w.a * w.k * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * t + w.phase);
    jxx -= s * w.dx * w.dx;
    jzz -= s * w.dz * w.dz;
    jxz -= s * w.dx * w.dz;
  }
  return (1 + jxx) * (1 + jzz) - jxz * jxz;
}

/**
 * Whitecap thresholds on the Jacobian: foam begins where crests pinch below
 * ONSET (≈ the most compressed 2% of this sea) and is solid by FULL. Real
 * moderate seas (Beaufort 4) show ~1–2% whitecap coverage; noise breakup in
 * the shader thins the band further.
 */
export const WHITECAP_ONSET = 0.6;
export const WHITECAP_FULL = 0.53;

/** Peak |∇²h| of the reference sea — normalises curvature into focusing. */
export const MAX_WAVE_CURVATURE = DERIVED_WAVES.reduce((s, w) => s + w.k * w.k * w.a, 0);

const f = (n: number) => n.toFixed(6);

/**
 * GLSL: `vec3 gerstnerDisplace(vec2 xz, float t, out vec3 normal)` returns
 * the displacement of the rest point (x, 0, z) and its surface normal.
 * Generated from DERIVED_WAVES (unrolled — no uniform arrays needed); the
 * live sea state arrives as uWaveAmp / uWaveChop (createWaveUniforms).
 */
export const WAVES_GLSL = /* glsl */ `
  uniform float uWaveAmp;
  uniform float uWaveChop;

  vec3 gerstnerDisplace(vec2 xz, float t, out vec3 normal) {
    vec3 d = vec3(0.0);
    vec3 n = vec3(0.0, 1.0, 0.0);
    float theta;
${DERIVED_WAVES.map(
  (w) => `
    theta = ${f(w.k)} * dot(vec2(${f(w.dx)}, ${f(w.dz)}), xz) - ${f(w.omega)} * t + ${f(w.phase)};
    d.x += uWaveChop * ${f(w.q * w.a * w.dx)} * cos(theta);
    d.z += uWaveChop * ${f(w.q * w.a * w.dz)} * cos(theta);
    d.y += uWaveAmp * ${f(w.a)} * sin(theta);
    n.x -= uWaveAmp * ${f(w.dx * w.k * w.a)} * cos(theta);
    n.z -= uWaveAmp * ${f(w.dz * w.k * w.a)} * cos(theta);
    n.y -= uWaveChop * ${f(w.q * w.k * w.a)} * sin(theta);`,
).join('')}
    normal = normalize(n);
    return d;
  }

  // Jacobian of the horizontal displacement at rest point xz (see
  // waveJacobian in oceanWaves.ts): < 1 where crests pinch
  float gerstnerJacobian(vec2 xz, float t) {
    float jxx = 0.0;
    float jzz = 0.0;
    float jxz = 0.0;
    float s;
${DERIVED_WAVES.map(
  (w) => `
    s = uWaveChop * ${f(w.q * w.a * w.k)} * sin(${f(w.k)} * dot(vec2(${f(w.dx)}, ${f(w.dz)}), xz) - ${f(w.omega)} * t + ${f(w.phase)});
    jxx -= s * ${f(w.dx * w.dx)};
    jzz -= s * ${f(w.dz * w.dz)};
    jxz -= s * ${f(w.dx * w.dz)};`,
).join('')}
    return (1.0 + jxx) * (1.0 + jzz) - jxz * jxz;
  }

  // Surface curvature ∇²h at rest point xz (see waveCurvature): positive
  // under troughs, which focus sunlight
  float gerstnerCurvature(vec2 xz, float t) {
    float c = 0.0;
${DERIVED_WAVES.map(
  (w) =>
    `    c -= ${f(w.k * w.k * w.a)} * sin(${f(w.k)} * dot(vec2(${f(w.dx)}, ${f(w.dz)}), xz) - ${f(w.omega)} * t + ${f(w.phase)});`,
).join('\n')}
    return c * uWaveAmp;
  }
`;
