import { create } from 'zustand';
import type { FrameSummary } from '@lib/frameStats';

export interface PerfReadout extends FrameSummary {
  /** Drawing-buffer size in device pixels, and the pixel ratio used. */
  width: number;
  height: number;
  pixelRatio: number;
}

/**
 * Latest performance readout, published by PerfProbe (inside the canvas)
 * twice a second and shown by PerfOverlay (DOM). A store of its own so the
 * updates re-render only the overlay.
 */
export const usePerfStore = create<{ readout: PerfReadout | null }>()(() => ({
  readout: null,
}));
