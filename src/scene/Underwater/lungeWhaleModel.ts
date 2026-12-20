import * as THREE from 'three';
import { WHALE_LENGTH } from './whaleModel';

/**
 * lungeWhaleModel — the humpback of whaleModel.ts, able to feed.
 *
 * Same geometry (head toward −Z, back +Y); its own material, one per
 * whale so each strokes and gapes on its own:
 *
 *   uSwimTime / uStroke  the fluke stroke, its phase and strength
 *   uGape                0 shut … 1 agape: the lower jaw drops about a
 *                        hinge behind the eye, the band stretched open
 *                        between the jaws reads as the dark mouth with its
 *                        baleen, and the pleated throat balloons out
 *                        behind and under it, its grooves spread pale
 *
 * The throat grooves are drawn always (a humpback's ventral pleats run
 * from the chin to the navel), closing to fine lines when it is shut.
 */

const L = WHALE_LENGTH;
/** The jaw hinges here (model z, the head end at −L/2). */
const HINGE_Z = -L * 0.2;
const JAW_DROP = 0.5;
/** Throat pouch: from the chin back to here, ballooning this far. */
const POUCH_END = L * 0.08;
const POUCH = L * 0.11;

export interface LungeWhaleUniforms {
  [name: string]: THREE.IUniform;
  uSwimTime: { value: number };
  uStroke: { value: number };
  uGape: { value: number };
}

export function lungeWhaleUniforms(): LungeWhaleUniforms {
  return { uSwimTime: { value: 0 }, uStroke: { value: 1 }, uGape: { value: 0 } };
}

const f = (x: number) => x.toFixed(4);

export function lungeWhaleMaterial(uniforms: LungeWhaleUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSwimTime;
        uniform float uStroke;
        uniform float uGape;
        varying float vMouth;
        varying float vThroat;
        varying float vAround;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // How far down the side: 0 at and above the jawline, 1 well under
        float under = smoothstep(0.02, -0.16, position.y);
        float ahead = smoothstep(${f(HINGE_Z)}, ${f(HINGE_Z - 0.6)}, position.z);
        // Lower jaw: swung down about the hinge
        float a = uGape * ${f(JAW_DROP)} * under * ahead;
        float rz = position.z - ${f(HINGE_Z)};
        float ca = cos(a);
        float sa = sin(a);
        transformed.y = position.y * ca + rz * sa;
        transformed.z = -position.y * sa + rz * ca + ${f(HINGE_Z)};
        // Throat pouch: the pleated floor balloons out, most just behind
        // the jaw, and a little to the sides
        float along = clamp((position.z + ${f(L / 2)}) / ${f(POUCH_END + L / 2)}, 0.0, 1.0);
        float pouch = uGape * ${f(POUCH)} * sin(3.14159 * pow(along, 0.8)) * under;
        transformed.y -= pouch;
        transformed.x *= 1.0 + 0.35 * pouch / ${f(POUCH)} * step(0.0, -position.y);
        // The stretched band between the jaws is the open mouth
        vMouth = uGape * ahead * (1.0 - abs(under * 2.0 - 1.0));
        vThroat = under * step(position.z, ${f(POUCH_END)}) * (1.0 - smoothstep(${f(POUCH_END - 1.0)}, ${f(POUCH_END)}, position.z));
        vAround = atan(position.x, -position.y);
        // Fluke stroke: a vertical wave travelling tailward, growing from
        // nothing ahead of the fins to full at the flukes
        float stroke = clamp((position.z + ${f(L * 0.15)}) / ${f(L * 0.65)}, 0.0, 1.0);
        transformed.y += sin(uSwimTime * 1.55 - position.z * 0.9) * stroke * stroke * ${f(L * 0.07)} * uStroke;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uGape;
        varying float vMouth;
        varying float vThroat;
        varying float vAround;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Ventral pleats: grooves along the throat, spread pale and wide
        // as it balloons
        float groove = 0.5 + 0.5 * cos(vAround * 46.0);
        float width = mix(0.92, 0.6, uGape);
        float pleat = smoothstep(width, 1.0, groove) * vThroat;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, pleat);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.8, 0.8), vThroat * uGape * (1.0 - pleat) * 0.35);
        // The open mouth: dark, the baleen plates fringing it
        float baleen = 0.5 + 0.5 * sin(vAround * 140.0);
        vec3 mouth = mix(vec3(0.05, 0.035, 0.04), vec3(0.2, 0.17, 0.14), baleen * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, mouth, smoothstep(0.08, 0.3, vMouth));`,
      );
  };
  m.customProgramCacheKey = () => 'lunge-whale';
  return m;
}
