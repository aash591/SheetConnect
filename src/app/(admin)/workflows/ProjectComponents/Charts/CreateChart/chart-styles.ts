'use client';

import { useSyncExternalStore } from 'react';

export const chartTooltipStyle = {
  backgroundColor: 'hsl(var(--popover))',
  color: 'hsl(var(--popover-foreground))',
  border: '1px solid hsl(var(--border))',
  borderRadius: '6px',
  fontSize: '13px',
  boxShadow: '0 4px 12px rgb(0 0 0 / 0.15)',
};

export const chartSeriesColors = [
  'hsl(var(--chart-1))', '#668cbe', '#c2913d', '#9179b8', '#5497a2',
  '#b87760', '#a95f84', '#839250', '#597990', '#c18a9c',
  '#719c8c', '#a49471', '#919c96',
];

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

function subscribeToReducedMotion(listener: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

export function useReducedChartMotion() {
  return useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );
}
