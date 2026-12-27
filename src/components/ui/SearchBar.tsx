'use client';

import React from 'react';
import { Search, X } from 'lucide-react';
import { Input, type InputProps } from '@/components/ui/Input';
import { cn } from '@/lib/utils';

interface SearchBarProps extends Omit<InputProps, 'type'> {
  containerClassName?: string;
  endControl?: React.ReactNode;
}

export function SearchBar({
  className,
  containerClassName,
  endControl,
  value,
  onChange,
  ...props
}: SearchBarProps) {
  const hasValue = typeof value === 'string' && value.length > 0;

  return (
    <div className={cn(
      'group',
      endControl && 'flex items-center rounded-md bg-card ring-1 ring-inset ring-input focus-within:ring-primary',
      containerClassName,
    )}>
      <div className={cn('relative', endControl && 'min-w-0 flex-1')}>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-primary" />
        <Input
          {...props}
          type="search"
          data-search-input
          value={value}
          onChange={onChange}
          className={cn(
            'h-10 min-w-0 rounded-md border-input bg-card pl-9 pr-10 text-base placeholder:text-muted-foreground shadow-none focus-visible:border-primary sm:text-sm',
            className,
            endControl && 'border-0 bg-transparent focus-visible:outline-none focus-visible:ring-0',
          )}
        />
        {hasValue && onChange ? (
          <button
            type="button"
            onClick={() => onChange({ target: { value: '' } } as React.ChangeEvent<HTMLInputElement>)}
            className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-primary-soft hover:text-primary"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {endControl && <div className="shrink-0 border-l border-border px-1">{endControl}</div>}
    </div>
  );
}
