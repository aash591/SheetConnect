'use client';

import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { DataTableToolbar, type DataTableToolbarSearchConfig } from '@/components/ui/DataTableToolbar';
import { DataTablePaginationFooter } from '@/components/ui/DataTablePaginationFooter';
import { LoadingSkeleton, useSkeletonVisibility } from '@/components/ui/loading_skeleton';
import { useAdminMeasuredTableHeight } from '@/lib/admin/useAdminMeasuredTableHeight';
import { cn } from '@/lib/utils';

const SKELETON_MIN_VISIBLE_MS = 50;
const SKELETON_SWEEP_MS = 50;
const SKELETON_FADE_OUT_MS = 280;
const CONTENT_FADE_IN_MS = 320;

export interface Column<T> {
  header: string;
  accessorKey?: keyof T;
  render?: (item: T, index: number) => React.ReactNode;
  sortable?: boolean;
  sortField?: string;
  width?: string;
  minWidth?: string;
  maxWidth?: string;
  className?: string;
  hideBelowMd?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyField: keyof T | ((item: T) => string | number);
  search?: DataTableToolbarSearchConfig;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  density?: 'default' | 'compact';
  tableWidth?: 'full' | 'content';
  columnLayout?: 'auto' | 'fixed';
  isLoading?: boolean;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    pageSize: number;
    pageSizeOptions?: number[];
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
  };
  sorting?: {
    field: string | null;
    direction: 'asc' | 'desc';
    onSort: (field: string) => void;
  };
  emptyMessage?: string;
  stickyHeader?: boolean;
  stickyFooter?: boolean;
  height?: string;
  maxHeight?: string;
  minHeight?: string;
  className?: string;
  tableMinWidth?: string;
  selectedIds?: (string | number)[];
  onSelectionChange?: (ids: (string | number)[]) => void;
  onRowClick?: (item: T) => void;
}

export default function DataTable<T>({
  columns,
  data,
  keyField,
  search,
  filters,
  actions,
  toolbar,
  density = 'default',
  tableWidth = 'full',
  columnLayout = 'auto',
  isLoading = false,
  pagination,
  sorting,
  emptyMessage = 'No records found',
  stickyHeader = true,
  stickyFooter = true,
  height,
  maxHeight,
  minHeight,
  tableMinWidth,
  selectedIds,
  onSelectionChange,
  onRowClick,
  className = '',
}: DataTableProps<T>) {
  const shouldUseDefaultResponsiveHeight = !height;
  const resolvedViewportHeight = height;
  const resolvedViewportMinHeight = minHeight;
  const hasToolbar = Boolean(toolbar || search || filters || actions);
  const toolbarControlCount = Number(Boolean(filters)) + Number(Boolean(actions));
  const {
    isMobileViewport,
    panelRef: tableRootRef,
    measuredHeight: measuredViewportHeight,
  } = useAdminMeasuredTableHeight<HTMLDivElement>({
    enabled: shouldUseDefaultResponsiveHeight,
  });
  const shouldHonorFixedHeight = Boolean(resolvedViewportHeight || resolvedViewportMinHeight || measuredViewportHeight);

  const getKey = (item: T) => (
    typeof keyField === 'function' ? keyField(item) : item[keyField] as string | number
  );

  const getSortIcon = (field: string) => {
    if (!sorting || sorting.field !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-[var(--admin-text-soft)]" />;
    }

    return sorting.direction === 'asc'
      ? <ArrowUp className="h-3.5 w-3.5 text-primary" />
      : <ArrowDown className="h-3.5 w-3.5 text-primary" />;
  };

  const totalPages = pagination ? Math.max(1, pagination.totalPages) : 1;

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!onSelectionChange) return;
    onSelectionChange(e.target.checked ? data.map(getKey) : []);
  };

  const handleSelectRow = (id: string | number) => {
    if (!onSelectionChange || !selectedIds) return;
    onSelectionChange(
      selectedIds.includes(id)
        ? selectedIds.filter((selectedId) => selectedId !== id)
        : [...selectedIds, id]
    );
  };

  const isAllSelected = data.length > 0 && selectedIds && data.every((item) => selectedIds.includes(getKey(item)));
  const shouldUseLoadingSkeleton = isLoading && data.length === 0;
  const skeletonState = useSkeletonVisibility(shouldUseLoadingSkeleton, {
    minVisibleMs: SKELETON_MIN_VISIBLE_MS,
    cycleMs: SKELETON_SWEEP_MS,
    fadeOutMs: SKELETON_FADE_OUT_MS,
  });
  const showLoadingSkeleton = skeletonState.shouldRender;
  const previousSkeletonVisibleRef = React.useRef(showLoadingSkeleton);
  const contentFadeTimerRef = React.useRef<number | null>(null);
  const [contentFadeIn, setContentFadeIn] = React.useState(false);
  const totalColumns = columns.length + (onSelectionChange ? 1 : 0);
  const headerCellPaddingClass = density === 'compact' ? 'px-2 py-2' : 'px-3 py-2.5 sm:px-4';
  const bodyCellPaddingClass = density === 'compact' ? 'px-2 py-2.5' : 'px-3 py-3 sm:px-4';
  const normalizeColumnWidth = (width?: string) => {
    if (!width) return undefined;

    const trimmedWidth = width.trim();

    // Treat ultra-narrow percentage widths as content hints so remaining page
    // width is shared by all columns instead of pooling into one flexible cell.
    if (trimmedWidth === '1%' || trimmedWidth === '0%') {
      return undefined;
    }

    return width;
  };
  const parsePixelWidth = (width?: string) => {
    if (!width) return null;

    const trimmedWidth = width.trim();

    if (!trimmedWidth.endsWith('px')) {
      return null;
    }

    const pixelWidth = Number.parseInt(trimmedWidth, 10);
    return Number.isFinite(pixelWidth) ? pixelWidth : null;
  };
  const getColumnStyle = (col: Column<T>): React.CSSProperties => ({
    width: normalizeColumnWidth(col.width),
    minWidth: col.minWidth,
    maxWidth: col.maxWidth,
  });
  const getSkeletonLineStyle = (col: Column<T>, colIndex: number): React.CSSProperties => {
    const pixelWidth = parsePixelWidth(normalizeColumnWidth(col.width))
      ?? parsePixelWidth(col.minWidth)
      ?? parsePixelWidth(col.maxWidth);

    if (pixelWidth !== null) {
      return {
        width: `${Math.max(32, Math.min(pixelWidth - 20, 220))}px`,
        maxWidth: '100%',
      };
    }

    return {
      width: colIndex === 0 ? '3rem' : 'min(100%, 12rem)',
      maxWidth: '100%',
    };
  };
  const shouldShowSecondarySkeletonLine = (col: Column<T>) => {
    const pixelWidth = parsePixelWidth(normalizeColumnWidth(col.width)) ?? parsePixelWidth(col.minWidth);
    return pixelWidth === null || pixelWidth >= 180;
  };
  const tableStyle: React.CSSProperties = {
    tableLayout: columnLayout,
    minWidth: tableWidth === 'full'
      ? tableMinWidth ? `max(100%, ${tableMinWidth})` : '100%'
      : tableMinWidth,
  };

  React.useEffect(() => {
    if (previousSkeletonVisibleRef.current && !showLoadingSkeleton) {
      setContentFadeIn(true);

      if (contentFadeTimerRef.current !== null) {
        window.clearTimeout(contentFadeTimerRef.current);
      }

      contentFadeTimerRef.current = window.setTimeout(() => {
        setContentFadeIn(false);
        contentFadeTimerRef.current = null;
      }, CONTENT_FADE_IN_MS);
    }

    previousSkeletonVisibleRef.current = showLoadingSkeleton;
  }, [showLoadingSkeleton]);

  React.useEffect(() => () => {
    if (contentFadeTimerRef.current !== null) {
      window.clearTimeout(contentFadeTimerRef.current);
    }
  }, []);

  return (
    <div
      ref={tableRootRef}
      className={cn(
        'admin-data-table relative flex flex-col overflow-hidden rounded-[var(--admin-radius-panel)] border bg-[var(--admin-surface)]',
        className
      )}
      style={{
        flex: shouldHonorFixedHeight ? '0 0 auto' : undefined,
        height: measuredViewportHeight,
        boxShadow: 'var(--admin-shadow-panel)',
        borderColor: 'var(--admin-border)',
      }}
    >
      {hasToolbar ? (
        toolbar ?? (
          <DataTableToolbar
            search={search}
            controls={filters || actions ? <>{filters}{actions}</> : undefined}
            controlCount={toolbarControlCount}
          />
        )
      ) : null}

      <div
        className={cn(
          'overflow-auto',
          (!shouldHonorFixedHeight || measuredViewportHeight) && 'min-h-0 flex-1',
          !measuredViewportHeight && shouldUseDefaultResponsiveHeight && (isMobileViewport ? 'min-h-0 flex-1' : 'h-[72dvh]')
        )}
        style={{
          height: resolvedViewportHeight,
          maxHeight,
          minHeight: resolvedViewportMinHeight,
        }}
      >
        <table
          className={cn(
            columnLayout === 'fixed' ? 'table-fixed' : 'table-auto',
            'border-separate border-spacing-0 text-sm',
            tableWidth === 'content' ? 'w-max' : 'w-full'
          )}
          style={tableStyle}
        >
          <colgroup>
            {onSelectionChange ? <col style={{ width: '48px' }} /> : null}
            {columns.map((col, index) => (
              <col key={`${col.header}-col-${index}`} className={col.hideBelowMd ? 'hidden md:table-column' : undefined} style={getColumnStyle(col)} />
            ))}
          </colgroup>

          <thead className={stickyHeader ? 'sticky top-0 z-20' : undefined}>
            <tr
              className="bg-secondary text-foreground"
              style={{
                boxShadow: '0 1px 0 var(--admin-border)',
              }}
            >
              {onSelectionChange ? (
                <th className="w-12 px-4 py-4">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={!!isAllSelected}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate = !!selectedIds && selectedIds.length > 0 && !isAllSelected;
                        }
                      }}
                      onChange={handleSelectAll}
                      className="h-4 w-4 rounded accent-primary"
                      style={{ borderColor: 'var(--admin-border-strong)' }}
                      aria-label="Select all rows"
                    />
                  </div>
                </th>
              ) : null}

              {columns.map((col, index) => {
                const sortField = col.sortField || (typeof col.accessorKey === 'string' ? col.accessorKey : undefined);
                const isSortable = Boolean(col.sortable && sortField && sorting);

                return (
                  <th
                    key={`${col.header}-${index}`}
                    className={cn(
                      headerCellPaddingClass,
                      'text-left text-sm font-semibold',
                      col.hideBelowMd && 'hidden md:table-cell',
                      col.className
                    )}
                    style={getColumnStyle(col)}
                    scope="col"
                    aria-sort={isSortable && sorting && sorting.field === sortField
                      ? (sorting.direction === 'asc' ? 'ascending' : 'descending')
                      : undefined}
                  >
                    {isSortable && sortField ? (
                      <button
                        type="button"
                        onClick={() => sorting?.onSort(sortField)}
                        className="inline-flex min-h-6 items-center gap-2 rounded-sm text-left hover:text-primary"
                      >
                        {col.header}
                        {getSortIcon(sortField)}
                      </button>
                    ) : col.header}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className={contentFadeIn ? 'ui-table-content-fadein' : undefined}>
            {showLoadingSkeleton ? (
              Array.from({ length: 8 }).map((_, rowIndex) => (
                <tr key={`skeleton-${rowIndex}`} style={{ borderBottom: '1px solid var(--admin-border)' }}>
                  {onSelectionChange ? (
                    <td className="px-4 py-4">
                      <LoadingSkeleton animateOut={skeletonState.isFading} className="mx-auto h-4 w-4 rounded" />
                    </td>
                  ) : null}
                  {columns.map((col, colIndex) => (
                    <td key={`${col.header}-skeleton-${colIndex}`} className={cn(bodyCellPaddingClass, col.hideBelowMd && 'hidden md:table-cell', col.className)} style={getColumnStyle(col)}>
                      <div className={shouldShowSecondarySkeletonLine(col) ? 'space-y-2' : undefined}>
                        <div style={getSkeletonLineStyle(col, colIndex)}>
                          <LoadingSkeleton animateOut={skeletonState.isFading} className="h-3 w-full" />
                        </div>
                        {shouldShowSecondarySkeletonLine(col) ? (
                          <div style={{ width: 'min(100%, 8rem)', maxWidth: '100%' }}>
                            <LoadingSkeleton animateOut={skeletonState.isFading} className="h-3 w-full" />
                          </div>
                        ) : null}
                      </div>
                    </td>
                  ))}
                </tr>
              ))
            ) : data.length > 0 ? (
              data.map((item, rowIndex) => {
                const key = getKey(item);
                const isSelected = selectedIds?.includes(key);

                return (
                  <tr
                    key={key}
                    className={cn(
                      'group transition-colors [&:not(:last-child)>td]:border-b [&>td]:border-border',
                      isSelected ? 'bg-primary-soft' : 'even:bg-background/70 hover:bg-primary-soft/70 focus-within:bg-primary-soft/70',
                      onRowClick && 'cursor-pointer'
                    )}
                    onClick={onRowClick ? () => onRowClick(item) : undefined}
                  >
                    {onSelectionChange ? (
                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            checked={!!isSelected}
                            onChange={() => handleSelectRow(key)}
                            onClick={(e) => e.stopPropagation()}
                            className="h-4 w-4 rounded accent-primary"
                            style={{ borderColor: 'var(--admin-border-strong)' }}
                            aria-label="Select row"
                          />
                        </div>
                      </td>
                    ) : null}
                    {columns.map((col, colIndex) => (
                      <td
                        key={`${String(key)}-${colIndex}`}
                        className={cn(bodyCellPaddingClass, 'align-middle text-muted-foreground', col.hideBelowMd && 'hidden md:table-cell', col.className)}
                        style={getColumnStyle(col)}
                      >
                        {col.render
                          ? col.render(item, rowIndex)
                          : (col.accessorKey ? String(item[col.accessorKey] ?? '') : '')}
                      </td>
                    ))}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={totalColumns} className="px-6 py-16 text-center">
                  <div className="mx-auto max-w-sm">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <ArrowUpDown className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-medium text-[var(--admin-text)]">{emptyMessage}</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pagination ? (
        <DataTablePaginationFooter
          currentPage={pagination.currentPage}
          totalPages={totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          pageSizeOptions={pagination.pageSizeOptions}
          onPageChange={pagination.onPageChange}
          onPageSizeChange={pagination.onPageSizeChange}
          isLoading={showLoadingSkeleton}
          hasData={data.length > 0}
          selectedCount={selectedIds?.length || 0}
          className={stickyFooter ? 'bg-secondary' : 'bg-card'}
          style={{
            borderColor: 'var(--admin-border)',
          }}
        />
      ) : null}
    </div>
  );
}
