'use client';

import * as React from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/Label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface DatePickerProps {
  value?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
  min?: string;
  max?: string;
  label?: string;
  helpText?: string;
  error?: boolean;
  errorMessage?: string;
  className?: string;
  id?: string;
}

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  onBlur,
  placeholder = 'Select date',
  required,
  min,
  max,
  label,
  helpText,
  error,
  errorMessage,
  className = '',
  id,
}) => {
  const [open, setOpen] = React.useState(false);

  // Convert string value (YYYY-MM-DD) to Date object
  // Parse the date string directly to avoid timezone issues
  const dateValue = React.useMemo(() => {
    if (!value) return undefined;
    try {
      // Parse YYYY-MM-DD format directly to avoid timezone conversion issues
      const [year, month, day] = value.split('-').map(Number);
      if (year && month && day) {
        const date = new Date(year, month - 1, day);
        // Validate the date is correct
        if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
          return date;
        }
      }
      return undefined;
    } catch {
      return undefined;
    }
  }, [value]);

  // Convert min/max to Date objects for validation
  const minDate = React.useMemo(() => {
    if (!min) return undefined;
    try {
      const [year, month, day] = min.split('-').map(Number);
      if (year && month && day) {
        return new Date(year, month - 1, day);
      }
      return undefined;
    } catch {
      return undefined;
    }
  }, [min]);

  const maxDate = React.useMemo(() => {
    if (!max) return undefined;
    try {
      const [year, month, day] = max.split('-').map(Number);
      if (year && month && day) {
        return new Date(year, month - 1, day);
      }
      return undefined;
    } catch {
      return undefined;
    }
  }, [max]);

  const handleDateSelect = (date: Date | undefined) => {
    if (date) {
      // Convert Date to YYYY-MM-DD string format using local date components
      // This avoids timezone conversion issues
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const dateString = `${year}-${month}-${day}`;
      onChange?.(dateString);
      setOpen(false);
      onBlur?.();
    }
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {label && (
        <Label htmlFor={id} className="text-sm font-medium text-[var(--text-primary)]">
          {label} {required && <span className="text-[var(--error)]">*</span>}
        </Label>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            id={id}
            className={cn(
              "w-full justify-between font-normal bg-[var(--bg-secondary)] text-[var(--text-primary)] border-[var(--border-subtle)]",
              !dateValue && "text-[var(--text-muted)]",
              error && "border-[var(--error)]"
            )}
          >
            {dateValue ? (() => {
              const day = String(dateValue.getDate()).padStart(2, '0');
              const month = String(dateValue.getMonth() + 1).padStart(2, '0');
              const year = String(dateValue.getFullYear()).slice(-2);
              return `${day}-${month}-${year}`;
            })() : placeholder}
            <ChevronDownIcon className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto overflow-hidden p-0 !z-[102]" align="start">
          <Calendar
            mode="single"
            selected={dateValue}
            captionLayout="dropdown"
            onSelect={handleDateSelect}
            disabled={(date) => {
              if (minDate && date < minDate) return true;
              if (maxDate && date > maxDate) return true;
              return false;
            }}
            fromYear={1970}
            toYear={2050}
            initialFocus
          />
        </PopoverContent>
      </Popover>
      {error && errorMessage && (
        <p className="text-xs text-[var(--error)]">{errorMessage}</p>
      )}
      {helpText && !error && (
        <p className="text-xs text-[var(--text-muted)]">{helpText}</p>
      )}
    </div>
  );
};

