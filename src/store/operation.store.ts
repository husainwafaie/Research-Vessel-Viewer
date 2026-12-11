import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

/**
 * Operations the vessel can run on demand: each is a scripted sequence in
 * the scene, started from its component's panel. One runs at a time.
 */
export type OperationId = 'sonar_sweep' | 'rov_deploy';

export const OPERATION_LABELS: Record<OperationId, string> = {
  sonar_sweep: 'Multibeam survey',
  rov_deploy: 'ROV dive',
};

export function isOperationId(id: string): id is OperationId {
  return id in OPERATION_LABELS;
}

interface OperationState {
  operation: OperationId | null;
  /** performance.now() seconds at start — the scene's timeline origin. */
  startedAt: number;
  startOperation: (id: OperationId) => void;
  stopOperation: () => void;
}

/** Seconds on the same clock as startedAt (frame-exact under capture). */
export const operationClock = (): number => performance.now() / 1000;

export const useOperationStore = create<OperationState>()(
  subscribeWithSelector((set) => ({
    operation: null,
    startedAt: 0,
    startOperation: (id) => set({ operation: id, startedAt: operationClock() }),
    stopOperation: () => set({ operation: null }),
  })),
);

/** Seconds since the given operation started, or −1 if it isn't running. */
export function operationElapsed(id: OperationId): number {
  const { operation, startedAt } = useOperationStore.getState();
  return operation === id ? operationClock() - startedAt : -1;
}
