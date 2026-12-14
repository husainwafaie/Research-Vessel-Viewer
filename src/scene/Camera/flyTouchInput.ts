import type { FlyInput } from './flyMotion';

/**
 * Movement from the on-screen thumbstick and rise/sink buttons (touch
 * devices), each axis −1..1. Written by the DOM controls, read every
 * frame by FlyControls alongside the keyboard — a plain shared object, as
 * it changes every pointer move and nothing needs to re-render on it.
 */
export const flyTouchInput: FlyInput = { forward: 0, right: 0, up: 0 };

export function resetFlyTouchInput(): void {
  flyTouchInput.forward = 0;
  flyTouchInput.right = 0;
  flyTouchInput.up = 0;
}
