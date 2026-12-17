'use client';

import { useId, useState } from 'react';
import { Download, CalendarIcon } from 'lucide-react';
import { type DateRange } from 'react-day-picker';
import { format } from 'date-fns';
import { Button } from '@/components/ui/Button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Modal, ModalButtonPrimary, ModalButtonSecondary, ModalError } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

/**
 * Reusable Export Dialog Component
 * Used for exporting data to Excel with date range filtering
 * 
 * Features:
 * - Date range selection (optional)
 * - Shows current view settings (sort, filters, search)
 * - Loading state during export
 * - Auto-cleanup on close
 * 
 * Note: Parent component must handle the actual export logic and filename generation
 */

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (dateFrom: string, dateTo: string) => Promise<void>;
  title?: string;
  dateRangeLabel?: string;
  currentFilters?: {
    label: string;
    value: string;
  }[];
  maxRecords?: number;
}

export function ExportDialog({
  isOpen,
  onClose,
  onExport,
  title = 'Export to Excel',
  dateRangeLabel = 'Date range (optional)',
  currentFilters = [],
  maxRecords = 10000
}: ExportDialogProps) {
  const id = useId();
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    setError(false);
    try {
      // Convert DateRange to string format (YYYY-MM-DD) using local timezone
      const formatDateToString = (date: Date): string => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const dateFrom = dateRange?.from ? formatDateToString(dateRange.from) : '';
      const dateTo = dateRange?.to ? formatDateToString(dateRange.to) : '';

      await onExport(dateFrom, dateTo);
      // Reset filters after successful export
      setDateRange(undefined);
    } catch (error) {
      console.error('Export error:', error);
      setError(true);
    } finally {
      setExporting(false);
    }
  };

  const handleClose = () => {
    if (exporting) return;
    setError(false);
    setDateRange(undefined);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={title}
      footer={
        <>
          <ModalButtonSecondary onClick={handleClose} disabled={exporting}>Cancel</ModalButtonSecondary>
          <ModalButtonPrimary onClick={handleExport} loading={exporting} loadingText="Exporting...">
            <Download aria-hidden="true" className="size-4" /> Export
          </ModalButtonPrimary>
        </>
      }
    >
      <div className="space-y-3">
        {error && <ModalError>Export failed. Try again.</ModalError>}
        {currentFilters.length > 0 && (
          <section className="rounded-md border border-border bg-background px-3 py-2.5">
            <h3 className="text-sm font-semibold text-foreground">Current filters</h3>
            <dl className="mt-1.5 space-y-1 text-sm">
              {currentFilters.map(filter => (
                <div key={filter.label} className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{filter.label}</dt>
                  <dd className="font-medium text-foreground">{filter.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <div className="space-y-1.5">
          <h3 id={`${id}-range`} className="text-sm font-medium text-foreground">{dateRangeLabel}</h3>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                aria-labelledby={`${id}-range ${id}-value`}
                aria-describedby={`${id}-help`}
                disabled={exporting}
                className={cn('h-9 w-full justify-start gap-2 font-normal', !dateRange && 'text-muted-foreground')}
              >
                <CalendarIcon aria-hidden="true" className="size-4 shrink-0" />
                <span id={`${id}-value`} className="truncate">
                  {dateRange?.from
                    ? [dateRange.from, dateRange.to].filter((date): date is Date => Boolean(date)).map(date => format(date, 'd MMM y')).join(' \u2013 ')
                    : 'Choose dates'}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="max-h-[var(--radix-popover-content-available-height)] w-auto max-w-[calc(100vw-1.5rem)] overflow-auto p-0 motion-reduce:animate-none"
              align="start"
            >
              <Calendar
                initialFocus
                mode="range"
                defaultMonth={dateRange?.from}
                selected={dateRange}
                onSelect={setDateRange}
                numberOfMonths={2}
                disabled={{ after: new Date() }}
              />
            </PopoverContent>
          </Popover>
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            Leave dates empty to export up to {maxRecords.toLocaleString()} records.
          </p>
        </div>
      </div>
    </Modal>
  );
}
