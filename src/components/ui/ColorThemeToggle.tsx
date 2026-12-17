'use client';

import { Moon, Sun } from 'lucide-react';
import {
  updateThemePreference,
  useDarkTheme,
} from '@/components/providers/ColorThemeProvider';

export function ColorThemeToggle() {
  const dark = useDarkTheme();
  const Icon = dark ? Sun : Moon;
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => updateThemePreference(dark ? 'light' : 'dark')}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground transition-colors hover:bg-primary-soft hover:text-primary motion-reduce:transition-none"
    >
      <Icon aria-hidden="true" className="size-[18px]" />
    </button>
  );
}
