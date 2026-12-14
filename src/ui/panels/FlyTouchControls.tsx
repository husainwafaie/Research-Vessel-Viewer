import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { flyTouchInput, resetFlyTouchInput } from '@scene/Camera/flyTouchInput';

/**
 * FlyTouchControls — fly mode's on-screen controls for touch screens: a
 * thumbstick (bottom left) to move along the look and strafe, and hold
 * buttons (bottom right) to rise and sink. Looking stays a drag on the
 * view itself (FlyControls); each control captures its own pointer, so a
 * thumb on the stick and a finger dragging the view work together.
 */

/** Stick travel from centre to rim, px. */
const RADIUS = 44;

/** Keep receiving a pointer's moves and release once it leaves the
 *  element; a pointer that is no longer active can't be captured. */
function capture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Already lifted: its up event follows and resets the input
  }
}

export function FlyTouchControls() {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickId = useRef<number | null>(null);
  const centre = useRef({ x: 0, y: 0 });

  // Never leave the camera drifting after the controls go away
  useEffect(() => resetFlyTouchInput, []);

  const moveStick = (e: ReactPointerEvent) => {
    let dx = e.clientX - centre.current.x;
    let dy = e.clientY - centre.current.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx *= RADIUS / len;
      dy *= RADIUS / len;
    }
    setKnob({ x: dx, y: dy });
    flyTouchInput.right = dx / RADIUS;
    flyTouchInput.forward = -dy / RADIUS;
  };

  const onStickDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickId.current !== null) return;
    stickId.current = e.pointerId;
    const r = e.currentTarget.getBoundingClientRect();
    centre.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    moveStick(e);
    capture(e.currentTarget, e.pointerId);
  };
  const onStickMove = (e: ReactPointerEvent) => {
    if (e.pointerId === stickId.current) moveStick(e);
  };
  const onStickUp = (e: ReactPointerEvent) => {
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    setKnob({ x: 0, y: 0 });
    flyTouchInput.forward = 0;
    flyTouchInput.right = 0;
  };

  const holdButton = (dir: 1 | -1, label: string, path: string) => (
    <button
      aria-label={label}
      className="glass rounded-full w-14 h-14 flex items-center justify-center text-ocean-300 active:text-white"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        flyTouchInput.up = dir;
        capture(e.currentTarget, e.pointerId);
      }}
      onPointerUp={() => { flyTouchInput.up = 0; }}
      onPointerCancel={() => { flyTouchInput.up = 0; }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg width="18" height="18" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d={path} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );

  return (
    <>
      <div
        role="slider"
        aria-label="Move — drag the stick"
        aria-valuenow={Math.round(-knob.y / RADIUS * 100)}
        className="pointer-events-auto absolute left-5 bottom-20 w-28 h-28 rounded-full glass"
        style={{ touchAction: 'none' }}
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
      >
        <div
          className="absolute left-1/2 top-1/2 w-12 h-12 -ml-6 -mt-6 rounded-full bg-ocean-300/40 border border-ocean-200/50"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>
      {/* Above the depth gauge where it sits bottom-right (sm and up) */}
      <div className="pointer-events-auto absolute right-5 bottom-20 sm:bottom-44 flex flex-col gap-3">
        {holdButton(1, 'Rise', 'M6 10V2M2 6l4-4 4 4')}
        {holdButton(-1, 'Sink', 'M6 2v8M2 6l4 4 4-4')}
      </div>
    </>
  );
}
