'use client';

import * as React from 'react';
import { Pipette } from 'lucide-react';
import { cn } from '@/lib/utils';

const DEFAULT_PALETTE = [
  '#C41E3A',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#6366F1',
];

function expandShortHex(value: string): string {
  if (!/^#[0-9a-fA-F]{3}$/.test(value)) return value;
  return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
}

function normalizeHex(value: string, fallback: string = '#C41E3A'): string {
  const normalizedFallback = /^#[0-9a-fA-F]{6}$/.test(fallback) ? fallback.toUpperCase() : '#C41E3A';
  const trimmed = value.trim();
  if (!trimmed) return normalizedFallback;

  const prefixed = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  const expanded = expandShortHex(prefixed);
  if (/^#[0-9a-fA-F]{6}$/.test(expanded)) {
    return expanded.toUpperCase();
  }
  return normalizedFallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safeHex = normalizeHex(hex, '#000000').slice(1);
  return {
    r: parseInt(safeHex.slice(0, 2), 16),
    g: parseInt(safeHex.slice(2, 4), 16),
    b: parseInt(safeHex.slice(4, 6), 16),
  };
}

function contrastTextColor(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 160 ? '#0F172A' : '#FFFFFF';
}

export interface ColorPickerProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
  palette?: string[];
}

export function ColorPicker({
  value,
  onChange,
  label = 'Color',
  className,
  disabled = false,
  palette = DEFAULT_PALETTE,
}: ColorPickerProps) {
  const safeColor = React.useMemo(() => normalizeHex(value), [value]);
  const [hexInput, setHexInput] = React.useState(safeColor);

  React.useEffect(() => {
    setHexInput(safeColor);
  }, [safeColor]);

  const commitHexInput = (nextValue: string) => {
    const normalized = normalizeHex(nextValue, safeColor);
    setHexInput(normalized);
    if (normalized !== safeColor) {
      onChange(normalized);
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
        {label}
      </label>

      <div className="flex items-center gap-2">
        <label
          className={cn(
            'relative flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 shadow-sm overflow-hidden flex-shrink-0',
            disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:scale-105 transition-transform'
          )}
          title="Choose color"
        >
          <span className="absolute inset-0" style={{ backgroundColor: safeColor }} />
          <Pipette className="relative w-4 h-4" style={{ color: contrastTextColor(safeColor) }} />
          <input
            type="color"
            value={safeColor}
            disabled={disabled}
            onChange={(event) => onChange(normalizeHex(event.target.value, safeColor))}
            className={cn(
              'absolute inset-0 h-full w-full opacity-0',
              disabled ? 'cursor-not-allowed' : 'cursor-pointer'
            )}
            aria-label="Choose color"
            title="Choose color"
          />
        </label>

        <input
          type="text"
          value={hexInput}
          disabled={disabled}
          onChange={(event) => setHexInput(event.target.value.toUpperCase())}
          onBlur={() => commitHexInput(hexInput)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitHexInput(hexInput);
            }
          }}
          placeholder="#C41E3A"
          className={cn(
            'h-8 w-28 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-700 uppercase tracking-wide focus:outline-none focus:border-slate-300 focus:bg-card transition-all',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {palette.map((color) => {
          const normalized = normalizeHex(color);
          const selected = normalized === safeColor;
          return (
            <button
              key={normalized}
              type="button"
              disabled={disabled}
              onClick={() => onChange(normalized)}
              className={cn(
                'h-5 w-5 rounded-full border transition-all',
                selected ? 'border-slate-900 scale-110' : 'border-slate-300',
                disabled ? 'opacity-50 cursor-not-allowed' : 'hover:scale-105'
              )}
              style={{ backgroundColor: normalized }}
              aria-label={`Select ${normalized}`}
              title={normalized}
            />
          );
        })}
      </div>
    </div>
  );
}
