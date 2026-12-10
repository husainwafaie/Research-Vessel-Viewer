import * as THREE from 'three';

let sprite: THREE.CanvasTexture | null = null;

/**
 * Soft round point sprite, generated once and shared.
 *
 * PointsMaterial draws each point as a square; used as its `map`, this
 * white radial falloff turns particles into soft discs that take the
 * material's colour. Procedural like the rest of the scene (no image file),
 * and shared across particle systems, so it is never disposed — one 64²
 * texture for the page's lifetime.
 */
export function getRoundSprite(): THREE.CanvasTexture {
  if (sprite) return sprite;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for point sprite');

  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  sprite = new THREE.CanvasTexture(canvas);
  sprite.colorSpace = THREE.SRGBColorSpace;
  return sprite;
}
