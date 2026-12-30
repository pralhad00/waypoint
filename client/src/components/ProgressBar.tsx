import type { CSSProperties } from 'react';

export interface ProgressBarProps {
  value: number; // 0 to 1
  label?: string;
  className?: string;
  height?: number;
  showLabel?: boolean;
  variant?: 'default' | 'success' | 'warning' | 'danger';
  /** Animate the fill on mount (sweeps from the left). Opt-in per page. */
  animate?: boolean;
  animateDelay?: number;
}

export function ProgressBar({
  value,
  label,
  className = '',
  height = 4,
  showLabel = true,
  variant = 'default',
  animate = false,
  animateDelay = 0,
}: ProgressBarProps) {
  const clampedValue = Math.max(0, Math.min(1, value));
  const percentage = Math.round(clampedValue * 100);

  const variantColors = {
    default: 'bg-accent-primary-green',
    success: 'bg-accent-primary-green',
    warning: 'bg-accent-gold-yellow',
    danger: 'bg-accent-soft-coral',
  };

  const delayStyle = animate
    ? ({ '--wp-delay': `${animateDelay}ms` } as CSSProperties)
    : undefined;

  return (
    <div className={`w-full ${className}`}>
      <div className="relative" style={{ height: `${height}px` }}>
        <div
          className={`absolute inset-0 bg-surface-card-high rounded-full`}
          role="progressbar"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={label}
        >
          <div
            className={`h-full ${variantColors[variant]} rounded-full transition-all duration-[120ms] ease-out ${animate ? 'wp-fill' : ''}`}
            style={{ width: `${clampedValue * 100}%`, ...delayStyle }}
          />
        </div>
      </div>
      {showLabel && label && (
        <div className="mt-2 flex items-center justify-between">
          <span className="text-small text-text-secondary">{label}</span>
          <span className="text-body tabular-nums font-medium text-text-primary">{percentage}%</span>
        </div>
      )}
    </div>
  );
}
