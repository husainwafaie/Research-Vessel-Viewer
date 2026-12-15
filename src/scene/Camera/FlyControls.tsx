import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSceneStore } from '@store/scene.store';
import { vesselMotionAt } from '@scene/Vessel/seaKeeping';
import {
  LOOK_SPEED, anglesFrom, clampPitch, clampSpeedStep, easeVelocity,
  moveCamera, speedFor, wishVelocity, stepBoost, boostFactor, type FlyInput,
} from './flyMotion';
import { flyTouchInput } from './flyTouchInput';

/**
 * FlyControls — the free-flying camera, active in cameraMode 'fly'.
 *
 * Drag to look (no pointer lock, so the UI stays clickable): a mouse turns
 * the head toward the drag, a finger drags the view like a photo sphere.
 * WASD / arrows move along the look and strafe, Space / E rise, Shift / Q
 * sink, the wheel steps the speed; on touch screens a thumbstick and
 * rise/sink buttons (FlyTouchControls) feed the same input, and holding
 * the stick at its rim builds speed in place of the wheel. OrbitControls is disabled meanwhile
 * (CameraController), so nothing else positions the camera.
 *
 * Runs at useFrame priority −1, where OrbitControls would: CameraDrift and
 * WaterlineBob remove their cosmetic offsets before it (−2) and re-apply
 * them after (0), so the sway never accumulates into the flight.
 */

const KEYS: Record<string, keyof FlyInput | `-${keyof FlyInput}`> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: '-forward', ArrowDown: '-forward',
  KeyD: 'right', ArrowRight: 'right',
  KeyA: '-right', ArrowLeft: '-right',
  Space: 'up', KeyE: 'up',
  ShiftLeft: '-up', ShiftRight: '-up', KeyQ: '-up',
};

/** Longest frame step integrated, so a stalled tab doesn't fling the camera. */
const MAX_DT = 0.1;

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function FlyControls() {
  const active = useSceneStore((s) => s.cameraMode === 'fly');
  const { camera, gl } = useThree();

  const look = useRef({ yaw: 0, pitch: 0 });
  const velocity = useRef(new THREE.Vector3());
  const boost = useRef(0);
  const held = useRef(new Set<string>());
  const scratch = useRef({
    input: { forward: 0, right: 0, up: 0 } as FlyInput,
    wish: new THREE.Vector3(),
    step: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
  });

  useEffect(() => {
    if (!active) return;

    // Carry on looking wherever the orbit camera was looking
    look.current = anglesFrom(camera.getWorldDirection(scratch.current.dir));
    velocity.current.set(0, 0, 0);
    boost.current = 0;
    useSceneStore.getState().setFlyBoost(0);
    const keys = held.current;
    keys.clear();

    const el = gl.domElement;
    let dragId: number | null = null;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (dragId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      dragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Pointer already lifted; its up event ends the drag
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== dragId) return;
      // A mouse turns the head toward the drag; a finger drags the view
      const sign = e.pointerType === 'mouse' ? 1 : -1;
      look.current.yaw -= sign * (e.clientX - lastX) * LOOK_SPEED;
      look.current.pitch = clampPitch(look.current.pitch - sign * (e.clientY - lastY) * LOOK_SPEED);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== dragId) return;
      dragId = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { flySpeedStep, setFlySpeedStep } = useSceneStore.getState();
      const next = clampSpeedStep(flySpeedStep + (e.deltaY < 0 ? 1 : -1));
      if (next !== flySpeedStep) setFlySpeedStep(next);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!(e.code in KEYS)) return;
      keys.add(e.code);
      // Keep Space and the arrows from scrolling or pressing focused buttons
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
      // A focused button is pressed by Space on key-up
      if (e.code in KEYS && !isTyping(e.target)) e.preventDefault();
    };
    const onBlur = () => { keys.clear(); dragId = null; };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    // The canvas's own touch gestures (scroll, zoom) would fight the drag
    const touchAction = el.style.touchAction;
    el.style.touchAction = 'none';

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      el.style.touchAction = touchAction;
      keys.clear();
    };
  }, [active, camera, gl]);

  useFrame(({ clock }, delta) => {
    if (!active) return;
    const s = scratch.current;
    const dt = Math.min(delta, MAX_DT);

    const input = s.input;
    input.forward = flyTouchInput.forward;
    input.right = flyTouchInput.right;
    input.up = flyTouchInput.up;
    for (const code of held.current) {
      const axis = KEYS[code];
      if (axis.startsWith('-')) input[axis.slice(1) as keyof FlyInput] -= 1;
      else input[axis as keyof FlyInput] += 1;
    }
    for (const k of ['forward', 'right', 'up'] as const) {
      input[k] = Math.max(-1, Math.min(1, input[k]));
    }

    const { yaw, pitch } = look.current;
    // Only the thumbstick boosts: the keyboard has the wheel
    boost.current = stepBoost(
      boost.current, Math.hypot(flyTouchInput.forward, flyTouchInput.right), dt,
    );
    const store = useSceneStore.getState();
    const shown = Math.round(boost.current * 50) / 50;
    if (shown !== store.flyBoost) store.setFlyBoost(shown);
    const speed = speedFor(store.flySpeedStep) * boostFactor(boost.current);
    wishVelocity(input, yaw, pitch, speed, s.wish);
    easeVelocity(velocity.current, s.wish, dt);
    s.step.copy(velocity.current).multiplyScalar(dt);
    moveCamera(camera.position, s.step, vesselMotionAt(clock.getElapsedTime()));

    s.euler.set(pitch, yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(s.euler);
  }, -1);

  return null;
}
