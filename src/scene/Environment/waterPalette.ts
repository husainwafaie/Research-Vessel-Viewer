import * as THREE from 'three';

/**
 * Just-below-the-surface water: fog tone and exp² density. Shared by the
 * dive (Atmosphere) and the waterline lens's submerged half, which must
 * look like the same water.
 */
export const SHALLOW_WATER_COLOR = new THREE.Color('#0e4a6e');
export const SHALLOW_WATER_DENSITY = 0.012;
