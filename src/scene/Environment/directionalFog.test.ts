import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { installDirectionalFog } from './directionalFog';

/**
 * The override replaces chunks every fogged material compiles with — a
 * mistake here breaks fog scene-wide, so guard the contract each chunk
 * must keep with the rest of three's shader library.
 */
describe('installDirectionalFog', () => {
  installDirectionalFog();

  it('keeps the stock depth varying and exp2/linear falloff formulas', () => {
    expect(THREE.ShaderChunk.fog_vertex).toContain('vFogDepth = - mvPosition.z;');
    expect(THREE.ShaderChunk.fog_fragment).toContain(
      'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    );
    expect(THREE.ShaderChunk.fog_fragment).toContain(
      'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
    );
  });

  it('declares every uniform the renderer feeds fog materials', () => {
    for (const name of ['fogColor', 'fogDensity', 'fogNear', 'fogFar']) {
      expect(THREE.ShaderChunk.fog_pars_fragment).toContain(`uniform`);
      expect(THREE.ShaderChunk.fog_pars_fragment).toContain(name);
    }
  });

  it('passes the world-space view direction from vertex to fragment', () => {
    expect(THREE.ShaderChunk.fog_pars_vertex).toContain('varying vec3 vFogWorldDir;');
    expect(THREE.ShaderChunk.fog_pars_fragment).toContain('varying vec3 vFogWorldDir;');
    expect(THREE.ShaderChunk.fog_vertex).toContain('vFogWorldDir =');
  });

  it('stays behind the USE_FOG guard so unfogged materials compile unchanged', () => {
    for (const chunk of [
      THREE.ShaderChunk.fog_pars_vertex,
      THREE.ShaderChunk.fog_vertex,
      THREE.ShaderChunk.fog_pars_fragment,
      THREE.ShaderChunk.fog_fragment,
    ]) {
      expect(chunk.trim().startsWith('#ifdef USE_FOG')).toBe(true);
    }
  });
});
