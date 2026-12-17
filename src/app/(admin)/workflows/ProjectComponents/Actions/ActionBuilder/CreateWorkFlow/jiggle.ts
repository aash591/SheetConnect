/** A short side-to-side shake that draws the eye to whatever needs fixing. */
export function jiggle(element: HTMLElement | null) {
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    element.animate(
        [0, -4, 4, -4, 4, 0].map(x => ({ transform: `translateX(${x}px)` })),
        { duration: 400, easing: 'ease-in-out' }
    );
}
