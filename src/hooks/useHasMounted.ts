'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * True once the component has mounted on the client, false during SSR and hydration.
 * Use it to guard portals and other browser-only rendering without setting state in an effect.
 */
export function useHasMounted() {
    return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
