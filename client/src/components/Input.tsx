import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, className = '', id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="block text-subheading text-text-secondary mb-2">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`
            w-full bg-surface-card-high border rounded-[12px]
            text-text-primary placeholder:text-text-muted
            border-border-subtle hover:border-white/10
            focus:border-accent-primary-green focus:outline-none focus:ring-2 focus:ring-accent-primary-green/20
            px-4 py-3 text-body transition-all duration-[120ms] ease-out
            disabled:opacity-50 disabled:cursor-not-allowed
            ${error ? 'border-accent-soft-coral focus:border-accent-soft-coral focus:ring-accent-soft-coral/20' : ''}
            ${className}
          `}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${inputId}-error` : undefined}
          {...props}
        />
        {error && (
          <p id={`${inputId}-error`} className="mt-2 text-small text-accent-soft-coral" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface DateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  min?: string;
  max?: string;
}

export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(
  ({ label, error, className = '', id, min, max, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-') || 'date-input';

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="block text-subheading text-text-secondary mb-2">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          type="date"
          min={min}
          max={max}
          className={`
            w-full bg-surface-card-high border rounded-[12px]
            text-text-primary placeholder:text-text-muted
            border-border-subtle hover:border-white/10
            focus:border-accent-primary-green focus:outline-none focus:ring-2 focus:ring-accent-primary-green/20
            px-4 py-3 text-body transition-all duration-[120ms] ease-out
            disabled:opacity-50 disabled:cursor-not-allowed
            ${error ? 'border-accent-soft-coral focus:border-accent-soft-coral focus:ring-accent-soft-coral/20' : ''}
            ${className}
          `}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${inputId}-error` : undefined}
          {...props}
        />
        {error && (
          <p id={`${inputId}-error`} className="mt-2 text-small text-accent-soft-coral" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

DateInput.displayName = 'DateInput';