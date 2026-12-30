export interface TimelineBarProps {
  actualProgress: number; // 0 to 1
  expectedProgress: number; // 0 to 1
  label?: string;
  startLabel?: string;
  endLabel?: string;
  className?: string;
  height?: number;
}

export function TimelineBar({
  actualProgress,
  expectedProgress,
  label,
  startLabel,
  endLabel,
  className = '',
  height = 6,
}: TimelineBarProps) {
  const clampedActual = Math.max(0, Math.min(1, actualProgress));
  const clampedExpected = Math.max(0, Math.min(1, expectedProgress));
  const actualPercentage = Math.round(clampedActual * 100);
  const expectedPercentage = Math.round(clampedExpected * 100);

  return (
    <div className={`w-full ${className}`}>
      {label && <div className="text-subheading text-text-secondary mb-3">{label}</div>}

      <div className="relative" style={{ height: `${height}px` }}>
        {/* Track */}
        <div className="absolute inset-0 bg-surface-card-high rounded-full" aria-hidden="true" />

        {/* Actual progress fill */}
        <div
          className="absolute inset-y-0 left-0 bg-accent-primary-green rounded-full transition-all duration-[120ms] ease-out"
          style={{ width: `${clampedActual * 100}%` }}
          role="progressbar"
          aria-valuenow={actualPercentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Actual progress"
        />

        {/* Expected progress marker - 2px vertical line, taller by 4px each side */}
        <div
          className="absolute w-[2px] bg-text-primary transition-all duration-[120ms] ease-out"
          style={{
            left: `${clampedExpected * 100}%`,
            transform: 'translateX(-50%)',
            top: '-4px',
            bottom: '-4px',
          }}
          role="img"
          aria-label={`Expected progress: ${expectedPercentage}%`}
        />
      </div>

      {(startLabel || endLabel) && (
        <div className="mt-3 flex justify-between text-small text-text-muted">
          {startLabel && <span>{startLabel}</span>}
          {endLabel && <span>{endLabel}</span>}
        </div>
      )}
    </div>
  );
}