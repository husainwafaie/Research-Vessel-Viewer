import { usePerfStore } from '@store/perf.store';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';

/**
 * PerfOverlay — live frame statistics, toggled from the header (or opened
 * with `?stats` in the URL, handy on a phone). Readings come from
 * PerfProbe inside the canvas, twice a second.
 *
 * Bottom-right, clear of the footer hints (which wrap on narrow screens)
 * and, on desktop, stacked above the depth gauge while submerged. Purely
 * informational, so it never takes pointer events.
 */
function fpsColor(fps: number): string {
  if (fps >= 55) return 'text-emerald-300';
  if (fps >= 30) return 'text-amber-300';
  return 'text-rose-300';
}

function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

export function PerfOverlay() {
  const visible = useUIStore((s) => s.statsVisible);
  const quality = useUIStore((s) => s.quality);
  const r = usePerfStore((s) => s.readout);
  const submerged = useSceneStore((s) => s.isSubmerged);
  if (!visible) return null;

  const rows: [string, string][] = r
    ? [
        ['frame', `${r.meanFrameMs.toFixed(1)} ms`],
        ['worst', `${r.worstFrameMs.toFixed(1)} ms`],
        ['cpu', `${r.meanCpuMs.toFixed(1)} ms`],
        ['draws', String(r.drawCalls)],
        ['tris', compact(r.triangles)],
        ['res', `${r.width}×${r.height} @${r.pixelRatio.toFixed(2)}x`],
        ['quality', quality === 'high' ? 'HQ' : 'LQ'],
      ]
    : [];

  return (
    <div
      className={`absolute right-3 bottom-28 sm:right-4 pointer-events-none ${
        submerged ? 'sm:bottom-52' : ''
      }`}
      role="status"
      aria-label={r ? `${Math.round(r.fps)} frames per second` : 'Measuring performance'}
    >
      <div className="glass rounded-lg px-3 py-2 text-data text-[11px] leading-tight min-w-[150px]">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <span className="text-ocean-500 uppercase tracking-widest">fps</span>
          <span className={`text-lg tabular-nums ${r ? fpsColor(r.fps) : 'text-ocean-600'}`}>
            {r ? Math.round(r.fps) : '—'}
          </span>
        </div>
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className="text-ocean-600">{label}</span>
            <span className="text-ocean-200 tabular-nums">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
