export interface AILoaderProps {
  /** Outer diameter in px (default 16). */
  size?: number;
  /** Accessible status label, e.g. "AI generating must-know". */
  label: string;
  className?: string;
}

/**
 * AI-work indicator: a dual contra-rotating comet ring system (green outer,
 * gold inner) around a pulsing mint core — brand-motion, not a generic
 * spinner. Falls back to a static ring + slow pulse under reduced motion.
 */
export function AILoader({ size = 16, label, className = '' }: AILoaderProps) {
  return (
    <span
      className={`inline-flex items-center align-middle ${className}`}
      role="status"
      aria-label={label}
    >
      <span
        aria-hidden="true"
        className="relative inline-block"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        {/* Outer comet ring (green) */}
        <span className="absolute inset-0 rounded-full wp-ai-orbit" />
        {/* Inner counter-rotating comet ring (gold). Ring thickness scales with size. */}
        <span
          className="absolute rounded-full wp-ai-orbit-gold"
          style={{ inset: `${Math.max(2, size * 0.22)}px` }}
        />
        {/* Pulsing mint core */}
        <span
          className="absolute rounded-full bg-accent-neon-mint wp-ai-core"
          style={{
            width: `${Math.round(size * 0.18)}px`,
            height: `${Math.round(size * 0.18)}px`,
            top: `calc(50% - ${Math.round(size * 0.09)}px)`,
            left: `calc(50% - ${Math.round(size * 0.09)}px)`,
          }}
        />
      </span>
    </span>
  );
}
