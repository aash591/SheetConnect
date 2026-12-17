'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  DARK_THEME_CHROME,
  LIGHT_THEME_CHROME,
  SYSTEM_THEME_QUERY,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from '@/lib/color-theme';

const THEME_CHANGE = 'sheetconnect:theme-change';

function readPreference(): ThemePreference {
  const preference = document.documentElement.dataset.themePreference;
  return preference === 'light' || preference === 'dark' ? preference : 'system';
}

export function isDarkTheme() {
  return document.documentElement.classList.contains('dark-mode');
}

function applyPreference(preference: ThemePreference) {
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  const dark = preference === 'dark' ||
    (preference === 'system' && window.matchMedia(SYSTEM_THEME_QUERY).matches);
  root.classList.toggle('dark-mode', dark);
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? DARK_THEME_CHROME : LIGHT_THEME_CHROME);
  window.dispatchEvent(new Event(THEME_CHANGE));
}

export function updateThemePreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Keep the choice for this page when the browser blocks storage.
  }
  applyPreference(preference);
}

export function subscribeToTheme(listener: () => void) {
  window.addEventListener(THEME_CHANGE, listener);
  return () => window.removeEventListener(THEME_CHANGE, listener);
}

export function useDarkTheme() {
  return useSyncExternalStore(subscribeToTheme, isDarkTheme, () => false);
}

export function ColorThemeSync() {
  useEffect(() => {
    const media = window.matchMedia(SYSTEM_THEME_QUERY);
    const onSystemChange = () => {
      if (readPreference() === 'system') applyPreference('system');
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        const saved = event.newValue;
        applyPreference(saved === 'light' || saved === 'dark' ? saved : 'system');
      }
    };

    applyPreference(readPreference());
    media.addEventListener('change', onSystemChange);
    window.addEventListener('storage', onStorage);
    return () => {
      media.removeEventListener('change', onSystemChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return null;
}
