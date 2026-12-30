import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'default' | 'text' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'default', size = 'md', isLoading, children, disabled, className = '', ...props }, ref) => {
    const baseStyles = `
      inline-flex items-center justify-center font-medium
      rounded-full transition-all duration-[120ms] ease-out
      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary-green focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas
      disabled:opacity-50 disabled:cursor-not-allowed
    `;

    const variantStyles = {
      primary: `
        bg-accent-primary-green text-surface-canvas hover:bg-accent-neon-mint
        border-none
        shadow-[0_4px_20px_-2px_rgba(52,211,153,0.3)]
        hover:shadow-[0_8px_30px_-4px_rgba(52,211,153,0.4)]
      `,
      default: `
        bg-transparent text-text-primary border border-border-subtle
        hover:bg-surface-card-hover
      `,
      text: `
        bg-transparent text-text-secondary border-none
        hover:text-text-primary
      `,
      danger: `
        bg-transparent text-accent-soft-coral border border-accent-soft-coral/30
        hover:bg-accent-soft-coral/10 hover:text-accent-soft-coral
      `,
    };

    const sizeStyles = {
      sm: 'px-4 py-2 text-small',
      md: 'px-5 py-2.5 text-body',
      lg: 'px-6 py-3 text-subheading',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
        {...props}
      >
        {isLoading ? (
          <span className="flex items-center gap-2">
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="3"
                fill="none"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            {children}
          </span>
        ) : (
          children
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';