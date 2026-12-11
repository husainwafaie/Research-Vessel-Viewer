import { useEffect, useMemo, useRef } from 'react';
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FrameStats } from '@lib/frameStats';
import { usePerfStore } from '@store/perf.store';
import { useUIStore } from '@store/ui.store';

/**
 * PerfProbe — measures each frame for the performance overlay. Mounted only
 * while the overlay is open, so it costs nothing otherwise.
 *
 * three resets renderer.info on every render() call, and a frame here is
 * many: the ocean's reflection pass, the shadow map, and each post-processing
 * pass. Auto-reset is switched off while probing and the counters are cleared
 * once at the start of the frame instead, so draw calls and triangles are
 * whole-frame totals. CPU time spans the first frame callback to the end of
 * render submission — JS cost, not GPU cost, which WebGL cannot time without
 * an extension.
 */
const FIRST = -1000; // before every other frame callback

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const stats = useMemo(() => new FrameStats(500), []);
  const frameStart = useRef(0);
  const lastFrameEnd = useRef(0);

  useEffect(() => {
    gl.info.autoReset = false;
    const size = new THREE.Vector2();

    const unsubscribe = addAfterEffect(() => {
      const now = performance.now();
      const frameMs = lastFrameEnd.current ? now - lastFrameEnd.current : 0;
      lastFrameEnd.current = now;
      if (frameMs === 0) return;

      const summary = stats.push({
        frameMs,
        cpuMs: now - frameStart.current,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      });
      if (!summary) return;
      gl.getDrawingBufferSize(size);
      usePerfStore.setState({
        readout: { ...summary, width: size.x, height: size.y, pixelRatio: gl.getPixelRatio() },
      });
    });

    return () => {
      unsubscribe();
      gl.info.autoReset = true;
      usePerfStore.setState({ readout: null });
    };
  }, [gl, stats]);

  useFrame(() => {
    frameStart.current = performance.now();
    gl.info.reset();
  }, FIRST);

  return null;
}

/** Mounts the probe while the overlay is visible. */
export function PerfProbeGate() {
  const visible = useUIStore((s) => s.statsVisible);
  return visible ? <PerfProbe /> : null;
}
