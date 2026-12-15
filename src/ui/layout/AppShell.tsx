import { Fragment } from 'react';
import { ComponentPanel } from '@ui/panels/ComponentPanel';
import { SystemsSidebar } from '@ui/panels/SystemsSidebar';
import { TourPanel } from '@ui/panels/TourPanel';
import { DepthGauge } from '@ui/panels/DepthGauge';
import { PerfOverlay } from '@ui/panels/PerfOverlay';
import { SeaStateControl } from '@ui/panels/SeaStateControl';
import { OperationStatus } from '@ui/panels/OperationStatus';
import { FlyTouchControls } from '@ui/panels/FlyTouchControls';
import { useUIStore } from '@store/ui.store';
import { useComponentFocus } from '@hooks/useComponentFocus';
import { useKeyboardShortcuts } from '@hooks/useKeyboardShortcuts';
import { useUnderwaterAudio } from '@hooks/useUnderwaterAudio';
import { useCoarsePointer } from '@hooks/useCoarsePointer';
import { oceanMappingTour, beneathTheHullTour } from '@data/tours';
import { useTourStore } from '@store/tour.store';
import { useSceneStore } from '@store/scene.store';
import { speedFor, boostFactor } from '@scene/Camera/flyMotion';

/**
 * AppShell — DOM UI layer composited over the 3D canvas.
 *
 * pointer-events:none by default — interactive children re-enable with
 * pointer-events:auto so mouse events pass through to the canvas everywhere else.
 *
 * Layout during normal browsing:
 *   Header (vessel name + Overview/Tour buttons)
 *   SystemsSidebar (left)
 *   ComponentPanel (right, when component selected)
 *   Footer hint
 *
 * Layout during tour:
 *   Header (vessel name + Exit button suppressed — use TourPanel ✕)
 *   SystemsSidebar (left, dims to show which system is active)
 *   TourPanel (bottom-centre, owns narration + controls)
 *   ComponentPanel suppressed (TourPanel takes that role)
 *   Footer hint replaced with tour prompt
 */
export function AppShell() {
  const activePanel        = useUIStore((s) => s.activePanel);
  const sidebarExpanded    = useUIStore((s) => s.sidebarExpanded);
  const toggleSidebar      = useUIStore((s) => s.toggleSidebar);
  const { selectedId }     = useComponentFocus();
  const startTour          = useTourStore((s) => s.startTour);
  const activeTour         = useTourStore((s) => s.activeTour);
  const resetCamera        = useSceneStore((s) => s.resetCamera);
  const clearSelection     = useSceneStore((s) => s.clearSelection);
  const closePanel         = useUIStore((s) => s.closePanel);
  const enterUnderwater    = useSceneStore((s) => s.enterUnderwater);
  const exitUnderwater     = useSceneStore((s) => s.exitUnderwater);
  const isUnderwater       = useSceneStore((s) => s.cameraMode === 'underwater');
  const isSubmerged        = useSceneStore((s) => s.isSubmerged);
  const isFlying           = useSceneStore((s) => s.cameraMode === 'fly');
  const enterFly           = useSceneStore((s) => s.enterFly);
  const exitFly            = useSceneStore((s) => s.exitFly);
  const flySpeed           = useSceneStore((s) => Math.round(speedFor(s.flySpeedStep) * boostFactor(s.flyBoost)));
  const audioMuted         = useUIStore((s) => s.audioMuted);
  const toggleAudioMuted   = useUIStore((s) => s.toggleAudioMuted);
  const quality            = useUIStore((s) => s.quality);
  const toggleQuality      = useUIStore((s) => s.toggleQuality);
  const statsVisible       = useUIStore((s) => s.statsVisible);
  const toggleStats        = useUIStore((s) => s.toggleStats);

  const isTourActive = activeTour !== null;
  const isTouch      = useCoarsePointer();

  // Control hints worded for the input device. During a tour on touch the
  // hints (keyboard keys) are dropped — the tour panel has its own buttons.
  const zoomHint = isTouch ? 'Pinch to zoom' : 'Scroll to zoom';
  const hints: string[] = isFlying
    ? isTouch
      ? ['Drag to look', 'Stick to move', 'Hold at edge to speed up', `${flySpeed} m/s`]
      : ['Drag to look', 'WASD move', 'Space / Shift up · down', `Scroll speed: ${flySpeed} m/s`, 'Esc exit']
    : isTourActive
    ? isTouch
      ? []
      : ['← → navigate', 'Space pause', 'Esc exit']
    : isUnderwater
      ? ['Drag to orbit hull', zoomHint, 'Surface to return']
      : isTouch
        ? ['Drag to orbit', zoomHint, 'Tap marker to explore']
        : ['Drag to orbit', zoomHint, 'Click marker to explore', 'Esc to reset'];

  // Global keyboard shortcuts: Escape, Arrow keys, Space
  useKeyboardShortcuts();

  // Procedural underwater ambience — follows dive state and depth
  useUnderwaterAudio();

  function handleReset() {
    clearSelection();
    closePanel();
    resetCamera({ position: [80, 30, 120], target: [0, 5, 0], fov: 50 });
  }

  return (
    <div
      className="absolute inset-0 z-10 pointer-events-none select-none"
      role="application"
      aria-label="R/V Pelagic Horizon — Interactive Explorer"
    >
      {/* ── Header ──────────────────────────────────────────── */}
      {/* Phones stack the title row above a wrapping row of controls;
          sm+ keeps them side by side */}
      <header className="absolute top-0 left-0 right-0 flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between sm:p-4">
        <div className="flex items-center gap-3 pointer-events-auto sm:items-start">
          {/* Mobile systems toggle — hidden on md+ where sidebar is always visible */}
          {!isTourActive && (
            <button
              onClick={toggleSidebar}
              className="md:hidden glass rounded-lg p-2 mt-0.5 text-ocean-400 hover:text-white transition-colors shrink-0"
              aria-label={sidebarExpanded ? 'Close systems panel' : 'Open systems panel'}
              aria-expanded={sidebarExpanded}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                <rect y="1" width="14" height="1.5" rx="0.75" fill="currentColor" />
                <rect y="6.25" width="14" height="1.5" rx="0.75" fill="currentColor" />
                <rect y="11.5" width="14" height="1.5" rx="0.75" fill="currentColor" />
              </svg>
            </button>
          )}
          <div>
            <div className="hidden sm:block text-data text-ocean-500 text-xs uppercase tracking-widest mb-0.5">
              Oceanographic Research Vessel
            </div>
            <h1 className="text-white text-lg font-light tracking-wide leading-none whitespace-nowrap">
              R/V Pelagic Horizon
            </h1>
          </div>
        </div>

        {/* ── Top-right controls ──────────────────────────── */}
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          {/* Reset camera — hidden during tour (use Exit tour instead) */}
          {selectedId && !isTourActive && (
            <button
              onClick={handleReset}
              className="glass rounded-lg px-3 py-1.5 text-xs text-ocean-300 hover:text-white transition-colors flex items-center gap-1.5"
              aria-label="Reset camera to overview"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M1 6a5 5 0 1 0 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <path d="M1 2v4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Overview
            </button>
          )}

          {/* Render quality toggle — low trades resolution, grid density, and
              particle counts for frame rate on weaker GPUs (see
              ui.store quality); persisted to localStorage */}
          <button
            onClick={toggleQuality}
            className="glass rounded-lg px-2.5 py-1.5 text-xs text-ocean-400 hover:text-white transition-colors text-data"
            aria-label={quality === 'high'
              ? 'Switch to low render quality'
              : 'Switch to high render quality'}
            aria-pressed={quality === 'low'}
            title="Render quality"
          >
            {quality === 'high' ? 'HQ' : 'LQ'}
          </button>

          {/* Performance overlay toggle (also opened by ?stats) */}
          <button
            onClick={toggleStats}
            className={`glass rounded-lg px-2.5 py-1.5 text-xs transition-colors text-data ${
              statsVisible ? 'text-white' : 'text-ocean-400 hover:text-white'
            }`}
            aria-label={statsVisible ? 'Hide performance stats' : 'Show performance stats'}
            aria-pressed={statsVisible}
            title="Performance stats"
          >
            FPS
          </button>

          {/* Sea state: calm → very rough */}
          <SeaStateControl />

          {/* Ambience mute — only meaningful while submerged, where audio
              plays (covers dive mode AND underwater tour steps) */}
          {isSubmerged && (
            <button
              onClick={toggleAudioMuted}
              className="glass rounded-lg px-2.5 py-1.5 text-xs text-ocean-300 hover:text-white transition-colors flex items-center"
              aria-label={audioMuted ? 'Unmute underwater ambience' : 'Mute underwater ambience'}
              aria-pressed={audioMuted}
            >
              {audioMuted ? (
                /* Speaker with slash */
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2 5v4h2.5L8 12V2L4.5 5H2z" fill="currentColor" />
                  <path d="M10 5l3 4M13 5l-3 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              ) : (
                /* Speaker with waves */
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2 5v4h2.5L8 12V2L4.5 5H2z" fill="currentColor" />
                  <path d="M10 5.5a2.5 2.5 0 0 1 0 3M11.5 4a4.5 4.5 0 0 1 0 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              )}
            </button>
          )}

          {/* Dive / Surface toggle — hidden during tour and flight */}
          {!isTourActive && !isFlying && (
            isUnderwater ? (
              <button
                onClick={exitUnderwater}
                className="glass rounded-lg px-3 py-1.5 text-xs text-cyan-300 hover:text-white transition-colors flex items-center gap-1.5"
                aria-label="Surface — return to above-water view"
              >
                {/* Up arrow */}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M6 10V2M2 6l4-4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Surface
              </button>
            ) : (
              <button
                onClick={enterUnderwater}
                className="glass rounded-lg px-3 py-1.5 text-xs text-ocean-300 hover:text-white transition-colors flex items-center gap-1.5"
                aria-label="Dive — explore beneath the hull"
              >
                {/* Down arrow */}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M6 2v8M2 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Dive
              </button>
            )
          )}

          {/* Free flight toggle — hidden during tour. Blurred on click so
              Space (fly up) can't press it again while it has focus */}
          {!isTourActive && (
            <button
              onClick={(e) => {
                e.currentTarget.blur();
                if (isFlying) exitFly();
                else enterFly();
              }}
              className={`glass rounded-lg px-3 py-1.5 text-xs transition-colors flex items-center gap-1.5 ${
                isFlying ? 'text-white' : 'text-ocean-300 hover:text-white'
              }`}
              aria-label={isFlying ? 'Stop flying — back to the orbit view' : 'Fly — move the camera freely'}
              aria-pressed={isFlying}
            >
              {/* Four-way move arrows */}
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M6 1v10M1 6h10M4.5 2.5 6 1l1.5 1.5M4.5 9.5 6 11l1.5-1.5M2.5 4.5 1 6l1.5 1.5M9.5 4.5 11 6 9.5 7.5"
                      stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {isFlying ? 'Exit Fly' : 'Fly'}
            </button>
          )}

          {/* Tour launchers — hidden while tour is running or underwater */}
          {!isTourActive && !isUnderwater && !isFlying && (
            <>
              <button
                onClick={() => startTour(oceanMappingTour)}
                className="glass rounded-lg px-3 py-1.5 text-xs text-ocean-300 hover:text-white transition-colors flex items-center gap-1.5"
                aria-label="Start guided tour"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <polygon points="3,1 11,6 3,11" fill="currentColor" />
                </svg>
                Guided Tour
              </button>
              <button
                onClick={() => startTour(beneathTheHullTour)}
                className="glass rounded-lg px-3 py-1.5 text-xs text-cyan-300 hover:text-white transition-colors flex items-center gap-1.5"
                aria-label="Start underwater tour — beneath the hull"
              >
                {/* Waves icon */}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M1 4c1.5-1.5 3-1.5 4.5 0S9 5.5 11 4M1 8c1.5-1.5 3-1.5 4.5 0S9 9.5 11 8"
                        stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
                Dive Tour
              </button>
            </>
          )}
        </div>
      </header>

      {/* ── Left: Systems navigation sidebar ───────────────── */}
      {/*
        * Remains visible during tour — active system is highlighted,
        * giving users context about which part of the vessel is featured.
        * pointer-events are disabled during tour so clicks don't interrupt.
        */}
      <div className={isTourActive ? 'pointer-events-none opacity-50' : ''}>
        <SystemsSidebar />
      </div>

      {/* ── Right: Component detail panel ─────────────────────
        * Suppressed during tour — TourPanel owns the narration role.
        */}
      {activePanel === 'component' && !isTourActive && (
        <ComponentPanel />
      )}

      {/* ── Centre: running vessel operation (survey, dive) */}
      <OperationStatus />

      {/* ── Bottom-centre: Tour panel (AnimatePresence handles mount/exit) */}
      <TourPanel />

      {/* ── Bottom-right: Depth gauge — visible in underwater mode only */}
      <DepthGauge />
      <PerfOverlay />

      {/* ── Fly mode's thumbstick and rise/sink buttons, touch only */}
      {isFlying && isTouch && <FlyTouchControls />}

      {/* ── Bottom: Controls hint + attribution ─────────────── */}
      <footer className="absolute bottom-4 left-0 right-0 flex flex-col items-center gap-2">
        {hints.length > 0 && (
          <div className="glass rounded-full px-4 py-1.5 flex flex-wrap justify-center items-center gap-x-3 gap-y-0.5 mx-3 text-xs text-ocean-500 text-data">
            {hints.map((hint, i) => (
              <Fragment key={hint}>
                {i > 0 && <span className="text-ocean-700">·</span>}
                <span className="whitespace-nowrap">{hint}</span>
              </Fragment>
            ))}
          </div>
        )}

        {/* CC attribution — required by the vessel model licence (CC BY 4.0) */}
        <p className="text-data text-ocean-800 text-xs pointer-events-auto">
          3D model:{' '}
          <a
            href="https://skfb.ly/6tpP9"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ocean-500 transition-colors underline underline-offset-2"
          >
            RCRV
          </a>{' '}
          by{' '}
          <a
            href="https://sketchfab.com/alan.dennis"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ocean-500 transition-colors underline underline-offset-2"
          >
            Alan Dennis
          </a>{' '}
          ·{' '}
          <a
            href="http://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ocean-500 transition-colors underline underline-offset-2"
          >
            CC BY 4.0
          </a>
        </p>
      </footer>
    </div>
  );
}
