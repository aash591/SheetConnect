'use client';

import { useCallback, useSyncExternalStore } from 'react';

export const DEFAULT_TABLE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
export const DEFAULT_TABLE_PAGE_SIZE = 50;
const PAGE_SIZE_CHANGE = 'sheetconnect:table-page-size-change';
const unsavedPageSizes = new Map<string, number>();

function readStoredPageSize(storageKey: string, options: readonly number[]) {
  const unsavedSize = unsavedPageSizes.get(storageKey);
  if (unsavedSize !== undefined) return unsavedSize;

  try {
    const storedValue = Number(window.localStorage.getItem(storageKey));
    return options.includes(storedValue) ? storedValue : DEFAULT_TABLE_PAGE_SIZE;
  } catch {
    return DEFAULT_TABLE_PAGE_SIZE;
  }
}

function subscribeToPageSize(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(PAGE_SIZE_CHANGE, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(PAGE_SIZE_CHANGE, listener);
  };
}

export function usePersistentTablePageSize(storageKey: string, options: readonly number[] = DEFAULT_TABLE_PAGE_SIZE_OPTIONS) {
  const readPageSize = useCallback(() => readStoredPageSize(storageKey, options), [storageKey, options]);
  const storedSize = useSyncExternalStore(subscribeToPageSize, readPageSize, () => null);

  const setPageSize = useCallback((size: number) => {
    if (!options.includes(size)) return;

    try {
      window.localStorage.setItem(storageKey, String(size));
      unsavedPageSizes.delete(storageKey);
    } catch {
      unsavedPageSizes.set(storageKey, size);
    }
    window.dispatchEvent(new Event(PAGE_SIZE_CHANGE));
  }, [storageKey, options]);

  return [storedSize ?? DEFAULT_TABLE_PAGE_SIZE, setPageSize, storedSize !== null] as const;
}
