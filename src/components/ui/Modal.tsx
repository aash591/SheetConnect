'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogClose, DialogDescription, DialogTitle } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    icon?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
    showCloseButton?: boolean;
    hideHeader?: boolean;
    className?: string;
    headerClassName?: string;
    titleClassName?: string;
    descriptionClassName?: string;
    contentClassName?: string;
    footerClassName?: string;
    noPadding?: boolean;
}

interface ModalButtonProps {
    children: ReactNode;
    onClick?: () => void;
    type?: 'button' | 'submit';
    variant?: 'primary' | 'secondary' | 'danger';
    disabled?: boolean;
    loading?: boolean;
    loadingText?: string;
    className?: string;
}

// Size mappings
const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
};

export function Modal({
    isOpen,
    onClose,
    title,
    description,
    icon,
    children,
    footer,
    size = 'md',
    showCloseButton = true,
    hideHeader = false,
    className,
    headerClassName,
    titleClassName,
    descriptionClassName,
    contentClassName,
    footerClassName,
    noPadding = false,
}: ModalProps) {
    return (
        <Dialog
            open={isOpen}
            onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}
            hasDescription={Boolean(description)}
            className={cn(
                'flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-lg sm:max-h-[calc(100dvh-3rem)]',
                sizeClasses[size],
                className,
            )}
        >
            {hideHeader ? (
                <>
                    <DialogTitle className="sr-only">{title}</DialogTitle>
                    {description && <DialogDescription className="sr-only">{description}</DialogDescription>}
                </>
            ) : (
                <div className={cn('flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-2.5 sm:px-5', headerClassName)}>
                    <div className="flex min-w-0 items-start gap-2.5">
                        {icon && <span aria-hidden="true" className="mt-0.5 shrink-0 text-primary">{icon}</span>}
                        <div className="min-w-0">
                            <DialogTitle className={titleClassName}>{title}</DialogTitle>
                            {description && (
                                <DialogDescription className={cn('mt-1', descriptionClassName)}>
                                    {description}
                                </DialogDescription>
                            )}
                        </div>
                    </div>
                    {showCloseButton && <DialogClose className="-my-1 -mr-1" />}
                </div>
            )}

            <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', !noPadding && 'px-4 py-3 sm:px-5', contentClassName)}>
                {children}
            </div>

            {footer && (
                <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-4 py-2.5 sm:px-5', footerClassName)}>
                    {footer}
                </div>
            )}
        </Dialog>
    );
}

function ModalButton({
    children,
    onClick,
    type = 'button',
    variant,
    disabled,
    loading,
    loadingText,
    className,
}: ModalButtonProps) {
    return (
        <Button
            type={type}
            onClick={onClick}
            variant={variant === 'secondary' ? 'outline' : variant === 'danger' ? 'destructive' : 'default'}
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            className={cn('h-auto min-h-9 min-w-0 max-w-full gap-2 whitespace-normal px-4 py-1.5 text-center leading-snug', className)}
        >
            {loading && (
                <span aria-hidden="true" className="size-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
            )}
            {loading ? loadingText || 'Working...' : children}
        </Button>
    );
}

export function ModalButtonPrimary(props: ModalButtonProps) {
    return <ModalButton {...props} variant="primary" />;
}

export function ModalButtonSecondary(props: ModalButtonProps) {
    return <ModalButton {...props} variant="secondary" />;
}

export function ModalButtonDanger(props: ModalButtonProps) {
    return <ModalButton {...props} variant="danger" />;
}

// Form Field Components for consistency
export function ModalField({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn("space-y-1.5", className)}>{children}</div>;
}

export function ModalLabel({ children, htmlFor, required }: { children: ReactNode; htmlFor?: string; required?: boolean }) {
    return (
        <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
            {children}
            {required && <span aria-hidden="true" className="ml-0.5 text-status-red">*</span>}
        </label>
    );
}

export function ModalError({ children }: { children: ReactNode }) {
    return (
        <div role="alert" className="rounded-md border border-[var(--error-border)] bg-[var(--error-surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--error-text)]">
            {children}
        </div>
    );
}

export function ModalFields({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn("space-y-3", className)}>{children}</div>;
}
