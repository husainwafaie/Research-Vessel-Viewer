import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  OPERATION_LABELS,
  operationElapsed,
  useOperationStore,
  type OperationId,
} from '@store/operation.store';
import { surveyStatusAt, type SurveyStatus } from '@scene/Underwater/sonarSurvey';
import { diveStatusAt } from '@scene/Underwater/rovDive';

const STATUS: Record<OperationId, (elapsed: number) => SurveyStatus> = {
  sonar_sweep: surveyStatusAt,
  rov_deploy: diveStatusAt,
};

/**
 * OperationStatus — centred readout while a vessel operation runs: what
 * it is, its current phase, overall progress, and a Stop button.
 *
 * Phase text comes from the operation's own timeline (the same pure
 * function of elapsed time the scene runs on), polled once per animation
 * frame only while an operation is active.
 */
export function OperationStatus() {
  const operation = useOperationStore((s) => s.operation);
  const stop = useOperationStore((s) => s.stopOperation);
  const [status, setStatus] = useState<SurveyStatus | null>(null);

  useEffect(() => {
    if (!operation) {
      setStatus(null);
      return;
    }
    let raf = 0;
    const tick = () => {
      setStatus(STATUS[operation](operationElapsed(operation)));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [operation]);

  return (
    <AnimatePresence>
      {operation && status && (
        <motion.div
          key={operation}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          // Centred via motion's x: a Tailwind translate would be replaced
          // by the transform motion writes for y
          style={{ x: '-50%' }}
          // sm+: under the header. Phones: above the footer hints — the
          // wrapped header and the depth gauge fill the top, and the panel
          // and tour (which own the bottom) are closed while one runs
          className="absolute left-1/2 bottom-24 sm:bottom-auto sm:top-16 glass rounded-xl px-3 py-2 w-64 pointer-events-auto"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-300" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-white leading-tight">{OPERATION_LABELS[operation]}</div>
              <div className="text-data text-[11px] text-ocean-400 leading-tight truncate">{status.phase}</div>
            </div>
            <button
              onClick={stop}
              className="rounded-md px-2 py-1 text-xs text-ocean-300 hover:text-white hover:bg-white/10 transition-colors"
              aria-label={`Stop ${OPERATION_LABELS[operation].toLowerCase()}`}
            >
              Stop
            </button>
          </div>
          <div className="mt-2 h-0.5 rounded-full bg-white/10 overflow-hidden" aria-hidden>
            <div
              className="h-full bg-cyan-300/80"
              style={{ width: `${(status.progress * 100).toFixed(1)}%` }}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
