'use client';

import { useState, useCallback } from 'react';

interface UseModeTransitionOptions<T extends string> {
    initialMode: T;
    fadeOutDuration?: number;
    fadeInDelay?: number;
}

interface UseModeTransitionReturn<T extends string> {
    mode: T;
    displayMode: T;
    isTransitioning: boolean;
    handleModeChange: (newMode: T) => void;
    resetMode: (mode: T) => void;
}

/**
 * A reusable hook for smooth mode transitions with fade animations.
 * 
 * @param options - Configuration options
 * @param options.initialMode - The initial mode to start with
 * @param options.fadeOutDuration - Duration of fade out animation in ms (default: 150)
 * @param options.fadeInDelay - Delay before fade in starts in ms (default: 50)
 * 
 * @returns Object with mode state and transition handlers
 * 
 * @example
 * ```tsx
 * const { mode, displayMode, isTransitioning, handleModeChange } = useModeTransition({
 *     initialMode: 'view'
 * });
 * 
 * // Use displayMode for height animations (changes with mode)
 * // Use isTransitioning for fade animations
 * // Use handleModeChange to trigger smooth transitions
 * ```
 */
export function useModeTransition<T extends string>({
    initialMode,
    fadeOutDuration = 150,
    fadeInDelay = 50,
}: UseModeTransitionOptions<T>): UseModeTransitionReturn<T> {
    const [mode, setMode] = useState<T>(initialMode);
    const [displayMode, setDisplayMode] = useState<T>(initialMode);
    const [isTransitioning, setIsTransitioning] = useState(false);

    const handleModeChange = useCallback((newMode: T) => {
        if (newMode === mode) return;

        setIsTransitioning(true);

        // Fade out current content
        setTimeout(() => {
            setMode(newMode);
            setDisplayMode(newMode);

            // Fade in new content
            setTimeout(() => {
                setIsTransitioning(false);
            }, fadeInDelay);
        }, fadeOutDuration);
    }, [mode, fadeOutDuration, fadeInDelay]);

    const resetMode = useCallback((resetTo: T) => {
        setMode(resetTo);
        setDisplayMode(resetTo);
        setIsTransitioning(false);
    }, []);

    return {
        mode,
        displayMode,
        isTransitioning,
        handleModeChange,
        resetMode,
    };
}

/**
 * CSS classes for transitioning content
 */
export const transitionClasses = {
    /** Container that fades during transitions */
    container: (isTransitioning: boolean) =>
        `transition-opacity duration-200 ${isTransitioning ? 'opacity-0' : 'opacity-100'}`,

    /** Element that fades and scales during transitions */
    fadeScale: (isTransitioning: boolean) =>
        `transition-all duration-200 ${isTransitioning ? 'opacity-0 scale-90' : 'opacity-100 scale-100'}`,

    /** Element that fades and slides during transitions */
    fadeSlide: (isTransitioning: boolean) =>
        `transition-all duration-200 ${isTransitioning ? 'opacity-0 translate-x-2' : 'opacity-100 translate-x-0'}`,
};
