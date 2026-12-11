import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useComponentFocus } from '@hooks/useComponentFocus';
import { CATEGORY_CONFIG } from '@data/categoryConfig';
import { getComponentById } from '@domain/selectors';
import { vessel } from '@data/vessel';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';
import { isOperationId, useOperationStore, type OperationId } from '@store/operation.store';

const PANEL_VARIANTS = {
  hidden: { x: 380, opacity: 0 },
  visible: {
    x: 0,
    opacity: 1,
    transition: { type: 'spring', stiffness: 300, damping: 30 },
  },
  exit: {
    x: 380,
    opacity: 0,
    transition: { duration: 0.2, ease: 'easeIn' },
  },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 8 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.25 },
  }),
};

export function ComponentPanel() {
  const { component, system, blur, focus } = useComponentFocus();
  const [descExpanded, setDescExpanded] = useState(false);
  const startOperation = useOperationStore((s) => s.startOperation);
  const clearSelection = useSceneStore((s) => s.clearSelection);
  const closePanel = useUIStore((s) => s.closePanel);

  if (!component || !system) return null;

  // Only actions the scene can actually run
  const operations = component.animations.filter((a) => isOperationId(a.id));

  function runOperation(id: OperationId) {
    // Hand the camera to the operation: free mode, panel out of the way
    clearSelection();
    closePanel();
    startOperation(id);
  }

  const catCfg = CATEGORY_CONFIG[system.category];
  const relatedComponents = component.relatedComponentIds
    .map((id) => getComponentById(vessel, id))
    .filter(Boolean);

  return (
    <AnimatePresence mode="wait">
      <motion.aside
        key={component.id}
        variants={PANEL_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        // Phones: a scrollable bottom sheet that leaves the ship and header
        // visible, layered over the footer hints. sm+: the right-hand column.
        className="absolute inset-x-3 bottom-3 z-30 max-h-[55vh] overflow-y-auto flex flex-col gap-3 pointer-events-auto sm:inset-x-auto sm:right-4 sm:top-16 sm:bottom-16 sm:z-auto sm:w-80 sm:max-h-none sm:overflow-visible"
        aria-label={`Component details: ${component.name}`}
        role="complementary"
      >
        {/* ── Header card ──────────────────────────────────── */}
        <motion.div
          variants={ITEM_VARIANTS}
          custom={0}
          initial="hidden"
          animate="visible"
          className="glass rounded-xl p-4"
        >
          {/* System badge */}
          <div className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium mb-3 ${catCfg.tailwindBg} ${catCfg.tailwindText} border ${catCfg.tailwindBorder}`}>
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: catCfg.color }}
            />
            {catCfg.label}
          </div>

          {/* Component name */}
          <h2 className="text-white text-lg font-light leading-tight mb-1">
            {component.name}
          </h2>

          {/* Short description */}
          <p className="text-ocean-300 text-xs leading-relaxed">
            {component.shortDescription}
          </p>

          {/* Close button */}
          <button
            onClick={blur}
            className="absolute top-3 right-3 text-ocean-600 hover:text-ocean-300 transition-colors"
            aria-label="Close component panel"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </motion.div>

        {/* ── Operations ───────────────────────────────────── */}
        {operations.length > 0 && (
          <motion.div
            variants={ITEM_VARIANTS}
            custom={1}
            initial="hidden"
            animate="visible"
            className="glass rounded-xl p-4"
          >
            <div className="text-data text-ocean-400 text-xs uppercase tracking-widest mb-3">
              Operations
            </div>
            <div className="flex flex-wrap gap-2">
              {operations.map((op) => (
                <button
                  key={op.id}
                  onClick={() => runOperation(op.id as OperationId)}
                  className="rounded-lg px-3 py-1.5 text-xs text-cyan-200 bg-cyan-400/10 border border-cyan-300/30 hover:bg-cyan-400/20 hover:text-white transition-colors flex items-center gap-1.5"
                >
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
                    <polygon points="3,1 11,6 3,11" fill="currentColor" />
                  </svg>
                  {op.label}
                </button>
              ))}
            </div>
          </motion.div>
        )}

        {/* ── Long description ─────────────────────────────── */}
        <motion.div
          variants={ITEM_VARIANTS}
          custom={1}
          initial="hidden"
          animate="visible"
          className="glass rounded-xl p-4"
        >
          <button
            className="w-full flex items-center justify-between text-left"
            onClick={() => setDescExpanded((v) => !v)}
            aria-expanded={descExpanded}
          >
            <span className="text-data text-ocean-400 text-xs uppercase tracking-widest">
              Overview
            </span>
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              className={`text-ocean-500 transition-transform ${descExpanded ? 'rotate-180' : ''}`}
            >
              <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <AnimatePresence>
            {descExpanded && (
              <motion.p
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden text-ocean-200 text-xs leading-relaxed mt-3"
              >
                {component.longDescription}
              </motion.p>
            )}
          </AnimatePresence>

          {!descExpanded && (
            <p className="text-ocean-400 text-xs leading-relaxed mt-2 line-clamp-3">
              {component.longDescription}
            </p>
          )}
        </motion.div>

        {/* ── Technical specifications ─────────────────────── */}
        {component.facts.length > 0 && (
          <motion.div
            variants={ITEM_VARIANTS}
            custom={2}
            initial="hidden"
            animate="visible"
            className="glass rounded-xl p-4"
          >
            <div className="text-data text-ocean-400 text-xs uppercase tracking-widest mb-3">
              Specifications
            </div>
            <div className="space-y-2">
              {component.facts.map((fact, i) => (
                <motion.div
                  key={fact.label}
                  custom={i}
                  variants={ITEM_VARIANTS}
                  initial="hidden"
                  animate="visible"
                  className="flex items-baseline justify-between gap-2"
                >
                  <span className="text-ocean-500 text-xs shrink-0">{fact.label}</span>
                  <span className="text-data text-ocean-200 text-xs text-right">
                    {fact.value}
                    {fact.unit && (
                      <span className="text-ocean-500 ml-1">{fact.unit}</span>
                    )}
                  </span>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {/* ── Related components ───────────────────────────── */}
        {relatedComponents.length > 0 && (
          <motion.div
            variants={ITEM_VARIANTS}
            custom={3}
            initial="hidden"
            animate="visible"
            className="glass rounded-xl p-4"
          >
            <div className="text-data text-ocean-400 text-xs uppercase tracking-widest mb-3">
              Related Systems
            </div>
            <div className="flex flex-wrap gap-2">
              {relatedComponents.map((related) => {
                if (!related) return null;
                return (
                  <button
                    key={related.id}
                    onClick={() => focus(related.id)}
                    className="glass-light rounded-full px-3 py-1 text-xs text-ocean-300 hover:text-white hover:glass transition-all border border-white/5 hover:border-white/15"
                  >
                    {related.name}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </motion.aside>
    </AnimatePresence>
  );
}
