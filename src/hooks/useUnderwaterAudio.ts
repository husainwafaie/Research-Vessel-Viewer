import { useEffect } from 'react';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { underwaterAudio } from '@lib/underwaterAudio';

/**
 * useUnderwaterAudio — binds the procedural soundscape to app state.
 *
 * - Entering underwater mode starts the engine. When the mode change comes
 *   from the Dive button, the zustand subscriber fires synchronously inside
 *   the click, satisfying the browser autoplay gesture requirement. When it
 *   comes from scrolling below the waterline (no gesture), the context
 *   starts suspended — a window pointerdown listener resumes it on the
 *   user's next interaction.
 * - Ambience level follows display depth: quiet just under the surface,
 *   full pressure-rumble at 60 m+.
 * - Mute state lives in ui.store (see the AppShell speaker toggle).
 *
 * Non-reactive by design: subscriptions update the engine directly without
 * re-rendering the host component (cameraDepth changes every frame).
 */
export function useUnderwaterAudio(): void {
  useEffect(() => {
    const levelFor = (submerged: boolean, depth: number): number =>
      submerged ? 0.4 + 0.6 * Math.min(1, depth / 60) : 0;

    // Mode flips synchronously inside the Dive button click — the one place
    // we can create the AudioContext within a user gesture
    const unsubMode = useSceneStore.subscribe(
      (s) => s.cameraMode,
      (mode) => {
        // Fly mode can carry the camera under without another gesture
        if (mode === 'underwater' || mode === 'fly') underwaterAudio.ensureStarted();
      },
    );

    // Ambience follows actual submersion (any mode — tours included)
    const unsubSubmerged = useSceneStore.subscribe(
      (s) => s.isSubmerged,
      (submerged) => {
        if (submerged) underwaterAudio.ensureStarted();
        const { cameraDepth } = useSceneStore.getState();
        underwaterAudio.setLevel(levelFor(submerged, cameraDepth));
      },
    );

    const unsubDepth = useSceneStore.subscribe(
      (s) => s.cameraDepth,
      (depth) => {
        const { isSubmerged } = useSceneStore.getState();
        underwaterAudio.setLevel(levelFor(isSubmerged, depth));
      },
    );

    const unsubMuted = useUIStore.subscribe(
      (s) => s.audioMuted,
      (muted) => underwaterAudio.setMuted(muted),
    );
    underwaterAudio.setMuted(useUIStore.getState().audioMuted);

    // Recover from gesture-less dives (scroll below the waterline), and
    // start the engine on any first click, so distant thunder above water
    // has a context to sound in (the ambience itself stays silent there)
    const resume = () => underwaterAudio.ensureStarted();
    window.addEventListener('pointerdown', resume);

    return () => {
      unsubMode();
      unsubSubmerged();
      unsubDepth();
      unsubMuted();
      window.removeEventListener('pointerdown', resume);
    };
  }, []);
}
