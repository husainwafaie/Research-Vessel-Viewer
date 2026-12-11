import * as THREE from 'three';
import { FOG_GRADIENT_STOPS } from './directionalFog';

/**
 * Just-below-the-surface water: fog tone and exp² density. Shared by the
 * dive (Atmosphere) and the waterline lens's submerged half, which must
 * look like the same water.
 */
export const SHALLOW_WATER_COLOR = new THREE.Color('#0e4a6e');
export const SHALLOW_WATER_DENSITY = 0.012;

/**
 * The underwater ambient light field, derived from the live fog colour:
 * light from straight overhead is 2^stops brighter than the horizontal fog
 * tone, from below 2^stops darker — the same gradient directionalFog paints.
 * WaterColumnLight feeds it to lit materials; the seafloor shader reads the
 * same numbers so sand and rocks sit in one light.
 */
export const DOWNWELLING_GAIN = 2 ** FOG_GRADIENT_STOPS;
export const UPWELLING_GAIN = 2 ** -FOG_GRADIENT_STOPS;
export const WATER_LIGHT_INTENSITY = 3;
