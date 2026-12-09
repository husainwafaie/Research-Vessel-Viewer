import { useRef, useLayoutEffect } from 'react';
import { Sky } from '@react-three/drei';
import type { Sky as SkyImpl } from 'three-stdlib';
import * as THREE from 'three';
import { SUN_POSITION } from './sunConfig';

/**
 * Scale applied to the sky shader's output radiance.
 *
 * The Preetham sky model is calibrated for a sun near the horizon; with our
 * sun at 50° elevation it outputs radiance an order of magnitude above
 * display range, so ACES maps the whole sky to flat white no matter how the
 * scattering is tuned. Scaling the output brings it back into the range
 * where the Rayleigh blue survives tone mapping. Also affects the ocean,
 * whose planar reflection renders this sky.
 */
const SKY_EXPOSURE = 0.25;

const SKY_OUTPUT = 'gl_FragColor = vec4( retColor, 1.0 );';
const SKY_OUTPUT_PATCHED = `gl_FragColor = vec4( retColor * ${SKY_EXPOSURE.toFixed(3)}, 1.0 );`;

export function VesselSky() {
  const skyRef = useRef<SkyImpl>(null);

  // Layout effect, not effect: SkyEnvironment captures this sky into a cube
  // map in its own layout effect, and the patch must land before that
  // (children's layout effects run before their parent's)
  useLayoutEffect(() => {
    if (!skyRef.current) return;
    const mat = skyRef.current.material as THREE.ShaderMaterial;

    // The Sky sphere sits at the far end of the fog curve — it gets completely
    // washed out to the fog colour. Disabling fog on the material lets the
    // atmospheric shader show its full colour gradient.
    mat.fog = false;

    // Idempotent: StrictMode runs this effect twice on the same material
    if (mat.fragmentShader.includes(SKY_OUTPUT_PATCHED)) return;
    if (mat.fragmentShader.includes(SKY_OUTPUT)) {
      mat.fragmentShader = mat.fragmentShader.replace(SKY_OUTPUT, SKY_OUTPUT_PATCHED);
      mat.needsUpdate = true;
    } else {
      console.warn('VesselSky: sky shader output line not found; exposure not applied');
    }
  }, []);

  return (
    <Sky
      ref={skyRef}
      distance={450000}
      sunPosition={SUN_POSITION}
      // Clear marine air: low turbidity (little haze) and strong Rayleigh
      // scattering give a saturated blue sky for the ocean to reflect
      turbidity={2.5}
      rayleigh={2.5}
      mieCoefficient={0.005}
      mieDirectionalG={0.8}
    />
  );
}
