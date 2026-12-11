/**
 * Rolling frame statistics for the performance overlay.
 *
 * Frames are accumulated into fixed windows (default 500 ms of wall time)
 * and summarised when a window closes, so the readout is steady enough to
 * read yet still reacts within half a second. The worst frame is reported
 * alongside the mean: a 60 fps average can hide the dropped frames that
 * read as stutter.
 */
export interface FrameSample {
  /** Wall time since the previous frame, ms. */
  frameMs: number;
  /** JS time spent producing this frame (updates + render submission), ms. */
  cpuMs: number;
  drawCalls: number;
  triangles: number;
}

export interface FrameSummary {
  fps: number;
  meanFrameMs: number;
  worstFrameMs: number;
  meanCpuMs: number;
  /** Per frame, averaged over the window. */
  drawCalls: number;
  triangles: number;
}

export class FrameStats {
  private frames = 0;
  private elapsed = 0;
  private worst = 0;
  private cpu = 0;
  private calls = 0;
  private tris = 0;

  constructor(private readonly windowMs = 500) {}

  /** Adds a frame; returns a summary when this frame closes the window. */
  push(sample: FrameSample): FrameSummary | null {
    this.frames++;
    this.elapsed += sample.frameMs;
    this.worst = Math.max(this.worst, sample.frameMs);
    this.cpu += sample.cpuMs;
    this.calls += sample.drawCalls;
    this.tris += sample.triangles;
    if (this.elapsed < this.windowMs) return null;

    const n = this.frames;
    const summary: FrameSummary = {
      fps: (n * 1000) / this.elapsed,
      meanFrameMs: this.elapsed / n,
      worstFrameMs: this.worst,
      meanCpuMs: this.cpu / n,
      drawCalls: Math.round(this.calls / n),
      triangles: Math.round(this.tris / n),
    };
    this.frames = this.elapsed = this.worst = this.cpu = this.calls = this.tris = 0;
    return summary;
  }
}
