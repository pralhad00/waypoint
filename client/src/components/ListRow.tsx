import type { ReactNode } from 'react';

export interface ListRowProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  isExpanded?: boolean;
  expandedContent?: ReactNode;
}

export function ListRow({ children, className = '', onClick, isExpanded, expandedContent }: ListRowProps) {
  return (
    <div
      className={`
        bg-surface-card-base border-b border-border-subtle py-3 px-0
        hover:bg-surface-card-hover transition-colors duration-[120ms] ease-out
        ${onClick ? 'cursor-pointer' : ''}
        ${className}
      `}
      onClick={onClick}
    >
      <div className="flex items-center gap-3">{children}</div>
      {isExpanded && expandedContent && (
        <div className="mt-3 pl-7 border-l border-border-subtle pt-3 bg-surface-card-hover rounded-r-[12px]">
          {expandedContent}
        </div>
      )}
    </div>
  );
}

export interface ListRowCellProps {
  children: ReactNode;
  className?: string;
  align?: 'left' | 'right';
  grow?: boolean;
}

export function ListRowCell({ children, className = '', align = 'left', grow = false }: ListRowCellProps) {
  return (
    <div
      className={`
        ${grow ? 'flex-1 min-w-0' : ''}
        ${align === 'right' ? 'text-right flex-shrink-0' : 'text-left'}
        ${className}
      `}
    >
      {children}
    </div>
  );
}

export interface ListRowTitleProps {
  children: ReactNode;
  className?: string;
}

export function ListRowTitle({ children, className = '' }: ListRowTitleProps) {
  return <div className={`text-body text-text-primary truncate ${className}`}>{children}</div>;
}

export interface ListRowMetaProps {
  children: ReactNode;
  className?: string;
}

export function ListRowMeta({ children, className = '' }: ListRowMetaProps) {
  return (
    <div className={`text-small text-text-muted tabular-nums ${className}`}>
      {children}
    </div>
  );
}