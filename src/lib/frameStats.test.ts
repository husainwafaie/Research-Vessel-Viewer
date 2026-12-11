import { describe, it, expect } from 'vitest';
import { FrameStats, type FrameSample } from './frameStats';

const frame = (frameMs: number, extra: Partial<FrameSample> = {}): FrameSample => ({
  frameMs,
  cpuMs: 2,
  drawCalls: 100,
  triangles: 50_000,
  ...extra,
});

describe('FrameStats', () => {
  it('stays quiet until the window fills', () => {
    const stats = new FrameStats(500);
    for (let i = 0; i < 29; i++) expect(stats.push(frame(1000 / 60))).toBeNull();
  });

  it('summarises a steady 60 fps window', () => {
    const stats = new FrameStats(500);
    let summary = null;
    while (!summary) summary = stats.push(frame(1000 / 60));
    expect(summary.fps).toBeCloseTo(60, 5);
    expect(summary.meanFrameMs).toBeCloseTo(16.667, 2);
    expect(summary.drawCalls).toBe(100);
    expect(summary.triangles).toBe(50_000);
    expect(summary.meanCpuMs).toBe(2);
  });

  it('reports the worst frame, which the mean hides', () => {
    const stats = new FrameStats(500);
    let summary = null;
    for (let i = 0; !summary; i++) summary = stats.push(frame(i === 5 ? 80 : 1000 / 60));
    expect(summary.worstFrameMs).toBe(80);
    expect(summary.fps).toBeGreaterThan(50); // one hitch barely moves the average
  });

  it('starts each window fresh', () => {
    const stats = new FrameStats(100);
    let first = null;
    while (!first) first = stats.push(frame(50, { drawCalls: 400 }));
    let second = null;
    while (!second) second = stats.push(frame(10, { drawCalls: 20 }));
    expect(second.worstFrameMs).toBe(10);
    expect(second.drawCalls).toBe(20);
    expect(second.fps).toBeCloseTo(100, 5);
  });
});
