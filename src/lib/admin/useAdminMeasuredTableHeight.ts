'use client';

import { useEffect, useRef, useState } from 'react';

const VIEWPORT_BOTTOM_GAP = 12;
const MINIMUM_TABLE_HEIGHT = 280;

export function useAdminMeasuredTableHeight<T extends HTMLElement>({
  enabled,
}: {
  enabled: boolean;
}) {
  const panelRef = useRef<T>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState<string>();

  useEffect(() => {
    if (!enabled) return;

    const measure = () => {
      setIsMobileViewport(window.innerWidth < 640);

      if (!panelRef.current) return;

      const top = panelRef.current.getBoundingClientRect().top;
      const availableHeight = window.innerHeight - top - VIEWPORT_BOTTOM_GAP;
      setMeasuredHeight(`${Math.max(MINIMUM_TABLE_HEIGHT, Math.floor(availableHeight))}px`);
    };

    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);

    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [enabled]);

  // Reported as undefined while disabled instead of clearing the stored measurement in an effect
  return { panelRef, isMobileViewport, measuredHeight: enabled ? measuredHeight : undefined };
}
