import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { waveHeight } from '@scene/Environment/oceanWaves';
import { getRoundSprite } from '@scene/Underwater/roundSprite';
import { vesselMotionAt } from './seaKeeping';
import { hullOutline, riseSpeedBetween, RISE_DT } from './hullWaterplane';

/**
 * HullSpray — droplets thrown up where the swell slams into the hull.
 *
 * The ship holds station, so it makes no bow wave of its own; spray comes
 * from the sea running into it. Emitters ring the waterplane outline, each
 * measuring how fast the water is climbing the plating (relative to the
 * heaving, pitching hull). Above a threshold it launches droplets — outward
 * and upward, faster for harder slams — which fly ballistically and die as
 * they fall back below the surface. Emission is driven entirely by the
 * shared wave field, so spray appears on the windward side, at the moments
 * the visible swell hits.
 *
 * World space, outside VesselMotion. A fixed ring-buffer pool: no
 * allocation per frame, oldest droplet recycled first. Hidden underwater.
 * Low render quality halves emitters and pool: every emitter samples the
 * wave field several times a frame, and every live droplet once more.
 */

const POOL = 700;
const EMITTERS = 56;
const THRESHOLD = 0.3; // m/s of rise before water breaks into spray
const RATE = 180; // droplets per second per emitter per m/s above threshold
const GRAVITY = 9.8;
const DROPLET_SIZE = 0.9; // world units — a puff of droplets, not one drop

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

export function HullSpray() {
  const quality = useUIStore((s) => s.quality);
  const scale = quality === 'low' ? 0.5 : 1;
  // key forces a clean remount when quality changes the buffer sizes
  return <SprayField key={quality} pool={POOL * scale} emitterCount={EMITTERS * scale} />;
}

function SprayField({ pool, emitterCount }: { pool: number; emitterCount: number }) {
  const pointsRef = useRef<THREE.Points>(null);
  const emitters = useMemo(() => hullOutline(emitterCount), [emitterCount]);

  const sim = useMemo(
    () => ({
      vel: new Float32Array(pool * 3),
      age: new Float32Array(pool),
      life: new Float32Array(pool).fill(1),
      credit: new Float32Array(emitterCount),
      next: 0,
    }),
    [pool, emitterCount],
  );

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pool * 3), 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(pool), 1));
    return g;
  }, [pool]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          { uSize: { value: DROPLET_SIZE }, uScale: { value: 400 }, uMap: { value: null } },
        ]),
      }),
    [],
  );

  useEffect(() => {
    material.uniforms.uMap.value = getRoundSprite();
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame(({ clock, gl }, rawDelta) => {
    const points = pointsRef.current;
    if (!points) return;
    const submerged = useSceneStore.getState().isSubmerged;
    points.visible = !submerged;
    if (submerged) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const alpha = geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const p = pos.array as Float32Array;
    const a = alpha.array as Float32Array;
    const { vel, age, life, credit } = sim;

    // Perspective point size, as PointsMaterial does: half the buffer height
    material.uniforms.uScale.value = gl.domElement.height / 2;

    // Spawn where the sea is climbing the hull fastest
    const before = vesselMotionAt(t - RISE_DT);
    const after = vesselMotionAt(t + RISE_DT);
    emitters.forEach((e, i) => {
      const rise = riseSpeedBetween(e.x, e.z, t, before, after);
      if (rise <= THRESHOLD) {
        credit[i] = 0;
        return;
      }
      credit[i] += RATE * (rise - THRESHOLD) * dt;
      // Even a modest slam throws water clear of the hull's flare
      const strength = Math.min(1, 0.45 + rise);
      while (credit[i] >= 1) {
        credit[i] -= 1;
        const k = sim.next;
        sim.next = (sim.next + 1) % pool;
        const jitter = (Math.random() - 0.5) * 1.2; // spread along the hull
        const x = e.x + e.nx * 0.4 - e.nz * jitter;
        const z = e.z + e.nz * 0.4 + e.nx * jitter;
        p[k * 3] = x;
        p[k * 3 + 1] = waveHeight(x, z, t);
        p[k * 3 + 2] = z;
        const out = (1.2 + Math.random() * 1.8) * strength;
        vel[k * 3] = e.nx * out + (Math.random() - 0.5) * 0.6;
        vel[k * 3 + 1] = (2.5 + Math.random() * 4.0) * strength;
        vel[k * 3 + 2] = e.nz * out + (Math.random() - 0.5) * 0.6;
        age[k] = 0;
        life[k] = 1.0 + Math.random() * 1.2;
      }
    });

    // Integrate and fade; a droplet dies when it falls back into the sea
    for (let k = 0; k < pool; k++) {
      if (age[k] >= life[k]) {
        a[k] = 0;
        continue;
      }
      age[k] += dt;
      vel[k * 3 + 1] -= GRAVITY * dt;
      p[k * 3] += vel[k * 3] * dt;
      p[k * 3 + 1] += vel[k * 3 + 1] * dt;
      p[k * 3 + 2] += vel[k * 3 + 2] * dt;
      if (vel[k * 3 + 1] < 0 && p[k * 3 + 1] < waveHeight(p[k * 3], p[k * 3 + 2], t)) {
        age[k] = life[k];
      }
      a[k] = age[k] >= life[k] ? 0 : 0.7 * (1 - age[k] / life[k]);
    }
    pos.needsUpdate = true;
    alpha.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />
  );
}
