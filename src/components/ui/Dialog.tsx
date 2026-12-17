'use client';

import React, { createContext, useContext, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

const DialogPortalContext = createContext<HTMLDivElement | null>(null);

export function useDialogPortalTarget() {
  return useContext(DialogPortalContext);
}

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
  closeOnBackdropClick?: boolean;
  hasDescription?: boolean;
  className?: string;
}

const Dialog = ({
  open,
  onOpenChange,
  children,
  closeOnBackdropClick = true,
  hasDescription = true,
  className,
}: DialogProps) => {
  const openerRef = useRef<HTMLElement | null>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);

  return (
    <DialogPrimitive.Root open={Boolean(open)} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-black/55 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">
          <div className="flex min-h-full items-center justify-center p-3 sm:p-6">
            <DialogPrimitive.Content
              ref={setPortalTarget}
              data-dialog
              aria-modal="true"
              {...(!hasDescription && { 'aria-describedby': undefined })}
              className={cn("w-full min-w-0 max-w-lg focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring", className)}
              onPointerDownOutside={event => {
                if (!closeOnBackdropClick) event.preventDefault();
              }}
              onEscapeKeyDown={event => {
                if (portalTarget?.querySelector('[data-dialog-escape-layer]')) {
                  event.preventDefault();
                }
              }}
              onOpenAutoFocus={event => {
                const activeElement = document.activeElement;
                openerRef.current = activeElement instanceof HTMLElement ? activeElement : null;
                const preferred = (event.target as HTMLElement | null)?.querySelector<HTMLElement>('[data-dialog-initial-focus]:not(:disabled)');
                if (preferred) {
                  event.preventDefault();
                  preferred.focus({ preventScroll: true });
                }
              }}
              onCloseAutoFocus={event => {
                const opener = openerRef.current;
                if (opener?.isConnected) {
                  event.preventDefault();
                  opener.focus({ preventScroll: true });
                }
              }}
            >
              <DialogPortalContext.Provider value={portalTarget}>
                {children}
              </DialogPortalContext.Provider>
            </DialogPrimitive.Content>
          </div>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
}

const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  ({ className, size = 'md', children, ...props }, ref) => {
    const sizeClasses = {
      sm: "max-w-sm",
      md: "max-w-md",
      lg: "max-w-lg",
      xl: "max-w-xl",
      '2xl': "max-w-2xl",
      'full': "max-w-[calc(100vw-2rem)]",
    };

    return (
      <div
        ref={ref}
        className={cn(
          "relative grid max-h-[calc(100dvh-1.5rem)] w-full min-w-0 gap-3 overflow-y-auto overscroll-contain rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg sm:max-h-[calc(100dvh-3rem)] sm:px-5",
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

DialogContent.displayName = "DialogContent";

export type DialogHeaderProps = React.HTMLAttributes<HTMLDivElement>;

const DialogHeader = React.forwardRef<HTMLDivElement, DialogHeaderProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex flex-col gap-1.5 text-left", className)}
      {...props}
    />
  )
);

DialogHeader.displayName = "DialogHeader";

export type DialogFooterProps = React.HTMLAttributes<HTMLDivElement>;

const DialogFooter = React.forwardRef<HTMLDivElement, DialogFooterProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3", className)}
      {...props}
    />
  )
);

DialogFooter.displayName = "DialogFooter";

export type DialogTitleProps = React.HTMLAttributes<HTMLHeadingElement>;

const DialogTitle = React.forwardRef<HTMLHeadingElement, DialogTitleProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Title
      ref={ref}
      className={cn("text-lg font-semibold leading-snug text-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
);

DialogTitle.displayName = "DialogTitle";

export type DialogDescriptionProps = React.HTMLAttributes<HTMLParagraphElement>;

const DialogDescription = React.forwardRef<HTMLParagraphElement, DialogDescriptionProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Description
      ref={ref}
      className={cn("text-sm leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  )
);

DialogDescription.displayName = "DialogDescription";

export type DialogCloseProps = React.ButtonHTMLAttributes<HTMLButtonElement>;

const DialogClose = React.forwardRef<HTMLButtonElement, DialogCloseProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Close
      type="button"
      ref={ref}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50",
        className
      )}
      {...props}
    >
      <X aria-hidden="true" className="size-4" />
      <span className="sr-only">Close</span>
    </DialogPrimitive.Close>
  )
);

DialogClose.displayName = "DialogClose";

export {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
};
