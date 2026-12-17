import { ChevronDown, Search, Check, Loader2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { FormFieldProps } from './types';
import { cn } from '@/lib/utils';
import { useState, useMemo, useEffect, useCallback, useRef, useId } from 'react';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from "@/components/ui/RadioGroup";
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';

// Page size for pagination
const PAGE_SIZE = 25;
// Debounce delay for server-side search
const SEARCH_DEBOUNCE_MS = 300;
// Used to pick a stable initial popover side on open
const ESTIMATED_POPOVER_HEIGHT = 280;
const MAX_RESULTS_VIEWPORT_HEIGHT = 220;

interface PaginatedOptionsState {
    options: string[];
    page: number;
    totalCount: number;
    hasMore: boolean;
    loading: boolean;
    loadingMore: boolean;
}

export function SingleSelectInput({ field, value, onChange, projectId, publicFormSlug, workflowId, taskId }: FormFieldProps) {
    const optionsId = useId();
    const [open, setOpen] = useState(false);
    const [popoverSide, setPopoverSide] = useState<'top' | 'bottom'>('bottom');
    const [searchQuery, setSearchQuery] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const resultsContentRef = useRef<HTMLDivElement | null>(null);
    const resultsViewportRef = useRef<HTMLDivElement | null>(null);
    const heightAnimationFrameRef = useRef<number | null>(null);
    const prevHeightRef = useRef<number | null>(null);

    // Server-side pagination state
    const [serverState, setServerState] = useState<PaginatedOptionsState>({
        options: [],
        page: 1,
        totalCount: 0,
        hasMore: false,
        loading: false,
        loadingMore: false,
    });

    // Client-side pagination for manual options
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    // Abort controller for cancelling requests
    const abortControllerRef = useRef<AbortController | null>(null);
    const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    // Extract config properties
    const dataSourceType = field.dataSourceType || field.config?.dataSourceType;
    const sourceTableId = field.sourceTableId || field.config?.sourceTableId;
    const sourceColumnId = field.sourceColumnId || field.config?.sourceColumnId;
    const displayStyle = field.displayStyle || field.config?.displayStyle || 'search';
    const radioStyle = field.radioStyle || field.config?.radioStyle || 'default';
    const isDropdownStyle = displayStyle === 'search' || displayStyle === 'dropdown';

    // Manual options from field config
    const rawOptions = field.options || field.config?.options;
    const manualOptions = Array.isArray(rawOptions) ? rawOptions : [];

    // Check if using table source (server-side pagination)
    const isTableSource = dataSourceType === 'table' && sourceTableId && sourceColumnId;

    const shouldPreventMobileSearchAutofocus = useCallback(() => {
        if (typeof window === 'undefined') return false;
        return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    }, []);

    const resolvePopoverSide = useCallback((): 'top' | 'bottom' => {
        if (typeof window === 'undefined' || !triggerRef.current) return 'bottom';

        const rect = triggerRef.current.getBoundingClientRect();
        const spaceAbove = rect.top;
        const spaceBelow = window.innerHeight - rect.bottom;

        if (spaceBelow >= ESTIMATED_POPOVER_HEIGHT) return 'bottom';
        if (spaceAbove >= ESTIMATED_POPOVER_HEIGHT) return 'top';
        return spaceBelow >= spaceAbove ? 'bottom' : 'top';
    }, []);

    const syncResultsViewportHeight = useCallback((animate: boolean = false) => {
        if (!resultsContentRef.current || !resultsViewportRef.current) return;

        const viewport = resultsViewportRef.current;
        const nextHeight = Math.min(
            resultsContentRef.current.scrollHeight,
            MAX_RESULTS_VIEWPORT_HEIGHT
        );

        if (!animate) {
            viewport.style.height = `${nextHeight}px`;
            prevHeightRef.current = nextHeight;
            return;
        }

        const currentHeight = prevHeightRef.current !== null
            ? prevHeightRef.current
            : Math.round(viewport.getBoundingClientRect().height);

        if (currentHeight === nextHeight) return;

        if (heightAnimationFrameRef.current !== null) {
            cancelAnimationFrame(heightAnimationFrameRef.current);
            heightAnimationFrameRef.current = null;
        }

        viewport.style.height = `${currentHeight}px`;

        heightAnimationFrameRef.current = requestAnimationFrame(() => {
            heightAnimationFrameRef.current = requestAnimationFrame(() => {
                viewport.style.height = `${nextHeight}px`;
                prevHeightRef.current = nextHeight;
                heightAnimationFrameRef.current = null;
            });
        });
    }, []);

    useEffect(() => {
        if (!open || !isDropdownStyle) {
            if (heightAnimationFrameRef.current !== null) {
                cancelAnimationFrame(heightAnimationFrameRef.current);
                heightAnimationFrameRef.current = null;
            }
            if (resultsViewportRef.current) {
                resultsViewportRef.current.style.height = '';
            }
            return;
        }

        syncResultsViewportHeight(false);

        if (typeof ResizeObserver === 'undefined' || !resultsContentRef.current) {
            return;
        }

        const observer = new ResizeObserver(() => syncResultsViewportHeight(true));
        observer.observe(resultsContentRef.current);

        return () => {
            observer.disconnect();
            if (heightAnimationFrameRef.current !== null) {
                cancelAnimationFrame(heightAnimationFrameRef.current);
                heightAnimationFrameRef.current = null;
            }
        };
    }, [open, isDropdownStyle, syncResultsViewportHeight]);

    // Debounce search for server-side search
    useEffect(() => {
        if (!isTableSource) return;

        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }

        searchTimeoutRef.current = setTimeout(() => {
            setDebouncedSearch(searchQuery);
        }, SEARCH_DEBOUNCE_MS);

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, [searchQuery, isTableSource]);

    // Fetch options from server (for table source)
    const fetchOptions = useCallback(async (page: number, search: string, append: boolean = false) => {
        if (!isTableSource || !sourceTableId || !sourceColumnId) return;

        // Cancel previous request
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        abortControllerRef.current = new AbortController();

        setServerState(prev => ({
            ...prev,
            loading: page === 1 && !append,
            loadingMore: page > 1 || append,
        }));

        try {
            const params = new URLSearchParams({
                tableId: sourceTableId,
                columnId: sourceColumnId,
                page: String(page),
                pageSize: String(PAGE_SIZE),
            });

            if (search.trim()) {
                params.set('search', search);
            }
            if (!publicFormSlug) {
                if (workflowId) params.set('workflowId', workflowId);
                if (taskId) params.set('taskId', taskId);
            }

            const url = publicFormSlug
                ? `/api/public/forms/${publicFormSlug}/options?${params}`
                : `/api/admin/sheet/options?${params}`;
            const response = await fetch(url, {
                ...(publicFormSlug ? {} : { credentials: 'include' as RequestCredentials }),
                signal: abortControllerRef.current.signal,
            });

            const result = await response.json();

            if (result.success && result.data) {
                const { options, pagination } = result.data;

                setServerState(prev => ({
                    options: append ? [...prev.options, ...options] : options,
                    page: pagination.page,
                    totalCount: pagination.totalCount,
                    hasMore: pagination.hasMore,
                    loading: false,
                    loadingMore: false,
                }));
            }
        } catch (error: any) {
            if (error.name !== 'AbortError') {
                console.error('Failed to fetch options:', error);
                setServerState(prev => ({
                    ...prev,
                    loading: false,
                    loadingMore: false,
                }));
            }
        }
    }, [isTableSource, sourceTableId, sourceColumnId, publicFormSlug, workflowId, taskId]);

    // Initial fetch and search effect for table source
    useEffect(() => {
        if (isTableSource) {
            // fetchOptions raises its loading flag before the request; that is a deliberate
            // one-off render, not the cascading update the rule guards against
            // eslint-disable-next-line react-hooks/set-state-in-effect
            fetchOptions(1, isDropdownStyle ? debouncedSearch : '');
        }

        return () => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        };
    }, [isTableSource, debouncedSearch, displayStyle, fetchOptions]);

    // Reset the visible count and refresh options from the open event rather than from an
    // effect watching `open`
    const handlePopoverOpenChange = useCallback((nextOpen: boolean) => {
        if (nextOpen) {
            setPopoverSide(resolvePopoverSide());
            setVisibleCount(PAGE_SIZE);
            if (isTableSource) {
                // Refresh on open if needed
                fetchOptions(1, isDropdownStyle ? debouncedSearch : '');
            }
        }
        setOpen(nextOpen);
    }, [resolvePopoverSide, isTableSource, isDropdownStyle, debouncedSearch, fetchOptions]);

    // Load more handler for server-side
    const loadMoreServer = useCallback(() => {
        if (serverState.loadingMore || !serverState.hasMore) return;
        fetchOptions(serverState.page + 1, isDropdownStyle ? debouncedSearch : '', true);
    }, [serverState.page, serverState.hasMore, serverState.loadingMore, debouncedSearch, isDropdownStyle, fetchOptions]);

    // Load more handler for client-side
    const loadMoreClient = useCallback(() => {
        setVisibleCount(prev => prev + PAGE_SIZE);
    }, []);

    // Handle scroll for infinite scroll
    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        const target = e.target as HTMLDivElement;
        const { scrollTop, scrollHeight, clientHeight } = target;

        if (scrollHeight - scrollTop - clientHeight < 50) {
            if (isTableSource) {
                if (serverState.hasMore && !serverState.loadingMore) {
                    loadMoreServer();
                }
            } else {
                loadMoreClient();
            }
        }
    }, [isTableSource, serverState.hasMore, serverState.loadingMore, loadMoreServer, loadMoreClient]);

    // Determine options to display
    let displayOptions: string[];
    let totalCount: number;
    let hasMore: boolean;
    let loading: boolean;
    let loadingMore: boolean;

    if (isTableSource) {
        // Server-side pagination
        displayOptions = serverState.options;
        totalCount = serverState.totalCount;
        hasMore = serverState.hasMore;
        loading = serverState.loading;
        loadingMore = serverState.loadingMore;
    } else {
        // Client-side pagination for manual options
        let filtered = manualOptions;
        if (searchQuery.trim()) {
            filtered = manualOptions.filter(opt =>
                opt.toLowerCase().includes(searchQuery.toLowerCase())
            );
        }
        displayOptions = filtered.slice(0, visibleCount);
        totalCount = filtered.length;
        hasMore = visibleCount < filtered.length;
        loading = false;
        loadingMore = false;
    }

    // Keep dropdown/popover mounted during fetches to avoid close/reopen flicker.
    if (!isDropdownStyle && loading && displayOptions.length === 0) {
        return (
            <div className="flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading options...</span>
            </div>
        );
    }

    // Radio button display
    if (displayStyle === 'radio') {
        return (
            <div className="w-full min-w-0 overflow-hidden">
                <RadioGroup value={value} onValueChange={onChange} variant={radioStyle} className="w-full min-w-0">
                    {displayOptions.map((option) => (
                        <RadioGroupItem
                            key={option}
                            value={option}
                            id={`${field.columnId}-${option}`}
                            className={cn(
                                radioStyle === 'card' && "w-full",
                                radioStyle === 'pill' && "max-w-full"
                            )}
                        >
                            {option}
                        </RadioGroupItem>
                    ))}
                </RadioGroup>

                {/* Load more for radio */}
                {hasMore && (
                    <div className="pt-2 text-center">
                        {loadingMore ? (
                            <Loader2 className="h-4 w-4 animate-spin mx-auto text-slate-400" />
                        ) : (
                            <button
                                type="button"
                                onClick={isTableSource ? loadMoreServer : loadMoreClient}
                                className="text-xs text-slate-500 hover:text-slate-700 underline"
                            >
                                Show more ({totalCount - displayOptions.length} remaining)
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    }

    // Dropdown (with optional search when list has more than 6 options)
    if (displayStyle === 'search' || displayStyle === 'dropdown') {
        const totalOptionCount = isTableSource ? serverState.totalCount : manualOptions.length;
        const showSearchBar = isTableSource || manualOptions.length > 6 || searchQuery.trim().length > 0;

        return (
            <Popover open={open} onOpenChange={handlePopoverOpenChange}>
                <PopoverTrigger asChild>
                    <button
                        ref={triggerRef}
                        type="button"
                        role="combobox"
                        aria-controls={optionsId}
                        aria-label={field.columnName}
                        aria-required={field.required || undefined}
                        aria-expanded={open}
                        className="w-full flex items-center justify-between px-3 py-2 border border-input rounded-md text-sm bg-card hover:bg-muted/60 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
                    >
                        <span className={cn("truncate", !value && "text-slate-500")}>
                            {value || "Choose an option"}
                        </span>
                        <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </button>
                </PopoverTrigger>
                <PopoverContent
                    id={optionsId}
                    className="w-[--radix-popover-trigger-width] p-2"
                    align="start"
                    side={popoverSide}
                    avoidCollisions={false}
                    onOpenAutoFocus={(e) => {
                        if (showSearchBar && shouldPreventMobileSearchAutofocus()) {
                            e.preventDefault();
                        }
                    }}
                    onFocusOutside={(e) => e.preventDefault()}
                >
                    {showSearchBar && (
                        <div className="flex items-center border-b px-3 pb-2 mb-2">
                            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                            <input
                                className="flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label="Search choices"
                                placeholder="Search..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            {loading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
                        </div>
                    )}
                    <div
                        ref={resultsViewportRef}
                        className="overflow-y-auto custom-scrollbar motion-reduce:transition-none"
                        style={{
                            maxHeight: `${MAX_RESULTS_VIEWPORT_HEIGHT}px`,
                            transition: 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                        onScroll={handleScroll}
                    >
                        <div ref={resultsContentRef}>
                            {loading && displayOptions.length === 0 ? (
                                /* Skeleton rows while server is searching (empty results so far) */
                                <div className="space-y-1">
                                    {Array.from({ length: 5 }).map((_, i) => (
                                        <div key={i} className="flex items-center rounded-sm px-2 py-1.5 animate-in fade-in slide-in-from-left-2 duration-200" style={{ animationFillMode: 'both', animationDelay: `${i * 30}ms` }}>
                                            <Skeleton className="mr-2 h-4 w-4 rounded flex-shrink-0" />
                                            <Skeleton className={cn("h-4 rounded", i % 3 === 0 ? 'w-3/4' : i % 3 === 1 ? 'w-1/2' : 'w-2/3')} />
                                        </div>
                                    ))}
                                </div>
                            ) : displayOptions.length === 0 ? (
                                <div className="py-6 text-center text-sm text-slate-500 animate-in fade-in duration-200">
                                    No options found.
                                </div>
                            ) : (
                                <div className="relative">
                                    {/* Dim overlay on stale results while new search loads */}
                                    {loading && (
                                        <div className="absolute inset-0 z-10 bg-card/50 rounded-sm animate-in fade-in duration-200 pointer-events-none" />
                                    )}
                                    {displayOptions.map((option) => (
                                        <button
                                            type="button"
                                            aria-pressed={value === option}
                                            key={option}
                                            className={cn(
                                                "flex w-full min-w-0 items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
                                                value === option && "bg-primary-soft font-medium text-primary"
                                            )}
                                            onClick={() => {
                                                onChange(option === value ? "" : option);
                                                setOpen(false);
                                                setSearchQuery('');
                                            }}
                                        >
                                            <Check
                                                className={cn(
                                                    "mr-2 h-4 w-4 flex-shrink-0",
                                                    value === option ? "opacity-100" : "opacity-0"
                                                )}
                                            />
                                            <span className="min-w-0 flex-1 break-words">{option}</span>
                                        </button>
                                    ))}

                                    {/* Loading more indicator */}
                                    {loadingMore && (
                                        <div className="py-2 text-center">
                                            <Loader2 className="h-4 w-4 animate-spin mx-auto text-slate-400" />
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Show count for large lists */}
                    {totalCount > PAGE_SIZE && (
                        <div className="pt-2 mt-2 border-t text-xs text-slate-500 text-center">
                            Showing {displayOptions.length} of {totalCount}
                        </div>
                    )}
                </PopoverContent>
            </Popover>
        );
    }

    // Fallback: use search dropdown (should not reach here with valid displayStyle)
    return null;
}
