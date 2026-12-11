import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useUIStore } from '@store/ui.store';
import { setSeaAmplitude } from './oceanWaves';
import { seaAmplitudeAt } from './seaState';

/**
 * SeaStateDriver — eases the live sea toward the sea-state slider.
 *
 * A sea builds and lays down over seconds; jumping the amplitude would snap
 * the vessel's pose and pop the swell. Runs before every other frame
 * callback (the camera offsets start at −2), so the ocean, vessel, spray,
 * and lens all read the same amplitude within a frame.
 */
const EASE_RATE = 0.8; // per second: ~95% of a change within ~4 s
const PRIORITY = -3;

export function SeaStateDriver() {
  const current = useRef<number | null>(null);

  useFrame((_, delta) => {
    const target = seaAmplitudeAt(useUIStore.getState().seaLevel);
    current.current =
      current.current === null
        ? target
        : current.current + (target - current.current) * Math.min(1, delta * EASE_RATE);
    setSeaAmplitude(current.current);
  }, PRIORITY);

  return null;
}
