'use client';

import React from 'react';
import { SearchBar } from '@/components/ui/SearchBar';
import { cn } from '@/lib/utils';

export interface DataTableToolbarSearchConfig {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  containerClassName?: string;
}

interface DataTableToolbarProps {
  search?: DataTableToolbarSearchConfig;
  controls?: React.ReactNode;
  controlCount?: number;
}

export function DataTableToolbar({
  search,
  controls,
  controlCount = 0,
}: DataTableToolbarProps) {
  return (
    <div className="border-b border-[var(--admin-border)] px-3 py-2 sm:px-4">
      <div className="flex min-w-0 flex-row items-center gap-2">
        {search ? (
          <SearchBar
            value={search.value}
            onChange={(event) => search.onChange(event.target.value)}
            placeholder={search.placeholder}
            aria-label={search.placeholder || 'Search records'}
            containerClassName={cn('min-w-0 flex-1 sm:max-w-md', search.containerClassName)}
          />
        ) : null}

        {controls ? (
          <div
            className="ml-auto flex shrink-0 items-center justify-end gap-2"
            data-control-count={controlCount}
          >
            {controls}
          </div>
        ) : null}
      </div>
    </div>
  );
}
