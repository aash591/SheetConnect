import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Shows a chart preview in the editor's side pane when there is one, and in line with
 * the controls otherwise. A portal keeps it wired to the same state either way.
 */
export function PreviewSlot({ target, children }: { target?: HTMLElement | null; children: ReactNode }) {
  const preview = (
    <section className="min-w-0 space-y-2" aria-label="Chart preview">
      <h2 data-chart-preview-heading tabIndex={-1} className="text-sm font-semibold text-foreground">Preview</h2>
      {children}
    </section>
  );
  return target ? createPortal(preview, target) : preview;
}
