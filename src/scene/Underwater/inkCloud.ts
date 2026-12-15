import * as THREE from 'three';
import { getRoundSprite } from './roundSprite';

/**
 * inkCloud — clouds of cephalopod ink in the water (the octopus's, the
 * giant squid's): a ring buffer of puffs that drift, slow, swell and thin
 * out, drawn as fogged sepia-black points sized in world units.
 */

/** A ring buffer of ink puffs: they drift, slow, swell and thin out.
 *  `life` is each puff's lifetime, `scale` its size and speed. */
export class InkPool {
  readonly geometry = new THREE.BufferGeometry();
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private next = 0;

  constructor(
    readonly size: number,
    private readonly life = 9,
    private readonly scale = 1,
  ) {
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(size * 3), 3),
    );
    this.geometry.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(new Float32Array(size), 1),
    );
    this.geometry.setAttribute(
      'aSize',
      new THREE.BufferAttribute(new Float32Array(size), 1),
    );
    this.vel = new Float32Array(size * 3);
    this.age = new Float32Array(size).fill(life);
  }

  spawn(at: [number, number, number], r: () => number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.size;
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const k = this.scale;
    pos.setXYZ(
      i,
      at[0] + (r() - 0.5) * 0.3 * k,
      at[1] + 0.3 + (r() - 0.5) * 0.3 * k,
      at[2] + (r() - 0.5) * 0.3 * k,
    );
    const a = r() * Math.PI * 2;
    const sp = (0.3 + r() * 1.1) * k;
    this.vel.set([Math.cos(a) * sp, (r() - 0.3) * 0.6, Math.sin(a) * sp], i * 3);
    this.age[i] = 0;
  }

  step(dt: number): void {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const alpha = this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const size = this.geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const drag = Math.exp(-dt * 1.6);
    for (let i = 0; i < this.size; i++) {
      if (this.age[i] >= this.life) {
        alpha.setX(i, 0);
        continue;
      }
      this.age[i] += dt;
      const k = this.age[i] / this.life;
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 1] *= drag;
      this.vel[i * 3 + 2] *= drag;
      pos.setXYZ(
        i,
        pos.getX(i) + this.vel[i * 3] * dt,
        pos.getY(i) + this.vel[i * 3 + 1] * dt + dt * 0.05, // ink is a touch buoyant
        pos.getZ(i) + this.vel[i * 3 + 2] * dt,
      );
      // Puffs swell as they spread and thin to nothing
      size.setX(i, (0.35 + 2.2 * Math.sqrt(k)) * this.scale);
      alpha.setX(i, 0.55 * Math.min(k / 0.05, 1) * (1 - k) ** 1.5);
    }
    pos.needsUpdate = true;
    alpha.needsUpdate = true;
    size.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

export function createInkMaterial(): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute float aSize;
      uniform float uScale;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aSize * uScale / -mvPosition.z;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (a < 0.01) discard;
        // Sepia-black ink
        gl_FragColor = vec4(0.05, 0.03, 0.025, a);
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uScale: { value: 400 }, uMap: { value: null } },
    ]),
  });
  material.uniforms.uMap.value = getRoundSprite();
  return material;
}
