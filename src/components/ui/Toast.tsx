'use client';

import { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useHasMounted } from '@/hooks/useHasMounted';
import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────
type ToastVariant = 'success' | 'error' | 'info' | 'warning';

interface Toast {
    id: string;
    message: string;
    variant: ToastVariant;
    duration: number;
}

interface ToastContextValue {
    toast: (message: string, variant?: ToastVariant, duration?: number) => void;
    success: (message: string, duration?: number) => void;
    error: (message: string, duration?: number) => void;
    info: (message: string, duration?: number) => void;
    warning: (message: string, duration?: number) => void;
}

// ─── Context ─────────────────────────────────────────────────────────────
const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
    const ctx = useContext(ToastContext);
    if (!ctx) {
        throw new Error('useToast must be used within a <ToastProvider>');
    }
    return ctx;
}

// ─── Styling helpers ─────────────────────────────────────────────────────
const variantConfig: Record<ToastVariant, {
    icon: typeof CheckCircle2;
    bg: string;
    border: string;
    text: string;
    iconColor: string;
    progressColor: string;
}> = {
    success: {
        icon: CheckCircle2,
        bg: 'bg-emerald-50',
        border: 'border-emerald-200',
        text: 'text-status-emerald',
        iconColor: 'text-status-emerald',
        progressColor: 'bg-emerald-400',
    },
    error: {
        icon: AlertCircle,
        bg: 'bg-red-50',
        border: 'border-red-200',
        text: 'text-status-red',
        iconColor: 'text-status-red',
        progressColor: 'bg-red-400',
    },
    info: {
        icon: Info,
        bg: 'bg-blue-50',
        border: 'border-blue-200',
        text: 'text-status-blue',
        iconColor: 'text-status-blue',
        progressColor: 'bg-blue-400',
    },
    warning: {
        icon: AlertTriangle,
        bg: 'bg-amber-50',
        border: 'border-amber-200',
        text: 'text-status-amber',
        iconColor: 'text-status-amber',
        progressColor: 'bg-amber-400',
    },
};

// ─── Single toast component ─────────────────────────────────────────────
function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
    const [isExiting, setIsExiting] = useState(false);
    const [isVisible, setIsVisible] = useState(false);
    const config = variantConfig[toast.variant];
    const Icon = config.icon;

    useEffect(() => {
        // Trigger enter animation on next frame
        requestAnimationFrame(() => setIsVisible(true));

        const timer = setTimeout(() => {
            setIsExiting(true);
            setTimeout(() => onDismiss(toast.id), 300);
        }, toast.duration);

        return () => clearTimeout(timer);
    }, [toast.id, toast.duration, onDismiss]);

    const handleDismiss = () => {
        setIsExiting(true);
        setTimeout(() => onDismiss(toast.id), 300);
    };

    return (
        <div
            className={`
                relative flex items-start gap-3 px-4 py-3 rounded-xl border shadow-lg backdrop-blur-sm
                transition-all duration-300 ease-out min-w-[320px] max-w-[420px]
                ${config.bg} ${config.border}
                ${isVisible && !isExiting
                    ? 'translate-x-0 opacity-100'
                    : 'translate-x-8 opacity-0'
                }
            `}
            role="alert"
        >
            {/* Icon */}
            <Icon className={`h-5 w-5 flex-shrink-0 mt-0.5 ${config.iconColor}`} />

            {/* Message */}
            <p className={`text-sm font-medium flex-1 ${config.text}`}>
                {toast.message}
            </p>

            {/* Close button */}
            <button
                onClick={handleDismiss}
                className="flex-shrink-0 p-0.5 rounded-md hover:bg-black/5 transition-colors"
                aria-label="Dismiss"
            >
                <X className={`h-4 w-4 ${config.text} opacity-50`} />
            </button>

            {/* Progress bar */}
            <div className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-black/5 overflow-hidden">
                <div
                    className={`h-full ${config.progressColor} rounded-full`}
                    style={{
                        animation: `toast-progress ${toast.duration}ms linear forwards`,
                    }}
                />
            </div>

            {/* Inline keyframes */}
            <style jsx>{`
                @keyframes toast-progress {
                    from { width: 100%; }
                    to { width: 0%; }
                }
            `}</style>
        </div>
    );
}

// ─── Provider ────────────────────────────────────────────────────────────
export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const idCounter = useRef(0);
    const mounted = useHasMounted();

    const dismissToast = useCallback((id: string) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const addToast = useCallback((message: string, variant: ToastVariant = 'info', duration = 4000) => {
        const id = `toast-${++idCounter.current}-${Date.now()}`;
        setToasts((prev) => [...prev, { id, message, variant, duration }]);
    }, []);

    const contextValue: ToastContextValue = {
        toast: addToast,
        success: useCallback((msg: string, dur?: number) => addToast(msg, 'success', dur), [addToast]),
        error: useCallback((msg: string, dur?: number) => addToast(msg, 'error', dur), [addToast]),
        info: useCallback((msg: string, dur?: number) => addToast(msg, 'info', dur), [addToast]),
        warning: useCallback((msg: string, dur?: number) => addToast(msg, 'warning', dur), [addToast]),
    };

    return (
        <ToastContext.Provider value={contextValue}>
            {children}
            {mounted && createPortal(
                <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-none">
                    {toasts.map((t) => (
                        <div key={t.id} className="pointer-events-auto">
                            <ToastItem toast={t} onDismiss={dismissToast} />
                        </div>
                    ))}
                </div>,
                document.body
            )}
        </ToastContext.Provider>
    );
}
