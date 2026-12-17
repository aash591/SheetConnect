'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PaginationRowCountSelector } from '@/components/ui/PaginationRowCountSelector';
import { DEFAULT_TABLE_PAGE_SIZE_OPTIONS } from '@/lib/admin/usePersistentTablePageSize';
import { cn } from '@/lib/utils';

type DataTablePaginationFooterProps = {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  isLoading?: boolean;
  hasData?: boolean;
  selectedCount?: number;
  emptyMessage?: string;
  className?: string;
  style?: React.CSSProperties;
};

export function DataTablePaginationFooter({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [...DEFAULT_TABLE_PAGE_SIZE_OPTIONS],
  isLoading = false,
  hasData = true,
  selectedCount = 0,
  emptyMessage = 'No records',
  className,
  style,
}: DataTablePaginationFooterProps) {
  const normalizedTotalPages = Math.max(1, totalPages);
  const startRecord = totalItems > 0
    ? (currentPage - 1) * pageSize + 1
    : 0;
  const endRecord = Math.min(currentPage * pageSize, totalItems);
  const pageItems = Array.from(new Set([
    1,
    normalizedTotalPages,
    currentPage - 1,
    currentPage,
    currentPage + 1,
  ]))
    .filter((page) => page >= 1 && page <= normalizedTotalPages)
    .sort((first, second) => first - second)
    .reduce<Array<number | 'ellipsis'>>((items, page) => {
      const previous = items[items.length - 1];

      if (typeof previous === 'number' && page - previous > 1) {
        items.push('ellipsis');
      }

      items.push(page);
      return items;
    }, []);

  return (
    <div
      className={cn(
        'flex min-h-11 flex-none flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t px-3 py-1.5 sm:px-4',
        className
      )}
      style={style}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <PaginationRowCountSelector
          value={pageSize}
          options={pageSizeOptions}
          onChange={(nextValue) => onPageSizeChange?.(nextValue)}
          disabled={isLoading || !onPageSizeChange}
          className="shrink-0"
        />

        <div className="min-w-0 text-xs tabular-nums text-[var(--admin-text-muted)] sm:text-xs">
          {isLoading ? (
            'Loading...'
          ) : totalItems > 0 ? (
            <span>
              <span className="hidden sm:inline">Showing </span>
              <span className="font-semibold text-[var(--admin-text)]">{startRecord}–{endRecord}</span>
              <span className="sm:hidden"> / </span>
              <span className="hidden sm:inline"> of </span>
              <span className="font-semibold text-[var(--admin-text)]">{totalItems.toLocaleString()}</span>
            </span>
          ) : (
            emptyMessage
          )}
          {selectedCount > 0 ? (
            <span className="ml-2 rounded-full bg-primary-soft px-1.5 py-0.5 font-medium text-primary sm:px-2">
              {selectedCount} selected
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1 || isLoading || !hasData}
          className="flex h-8 w-8 items-center justify-center rounded-full border bg-[var(--admin-surface)] text-primary transition-colors hover:border-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-40"
          style={{ borderColor: 'var(--admin-border)' }}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div
          className="min-w-[3.25rem] rounded-md border px-1.5 py-1 text-center text-xs font-medium text-[var(--admin-text-muted)] sm:hidden"
          style={{ borderColor: 'var(--admin-border)', background: 'var(--admin-surface-muted)' }}
        >
          {currentPage} / {normalizedTotalPages}
        </div>
        <div className="hidden items-center gap-0.5 sm:flex">
          {pageItems.map((pageItem, index) => (
            pageItem === 'ellipsis' ? (
              <span
                key={`ellipsis-${index}`}
                className="flex h-6 w-5 items-center justify-center text-xs text-[var(--admin-text-soft)]"
              >
                ...
              </span>
            ) : (
              <button
                key={pageItem}
                type="button"
                onClick={() => onPageChange(pageItem)}
                disabled={pageItem === currentPage || isLoading || !hasData}
                className={cn(
                  'flex h-8 min-w-8 items-center justify-center rounded-full border px-1.5 text-xs font-medium transition-colors disabled:cursor-default',
                  pageItem === currentPage
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'bg-[var(--admin-surface)] text-primary hover:border-primary hover:bg-primary-soft'
                )}
                style={{ borderColor: pageItem === currentPage ? 'var(--admin-accent)' : 'var(--admin-border)' }}
                aria-label={`Go to page ${pageItem}`}
                aria-current={pageItem === currentPage ? 'page' : undefined}
              >
                {pageItem}
              </button>
            )
          ))}
        </div>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(normalizedTotalPages, currentPage + 1))}
          disabled={currentPage === normalizedTotalPages || isLoading || !hasData}
          className="flex h-8 w-8 items-center justify-center rounded-full border bg-[var(--admin-surface)] text-primary transition-colors hover:border-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-40"
          style={{ borderColor: 'var(--admin-border)' }}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
