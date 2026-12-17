'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { ModalButtonDanger, ModalError } from '@/components/ui/Modal';
import { AlertTriangle } from 'lucide-react';

interface DeleteConfirmationDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  itemName: string;
  isDeleting?: boolean;
  error?: string | null;
  children?: React.ReactNode;
  warningMessage?: string;
}

export function DeleteConfirmationDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description = "This action cannot be undone.",
  itemName,
  isDeleting = false,
  error = null,
  children,
  warningMessage = "All associated data will be permanently deleted."
}: DeleteConfirmationDialogProps) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={open => { if (!open && !isDeleting) onClose(); }}
      closeOnBackdropClick={!isDeleting}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description || warningMessage}</DialogDescription>
        </DialogHeader>

        {children}
        {error && <ModalError>{error}</ModalError>}
        {description && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-status-amber">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p>{warningMessage}</p>
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isDeleting}
            data-dialog-initial-focus
            className="h-9"
          >
            Cancel
          </Button>
          <ModalButtonDanger onClick={onConfirm} loading={isDeleting} loadingText="Working...">
            {title.toLowerCase().startsWith('remove') ? 'Remove' : 'Delete'} {itemName.toLowerCase()}
          </ModalButtonDanger>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Reusable data display card component
interface DataCardProps {
  title?: string;
  data: Record<string, string | number | null | undefined>;
  className?: string;
}

export function DeleteDataCard({ title = "Details", data, className = "" }: DataCardProps) {
  return (
    <div className={`space-y-2 rounded-md border border-border bg-background p-3 ${className}`}>
      {title && <h3 className="text-sm font-semibold text-foreground">{title}</h3>}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {Object.entries(data).map(([key, value]) => (
          <div key={key} className="min-w-0">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="font-medium text-foreground [overflow-wrap:anywhere]">
              {value ?? 'N/A'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

