'use client';

import { ChevronDown } from 'lucide-react';
import {
  CustomDropdown,
  CustomDropdownContent,
  CustomDropdownItem,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

type PaginationRowCountSelectorProps = {
  value: number;
  options: number[];
  onChange: (nextValue: number) => void;
  disabled?: boolean;
  className?: string;
};

function formatRowLabel(value: number) {
  return `${value.toLocaleString()} rows`;
}

export function PaginationRowCountSelector({
  value,
  options,
  onChange,
  disabled = false,
  className,
}: PaginationRowCountSelectorProps) {
  const normalizedOptions = Array.from(new Set(
    [value, ...options].filter((option) => Number.isFinite(option) && option > 0)
  )).sort((first, second) => first - second);

  return (
    <CustomDropdown
      align="start"
      side="top"
      matchWidth={false}
      avoidCollisions
      className={className}
      trigger={(
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'flex h-8 min-w-[5.5rem] items-center justify-between gap-1.5 rounded-md border bg-[var(--admin-surface)] px-2 text-xs font-medium text-[var(--admin-text)] transition-colors',
            'hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50',
          )}
          style={{ borderColor: 'var(--admin-border)' }}
          aria-label={`Rows per page: ${value}`}
          title={`Rows per page: ${value}`}
        >
          <span className="truncate">{formatRowLabel(value)}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--admin-text-soft)]" />
        </button>
      )}
    >
      <CustomDropdownContent className="min-w-[10rem] p-1">
        {normalizedOptions.map((option) => (
          <CustomDropdownItem
            key={option}
            onClick={() => onChange(option)}
            className={cn(
              'rounded-md text-sm',
              option === value && 'bg-primary-soft text-primary'
            )}
          >
            {formatRowLabel(option)}
          </CustomDropdownItem>
        ))}
      </CustomDropdownContent>
    </CustomDropdown>
  );
}
