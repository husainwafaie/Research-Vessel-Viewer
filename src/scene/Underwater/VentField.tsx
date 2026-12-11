import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '@lib/random';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { FLOOR_Y, terrainHeight } from './seafloorHeight';
import {
  SEAFLOOR_LIGHT_GLSL,
  litLikeSeafloor,
  seafloorLightUniforms,
} from './seafloorLight';
import {
  BUBBLE_LIFE,
  MOUND_HEIGHT,
  ORIFICES,
  PLUME_LIFE,
  VENT_X,
  VENT_Z,
  bubbleAt,
  bubbleFade,
  cycleAge,
  plumeDensity,
  plumeHeightAt,
  plumeParcelAt,
  plumeRadius,
} from './ventPlume';

/**
 * VentField — the shallow hydrothermal vent on the seafloor (physics in
 * ventPlume.ts).
 *
 * A knobbly mineral mound, rust-brown with pale sulphur crust near its
 * vents, sits in a ragged ring of white-and-yellow bacterial mat (painted
 * by the sand shader: VENT_MAT_GLSL). Over it a hazy plume of warm, mineral-laden water
 * climbs, widens and leans downstream, and gas bubbles stream up in
 * wobbling threads. Mound and mat take the seafloor's light (caustics,
 * the ROV's lamps); the plume is shaded like the silt clouds, the bubbles
 * as bright little shells. Per frame the CPU only evaluates the pure
 * particle timelines.
 */

const bedAt = (x: number, z: number) => FLOOR_Y + terrainHeight(x, z);
const BED_Y = bedAt(VENT_X, VENT_Z);
const PLUME_COUNT = 240;
const BUBBLES_PER_ORIFICE = 70;

/** Patch a standard material to sit in the seafloor's light. */
function seafloorLit(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seafloorLightUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vFloorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = litLikeSeafloor(shader.fragmentShader);
  };
  return material;
}

function moundGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(0x5e17);
  // Squat, uneven cone, sunk a little into the sand
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    profile.push(
      new THREE.Vector2(
        Math.max(0.05, 1.9 * Math.pow(1 - u, 1.15) + 0.22),
        -0.5 + u * (MOUND_HEIGHT + 0.5),
      ),
    );
  }
  const g = new THREE.LatheGeometry(profile, 28);
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const rust = new THREE.Color('#5c4230');
  const crust = new THREE.Color('#d9cf9a');
  const c = new THREE.Color();
  const bumps = Array.from({ length: 9 }, () => [
    rand() * Math.PI * 2,
    rand() * 0.9,
    0.3 + rand() * 0.4,
  ]);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    // Knobbly: a few lumps and a ripple of finer relief, pushed outward
    let k = 1 + 0.08 * Math.sin(a * 5 + y * 3) + 0.05 * Math.sin(a * 11 - y * 7);
    for (const [ba, by, bs] of bumps) {
      const d = Math.hypot(Math.sin((a - ba) / 2) * 2, (y - by) / bs);
      k += 0.25 * Math.exp(-d * d * 4);
    }
    pos.setXYZ(i, x * k, y, z * k);
    // Pale crust toward the top, where the fluid vents
    const h = THREE.MathUtils.smoothstep(y, 0.5, MOUND_HEIGHT);
    c.copy(rust).lerp(crust, h * (0.6 + 0.4 * Math.sin(a * 7) ** 2));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  g.deleteAttribute('uv');

  // Chimneys under the side gas orifices, so their streams leave the crust
  // rather than open water; the central orifice vents from the summit
  const parts: THREE.BufferGeometry[] = [g];
  const top = MOUND_HEIGHT - 0.3;
  for (const [ox, oz] of ORIFICES.slice(1)) {
    const chimney = new THREE.CylinderGeometry(0.13, 0.34, top + 0.5, 7, 3).translate(
      ox,
      (top - 0.5) / 2,
      oz,
    );
    chimney.deleteAttribute('uv');
    const n = chimney.getAttribute('position').count;
    const cc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = chimney.getAttribute('position').getY(i);
      c.copy(rust).lerp(crust, THREE.MathUtils.smoothstep(y, top - 0.6, top));
      cc.set([c.r, c.g, c.b], i * 3);
    }
    chimney.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    parts.push(chimney);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.translate(VENT_X, BED_Y, VENT_Z);
  return merged;
}

const POINT_VERT = /* glsl */ `
  #include <fog_pars_vertex>
  uniform float uPixelScale;
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  varying vec3 vWorldPos;
  void main() {
    vAlpha = aAlpha;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_PointSize = aAlpha > 0.0 ? min(2.0 * aSize * uPixelScale / -mvPosition.z, 384.0) : 0.0;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const PLUME_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying float vAlpha;
  varying vec3 vWorldPos;
  ${SEAFLOOR_LIGHT_GLSL}
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float alpha = vAlpha * 0.055 * pow(1.0 - r, 1.8);
    // Warm water hazed with precipitated minerals: a pale, even scatterer
    vec3 haze = vec3(0.8, 0.82, 0.8);
    vec3 light = fogColor * 2.2 + uFloorSun * 0.8
      + seafloorLampLight(normalize(uLampPos - vWorldPos), vWorldPos) * 1.5;
    gl_FragColor = vec4(haze * light, alpha);
    #include <fog_fragment>
  }
`;

const BUBBLE_FRAG = /* glsl */ `
  uniform float fogDensity;
  uniform vec3 uFloorSun;
  varying float vAlpha;
  varying vec3 vWorldPos;
  varying float vFogDepth;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float r = length(q) * 2.0;
    if (r > 1.0) discard;
    // A gas shell: bright rim and a catch-light up top, clear inside
    float rim = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r));
    float glint = exp(-dot(q - vec2(-0.12, -0.14), q - vec2(-0.12, -0.14)) * 160.0);
    vec3 col = (vec3(0.55, 0.75, 0.9) * rim * 0.7 + vec3(1.0) * glint * 0.9) * (0.35 + uFloorSun * 1.5);
    // Additive: fogged by visibility, never toward the fog colour
    float visibility = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(min(col, vec3(1.2)) * vAlpha * visibility, 1.0);
  }
`;

interface Particles {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  sizes: Float32Array;
  alphas: Float32Array;
}

function particles(count: number): Particles {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    'aSize',
    new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    'aAlpha',
    new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage),
  );
  return { geometry, positions, sizes, alphas };
}

function flush(p: Particles): void {
  for (const name of ['position', 'aSize', 'aAlpha'])
    p.geometry.getAttribute(name).needsUpdate = true;
}

export function VentField() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  const quality = useUIStore((s) => s.quality);
  const plumeCount = quality === 'low' ? PLUME_COUNT / 2 : PLUME_COUNT;

  const mound = useMemo(() => moundGeometry(), []);
  const moundMaterial = useMemo(
    () =>
      seafloorLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })),
    [],
  );

  const plume = useMemo(() => particles(plumeCount), [plumeCount]);
  const bubbles = useMemo(() => particles(ORIFICES.length * BUBBLES_PER_ORIFICE), []);
  // Fixed per-parcel place in the cross-section, and per-bubble wobble phase
  const seeds = useMemo(() => {
    const rand = mulberry32(0x9147);
    return {
      angle: Float32Array.from({ length: PLUME_COUNT }, () => rand() * Math.PI * 2),
      radial: Float32Array.from({ length: PLUME_COUNT }, () => Math.sqrt(rand())),
      size: Float32Array.from({ length: PLUME_COUNT }, () => 0.7 + rand() * 0.6),
      phase: Float32Array.from(
        { length: ORIFICES.length * BUBBLES_PER_ORIFICE },
        () => rand() * Math.PI * 2,
      ),
      bubbleSize: Float32Array.from(
        { length: ORIFICES.length * BUBBLES_PER_ORIFICE },
        () => 0.04 + rand() * 0.05,
      ),
    };
  }, []);

  const plumeUniforms = useMemo(
    () => ({
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...seafloorLightUniforms,
      uPixelScale: { value: 600 },
    }),
    [],
  );
  const bubbleUniforms = useMemo(
    () => ({
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uFloorSun: seafloorLightUniforms.uFloorSun,
      uPixelScale: plumeUniforms.uPixelScale,
    }),
    [plumeUniforms],
  );

  useEffect(
    () => () => {
      mound.dispose();
      moundMaterial.dispose();
    },
    [mound, moundMaterial],
  );
  useEffect(() => () => plume.geometry.dispose(), [plume]);
  useEffect(() => () => bubbles.geometry.dispose(), [bubbles]);

  useFrame(({ clock, camera, size, gl }) => {
    if (!isUnderwater) return;
    const t = clock.getElapsedTime();

    for (let i = 0; i < plumeCount; i++) {
      const age = cycleAge(i, plumeCount, PLUME_LIFE, t);
      const [x, y, z] = plumeParcelAt(age, seeds.angle[i], seeds.radial[i]);
      plume.positions.set([x, y, z], i * 3);
      // Parcels swell with the plume as it entrains ambient water
      plume.sizes[i] = seeds.size[i] * (0.4 + plumeRadius(plumeHeightAt(age)) * 0.9);
      plume.alphas[i] = plumeDensity(age);
    }
    flush(plume);

    for (let o = 0; o < ORIFICES.length; o++) {
      for (let j = 0; j < BUBBLES_PER_ORIFICE; j++) {
        const i = o * BUBBLES_PER_ORIFICE + j;
        const age = cycleAge(j, BUBBLES_PER_ORIFICE, BUBBLE_LIFE, t + o * 0.37);
        const [x, y, z] = bubbleAt(o, age, seeds.phase[i]);
        bubbles.positions.set([x, y, z], i * 3);
        bubbles.sizes[i] = seeds.bubbleSize[i];
        bubbles.alphas[i] = bubbleFade(age);
      }
    }
    flush(bubbles);

    const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
    plumeUniforms.uPixelScale.value =
      (size.height * gl.getPixelRatio()) /
      (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  });

  if (!isUnderwater) return null;

  return (
    <>
      <mesh geometry={mound} material={moundMaterial} />
      {/* Particles move with their timelines — no meaningful bounds */}
      <points geometry={plume.geometry} frustumCulled={false}>
        <shaderMaterial
          vertexShader={POINT_VERT}
          fragmentShader={PLUME_FRAG}
          uniforms={plumeUniforms}
          fog
          transparent
          depthWrite={false}
        />
      </points>
      <points geometry={bubbles.geometry} frustumCulled={false}>
        <shaderMaterial
          vertexShader={POINT_VERT}
          fragmentShader={BUBBLE_FRAG}
          uniforms={bubbleUniforms}
          fog
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </>
  );
}
