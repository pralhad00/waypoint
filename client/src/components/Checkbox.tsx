import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, className = '', id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');

    return (
      <label className="flex items-center gap-3 cursor-pointer" htmlFor={inputId}>
        <input
          ref={ref}
          type="checkbox"
          id={inputId}
          className={`
            w-5 h-5 flex-shrink-0
            border-2 border-border-subtle rounded-full
            bg-surface-card-high
            checked:bg-accent-primary-green checked:border-accent-primary-green
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary-green focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas
            disabled:opacity-50 disabled:cursor-not-allowed
            transition-all duration-[120ms] ease-out
            appearance-none
            ${className}
          `}
          {...props}
        />
        {label && (
          <span className={`
            text-body
            ${props.checked ? 'text-text-secondary' : 'text-text-primary'}
          `}>
            {label}
          </span>
        )}
      </label>
    );
  }
);

Checkbox.displayName = 'Checkbox';