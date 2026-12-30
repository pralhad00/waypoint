import type { ReactNode } from 'react';

export type NoticeVariant = 'warning' | 'danger' | 'info' | 'success';

export interface NoticeProps {
  children: ReactNode;
  variant?: NoticeVariant;
  className?: string;
  onDismiss?: () => void;
}

export function Notice({ children, variant = 'warning', className = '', onDismiss }: NoticeProps) {
  const variantStyles = {
    warning: 'border-l-accent-gold-yellow',
    danger: 'border-l-accent-soft-coral',
    info: 'border-l-accent-muted-cyan',
    success: 'border-l-accent-primary-green',
  };

  return (
    <div
      className={`
        flex items-start gap-3 px-4 py-3
        border-l-4 bg-transparent
        ${variantStyles[variant]}
        ${className}
      `}
      role="alert"
    >
      <div className="flex-1 min-w-0 text-body text-text-primary">{children}</div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="flex-shrink-0 p-1 text-text-muted hover:text-text-primary transition-colors"
          aria-label="Dismiss"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      )}
    </div>
  );
}