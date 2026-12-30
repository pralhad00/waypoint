import { motion, AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import type { Transition, Variants } from 'framer-motion';

/* Shared motion vocabulary (micro-motion program 2026-10-30).
   Mirrors the CSS primitives' curve (cubic-bezier(0.22, 1, 0.36, 1)) and the
   animate.md timing budgets: feedback 120–150ms, routine state 150–300ms,
   layout up to 500ms — exits faster than entrances. Pages never mount-animate
   a static page (no load choreography): list rows render complete on load,
   and only interaction-driven additions/removals move. The reduced-motion
   path is supplied globally by <MotionConfig reducedMotion="user"> in App.tsx,
   which trades spatial movement for opacity-only, meaning-preserving states. */

/** Project deceleration curve — same values as the index.css keyframes. */
export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Routine state change / soft entrance. */
export const ENTER: Transition = { duration: 0.3, ease: EASE };

/** Fast exit — deliberately quicker than the entrance it pairs with. */
export const EXIT: Transition = { duration: 0.18, ease: 'easeOut' };

/** Panel expand/collapse (height auto). */
export const COLLAPSE: Transition = { duration: 0.26, ease: EASE };

/** Staggered list entrance variant (index-based, capped). Pass custom={i}. */
export const riseItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: Math.min(index, 5) * 0.05, duration: 0.3, ease: EASE },
  }),
};

/* --- Building blocks ------------------------------------------------- */

/** A block whose mounting/unmounting is animated inside an AnimatePresence.
    Used for expand/collapse surfaces: height auto → 0 with a fade. The
    parent renders overflow-hidden, so shutting the height never leaks
    content or shadows. */
export function Collapse({
  children,
  enter = ENTER,
  className = '',
}: {
  children: ReactNode;
  enter?: Transition;
  className?: string;
}) {
  return (
    <motion.div
      className={`overflow-hidden ${className}`}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1, transition: enter }}
      exit={{ height: 0, opacity: 0, transition: EXIT }}
    >
      {children}
    </motion.div>
  );
}

/** Presence wrapper that never animates its own first render (no load
    choreography — rows are complete on load). Children mounted later, after
    a user interaction, animate normally. */
export function QuietPresence({ children }: { children: ReactNode }) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>;
}
