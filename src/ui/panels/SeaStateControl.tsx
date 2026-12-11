import { useEffect, useRef, useState } from 'react';
import { useUIStore } from '@store/ui.store';
import {
  DEFAULT_SEA_LEVEL,
  maxWaveRange,
  seaAmplitudeAt,
  seaStateLabel,
} from '@scene/Environment/seaState';

/**
 * SeaStateControl — header button showing the current sea state; opens a
 * slider from calm to very rough. The slider sets the target; the scene
 * eases toward it over a few seconds (SeaStateDriver), so the swell builds
 * and the vessel's motion grows with it.
 */
export function SeaStateControl() {
  const level = useUIStore((s) => s.seaLevel);
  const setLevel = useUIStore((s) => s.setSeaLevel);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const amplitude = seaAmplitudeAt(level);
  const label = seaStateLabel(amplitude);
  const waveText = `waves to ${maxWaveRange(amplitude).toFixed(1)} m`;

  // Close on a click outside or Escape (capture phase, so the global Escape
  // shortcut doesn't also reset the camera while the popover is open)
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`glass rounded-lg px-2.5 py-1.5 text-xs transition-colors text-data ${
          open ? 'text-white' : 'text-ocean-400 hover:text-white'
        }`}
        aria-label={`Sea state: ${label}`}
        aria-expanded={open}
        aria-controls="sea-state-panel"
      >
        Sea · {label}
      </button>

      {open && (
        <div
          id="sea-state-panel"
          className="glass absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-30 w-60 rounded-lg p-3 flex flex-col gap-2"
        >
          <div className="flex items-baseline justify-between">
            <span className="text-white text-sm">{label}</span>
            <span className="text-data text-ocean-400 text-[11px]">{waveText}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={level}
            onChange={(e) => setLevel(Number(e.target.value))}
            className="w-full accent-cyan-400"
            aria-label="Sea state"
            aria-valuetext={`${label}, ${waveText}`}
          />
          <div className="flex justify-between text-data text-[10px] text-ocean-600 uppercase tracking-widest">
            <span>Calm</span>
            <button
              onClick={() => setLevel(DEFAULT_SEA_LEVEL)}
              className="hover:text-ocean-300 transition-colors uppercase tracking-widest"
            >
              Reset
            </button>
            <span>Rough</span>
          </div>
        </div>
      )}
    </div>
  );
}
