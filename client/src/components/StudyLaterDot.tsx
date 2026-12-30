export interface StudyLaterDotProps {
  marked: boolean;
  onToggle: () => void;
}

/**
 * "Study later" marker for a must-know reminder line — deliberately NOT a
 * checkbox: a small hollow dot that fills when the item is marked for later.
 * Tap the dot or the line's marker to toggle.
 */
export function StudyLaterDot({ marked, onToggle }: StudyLaterDotProps) {
  return (
    <button
      type="button"
      className="shrink-0 ml-auto p-1.5 -m-1.5 transition-opacity hover:opacity-70"
      aria-pressed={marked}
      aria-label={marked ? 'Remove from study later' : 'Mark to study later'}
      title={marked ? 'Remove from study later' : 'Study later'}
      onClick={onToggle}
    >
      <span
        aria-hidden="true"
        className={`block w-2.5 h-2.5 rounded-full border transition-colors duration-150 ${
          marked
            ? 'bg-accent-gold-yellow border-accent-gold-yellow'
            : 'bg-transparent border-text-muted/40 hover:border-text-muted'
        }`}
      />
    </button>
  );
}
