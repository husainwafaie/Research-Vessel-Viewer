import * as THREE from 'three';
import { getRoundSprite } from '@scene/Underwater/roundSprite';

/**
 * sprayMaterial — fogged, fading droplet puffs for any spray thrown off the
 * sea (the hull's slamming spray, a dolphin's splash).
 *
 * Points with a per-droplet `aAlpha` attribute, sized in world units with
 * perspective as PointsMaterial does: set `uScale` to half the drawing
 * buffer height each frame (`updateSprayScale`).
 */

const VERT = /* glsl */ `
  attribute float aAlpha;
  uniform float uSize;
  uniform float uScale;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = uSize * uScale / -mvPosition.z;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.9, 0.94, 0.96), a);
    #include <fog_fragment>
  }
`;

/** A spray material whose droplets are `size` world units across. */
export function createSprayMaterial(size: number): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uSize: { value: size }, uScale: { value: 400 }, uMap: { value: null } },
    ]),
  });
  // After merge, which would clone the shared sprite into a texture of its own
  material.uniforms.uMap.value = getRoundSprite();
  return material;
}

/** Perspective point size, as PointsMaterial does: half the buffer height. */
export function updateSprayScale(material: THREE.ShaderMaterial, canvas: HTMLCanvasElement): void {
  material.uniforms.uScale.value = canvas.height / 2;
}

/**
 * A fixed ring-buffer pool of ballistic droplets: no allocation per frame,
 * oldest droplet recycled first. A droplet dies when its life runs out or
 * it falls back below the surface.
 */
export class SprayPool {
  readonly geometry = new THREE.BufferGeometry();
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private next = 0;

  constructor(readonly size: number) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(size * 3), 3));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(size), 1));
    this.vel = new Float32Array(size * 3);
    this.age = new Float32Array(size);
    this.life = new Float32Array(size).fill(1);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const k = this.next;
    this.next = (this.next + 1) % this.size;
    const p = this.geometry.getAttribute('position').array as Float32Array;
    p[k * 3] = x;
    p[k * 3 + 1] = y;
    p[k * 3 + 2] = z;
    this.vel[k * 3] = vx;
    this.vel[k * 3 + 1] = vy;
    this.vel[k * 3 + 2] = vz;
    this.age[k] = 0;
    this.life[k] = life;
  }

  /** Integrate, fade to `peakAlpha × remaining life`, and drop droplets
   *  that fall below `surfaceAt(x, z)`. */
  step(dt: number, gravity: number, peakAlpha: number, surfaceAt: (x: number, z: number) => number): void {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const alpha = this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const p = pos.array as Float32Array;
    const a = alpha.array as Float32Array;
    const { vel, age, life } = this;
    for (let k = 0; k < this.size; k++) {
      if (age[k] >= life[k]) {
        a[k] = 0;
        continue;
      }
      age[k] += dt;
      vel[k * 3 + 1] -= gravity * dt;
      p[k * 3] += vel[k * 3] * dt;
      p[k * 3 + 1] += vel[k * 3 + 1] * dt;
      p[k * 3 + 2] += vel[k * 3 + 2] * dt;
      if (vel[k * 3 + 1] < 0 && p[k * 3 + 1] < surfaceAt(p[k * 3], p[k * 3 + 2])) {
        age[k] = life[k];
      }
      a[k] = age[k] >= life[k] ? 0 : peakAlpha * (1 - age[k] / life[k]);
    }
    pos.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
