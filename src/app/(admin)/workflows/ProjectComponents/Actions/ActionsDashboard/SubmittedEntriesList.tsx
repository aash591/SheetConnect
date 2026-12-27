'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ContentLoader, Skeleton } from '@/components/ui/Skeleton';
import { SearchBar } from '@/components/ui/SearchBar';
import { TaskSearchFilters } from './TaskSearchFilters';
import type { TaskFilterAction, TaskSearchFilter } from '@/lib/utils/task-search-filters';
import { DEFAULT_TABLE_PAGE_SIZE, usePersistentTablePageSize } from '@/lib/admin/usePersistentTablePageSize';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/Select';
import {
    Eye, Pencil, ChevronDown, ChevronLeft, ChevronRight,
    RefreshCw, Inbox, AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue } from '@/lib/utils/cell-value';
import FormViewerModal from './FormViewerModal';
import SubmissionSuccessModal from './SubmissionSuccessModal';
import type { ActionWorkflow } from './AssignedWorkflowCard';
import type { ActionFormSubmitSuccessPayload, ActionFormSubmittedField } from '../ActionForm';

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

interface SubmissionEntry {
    rowId: string;
    data: Record<string, any>;
    submittedAt: string;
    sheetRowOrder: number | null;
    createdAt: string;
    updatedAt: string;
    tableId: string;
    workflowId: string;
    workflowName: string;
    workflowPills?: Array<{ id: string; name: string }>;
    previewFieldKeys?: string[];
    workflowDetails?: Array<{
        workflowId: string;
        workflowName: string;
        workflowDescription: string | null;
        stageNumber: number | null;
        allowEditAfterSubmit: boolean;
        formConfig: any;
        previewFieldKeys?: string[];
    }>;
    projectName: string;
    projectId: string;
    allowEditAfterSubmit: boolean;
    allowTeamMemberEdit: boolean;
    formConfig: any;
    workflowDescription: string | null;
    tableName: string;
}

interface WorkflowSummary {
    workflowId: string;
    workflowName: string;
    count: number;
}

interface PaginationInfo {
    limit: number;
    total: number | null;
    totalPages: number | null;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    nextCursor: string | null;
    exactTotal?: boolean;
}

interface SubmittedEntriesListProps {
    projectId?: string; // from parent filter
}

type SubmissionSortKey =
    | 'submitted_desc'
    | 'submitted_asc'
    | 'created_desc'
    | 'created_asc'
    | 'row_order_asc'
    | 'row_order_desc';

const SUBMISSION_PAGE_SIZES = [10, 20, 50, 100];
const SUBMISSIONS_SORT_STORAGE_KEY = 'sheetconnect:dashboard:submissions-sort';
const SUBMISSIONS_WORKFLOW_STORAGE_KEY_PREFIX = 'sheetconnect:dashboard:submissions-workflow-filter';

const getWorkflowStorageKey = (projectId?: string) =>
    `${SUBMISSIONS_WORKFLOW_STORAGE_KEY_PREFIX}:${projectId || 'all'}`;

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function timeAgo(dateStr: string) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
}

function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function getOrderedPreviewFieldIds(entry: SubmissionEntry): string[] {
    const seenFieldIds = new Set<string>();
    const orderedFieldIds: string[] = [];
    const workflowDetails = Array.isArray(entry.workflowDetails) ? entry.workflowDetails : [];
    const workflowsToInspect = workflowDetails.length > 0
        ? workflowDetails
        : [{ formConfig: entry.formConfig, previewFieldKeys: entry.previewFieldKeys }];

    for (const workflow of workflowsToInspect) {
        const previewFieldKeys = Array.isArray(workflow.previewFieldKeys) ? workflow.previewFieldKeys : [];
        for (const fieldKey of previewFieldKeys) {
            if (!fieldKey || seenFieldIds.has(fieldKey)) {
                continue;
            }

            seenFieldIds.add(fieldKey);
            orderedFieldIds.push(fieldKey);
        }
    }

    return orderedFieldIds;
}

function getPreviewValues(entry: SubmissionEntry, maxFields = 3): string[] {
    const orderedFieldIds = getOrderedPreviewFieldIds(entry);
    const usedFieldIds = new Set<string>();
    const values: string[] = [];

    for (const fieldId of orderedFieldIds) {
        const formattedValue = formatCellDisplayValue(entry.data?.[fieldId]);
        if (!formattedValue) {
            continue;
        }

        usedFieldIds.add(fieldId);
        values.push(formattedValue);
        if (values.length >= maxFields) {
            return values;
        }
    }

    for (const [key, value] of Object.entries(entry.data || {})) {
        if (key.startsWith('_') || usedFieldIds.has(key)) {
            continue;
        }

        const formattedValue = formatCellDisplayValue(value);
        if (!formattedValue) {
            continue;
        }

        values.push(formattedValue);
        if (values.length >= maxFields) {
            break;
        }
    }

    return values;
}

function buildViewerWorkflow(entry: SubmissionEntry, isEditMode: boolean, hasWorkflowFilter: boolean): ActionWorkflow {
    const workflowDetails = Array.isArray(entry.workflowDetails) ? entry.workflowDetails : [];
    const shouldBuildCombinedView = !isEditMode && !hasWorkflowFilter && workflowDetails.length > 1;

    if (!shouldBuildCombinedView) {
        return {
            id: entry.workflowId,
            name: entry.workflowName,
            description: entry.workflowDescription,
            tableName: entry.tableName,
            tableId: entry.tableId,
            teamName: null,
            stageNumber: null,
            isActive: true,
            canCreate: false,
            canRead: true,
            canUpdate: entry.allowEditAfterSubmit,
            canDelete: false,
            formConfig: entry.formConfig,
        };
    }

    const mergedFields: any[] = [];
    const seenFieldIds = new Set<string>();

    for (const workflow of workflowDetails) {
        const fields = Array.isArray(workflow.formConfig?.fields) ? workflow.formConfig.fields : [];
        for (const field of fields) {
            const fieldId = field?.columnId || field?.id;
            if (!fieldId || seenFieldIds.has(fieldId)) {
                continue;
            }

            seenFieldIds.add(fieldId);
            mergedFields.push({
                ...field,
                mode: 'readonly',
            });
        }
    }

    return {
        id: workflowDetails[0]?.workflowId || entry.workflowId,
        name: workflowDetails.map((workflow) => workflow.workflowName).join(' / ') || entry.workflowName,
        description: workflowDetails
            .map((workflow) => workflow.workflowDescription?.trim())
            .filter((description): description is string => !!description)
            .join(' | ') || entry.workflowDescription,
        tableName: entry.tableName,
        tableId: entry.tableId,
        teamName: null,
        stageNumber: null,
        isActive: true,
        canCreate: false,
        canRead: true,
        canUpdate: false,
        canDelete: false,
        formConfig: {
            ...(entry.formConfig || {}),
            fields: mergedFields,
        },
    };
}

function useDebounce<T>(value: T, delay: number): T {
    const [debouncedValue, setDebouncedValue] = useState(value);
    useEffect(() => {
        const handler = setTimeout(() => setDebouncedValue(value), delay);
        return () => clearTimeout(handler);
    }, [value, delay]);
    return debouncedValue;
}

function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = useState(() => {
        if (typeof window === 'undefined') return false;
        return window.matchMedia(query).matches;
    });

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const mediaQuery = window.matchMedia(query);
        const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
        mediaQuery.addEventListener('change', handler);
        return () => mediaQuery.removeEventListener('change', handler);
    }, [query]);

    return matches;
}

// ──────────────────────────────────────────────
// Component
// ──────────────────────────────────────────────


function SubmittedEntriesSkeleton() {
    return (
        <div className="divide-y divide-border rounded-lg border border-border bg-card" role="status" aria-label="Loading submissions">
            {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                    <Skeleton className="h-4 w-7 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-3 w-1/3" />
                    </div>
                    <Skeleton className="h-7 w-16 shrink-0" />
                </div>
            ))}
        </div>
    );
}

function SubmissionRowActions({ canEdit, onEdit, onView }: { canEdit: boolean; onEdit: () => void; onView: () => void }) {
    return (
        <div className="flex shrink-0 items-center justify-end gap-1">
            {canEdit && (
                <button
                    type="button"
                    onClick={(event) => {
                        event.stopPropagation();
                        onEdit();
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-primary hover:bg-primary-soft"
                >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Edit
                </button>
            )}
            <button
                type="button"
                onClick={(event) => {
                    event.stopPropagation();
                    onView();
                }}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground hover:bg-muted"
            >
                <Eye className="size-3.5" aria-hidden="true" />
                View
            </button>
        </div>
    );
}

function WorkflowFilter({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={cn(
                'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors',
                active ? 'border-primary-line bg-primary-soft text-primary' : 'border-border bg-card text-foreground hover:bg-muted',
            )}
        >
            {label}
            <span className={cn('tabular-nums', !active && 'text-muted-foreground')}>{count.toLocaleString()}</span>
        </button>
    );
}

function getSubmissionActionNames(entry: SubmissionEntry, showCombinedActions: boolean) {
    if (showCombinedActions && entry.workflowPills?.length) {
        return entry.workflowPills.map(workflow => workflow.name).join(' · ');
    }
    return entry.workflowName;
}

function SubmissionPreview({ values }: { values: string[] }) {
    const [primary, ...details] = values;
    return (
        <>
            {primary || 'No preview data'}
            {details.length > 0 && (
                <span className="text-xs font-normal text-muted-foreground">
                    {' · '}{details.join(' · ')}
                </span>
            )}
        </>
    );
}

const SORT_OPTIONS: Array<{ value: SubmissionSortKey; label: string }> = [
    { value: 'submitted_desc', label: 'Latest submitted' },
    { value: 'submitted_asc', label: 'Oldest submitted' },
    { value: 'row_order_asc', label: 'Sheet row order (Asc)' },
    { value: 'row_order_desc', label: 'Sheet row order (Desc)' },
    { value: 'created_desc', label: 'Newest created' },
    { value: 'created_asc', label: 'Oldest created' },
];

const isSubmissionSortKey = (value: string): value is SubmissionSortKey =>
    SORT_OPTIONS.some((option) => option.value === value);

export default function SubmittedEntriesList({ projectId }: SubmittedEntriesListProps) {
    // State
    const [entries, setEntries] = useState<SubmissionEntry[]>([]);
    const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
    const [summaryTotal, setSummaryTotal] = useState(0);
    const [pagination, setPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [fetchError, setFetchError] = useState(false);
    const [searchInput, setSearchInput] = useState('');
    const [filterState, setFilterState] = useState<{ projectId?: string; filters: TaskSearchFilter[] }>();
    const [filterOptions, setFilterOptions] = useState<{ projectId?: string; actions: TaskFilterAction[] }>();
    const actionFilters = filterState?.projectId === projectId ? filterState?.filters ?? [] : [];
    const serializedFilters = actionFilters.length ? JSON.stringify(actionFilters) : '';
    const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
    const [sortKey, setSortKey] = useState<SubmissionSortKey>('submitted_desc');
    const [perPage, setPerPage, isPageSizeReady] = usePersistentTablePageSize('sheetconnect:table-page-size:submissions', SUBMISSION_PAGE_SIZES);
    const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
    const [cursorIndex, setCursorIndex] = useState(0);
    const debouncedSearch = useDebounce(searchInput, 400);
    const hasAppliedSearch = Boolean(debouncedSearch.trim() || serializedFilters);
    const isMobile = useMediaQuery('(max-width: 768px)');
    const currentCursor = cursorHistory[cursorIndex] ?? null;
    const currentPage = cursorIndex + 1;
    const [hasRestoredSort, setHasRestoredSort] = useState(false);
    const [restoredWorkflowKey, setRestoredWorkflowKey] = useState<string | null>(null);

    // Modal state
    const [selectedEntry, setSelectedEntry] = useState<SubmissionEntry | null>(null);
    const [isEditMode, setIsEditMode] = useState(false);
    const [isSubmitSuccessOpen, setIsSubmitSuccessOpen] = useState(false);
    const [submittedFields, setSubmittedFields] = useState<ActionFormSubmittedField[]>([]);

    const resultsRef = useRef<HTMLDivElement>(null);
    const requestRef = useRef<AbortController | null>(null);
    const chipRowRef = useRef<HTMLDivElement>(null);
    const [chipScrollState, setChipScrollState] = useState({ canScrollLeft: false, canScrollRight: false });
    const dragState = useRef({ isDragging: false, startX: 0, scrollLeft: 0, hasMoved: false });

    const persistWorkflowFilter = useCallback((nextWorkflowId: string) => {
        setSelectedWorkflowId(nextWorkflowId);
        try {
            const storageKey = getWorkflowStorageKey(projectId);
            if (nextWorkflowId) {
                window.localStorage.setItem(storageKey, nextWorkflowId);
            } else {
                window.localStorage.removeItem(storageKey);
            }
        } catch {
            // Ignore storage errors.
        }
    }, [projectId]);

    // Fetch data
    const fetchData = useCallback(async (isRefresh = false) => {
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        const { signal } = controller;
        try {
            if (isRefresh) setRefreshing(true);
            else setLoading(true);

            const params = new URLSearchParams();
            params.set('limit', perPage.toString());
            params.set('includeFilterActions', 'true');
            if (serializedFilters) params.set('filters', serializedFilters);
            if (currentCursor) params.set('cursor', currentCursor);
            if (debouncedSearch) {
                params.set('search', debouncedSearch);
                params.set('timeZone', Intl.DateTimeFormat().resolvedOptions().timeZone);
            }
            if (selectedWorkflowId) params.set('workflowId', selectedWorkflowId);
            if (projectId) params.set('projectId', projectId);
            params.set('sort', sortKey);

            const res = await fetch(`/api/admin/submissions/mine?${params.toString()}`, {
                credentials: 'include',
                signal,
            });
            const json = await res.json();
            if (signal.aborted) return;

            if (res.ok && json.success) {
                setFetchError(false);
                setEntries(json.data.entries || []);
                setPagination(json.data.pagination || EMPTY_PAGINATION);
                setSummaryTotal(json.data.summaryTotal || 0);
                setWorkflows(json.data.workflows || []);
                setFilterOptions({ projectId, actions: json.data.filterActions ?? [] });
            } else {
                setFetchError(true);
            }
        } catch (error) {
            if (!signal.aborted) {
                setFetchError(true);
                console.error('Failed to fetch submissions:', error);
            }
        } finally {
            if (!signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [currentCursor, perPage, debouncedSearch, selectedWorkflowId, projectId, serializedFilters, sortKey]);

    useEffect(() => {
        if (!isPageSizeReady || !hasRestoredSort || restoredWorkflowKey !== getWorkflowStorageKey(projectId)) return;

        void fetchData();
        return () => requestRef.current?.abort();
    }, [fetchData, hasRestoredSort, isPageSizeReady, projectId, restoredWorkflowKey]);

    useEffect(() => {
        try {
            const savedSort = window.localStorage.getItem(SUBMISSIONS_SORT_STORAGE_KEY);
            if (savedSort && isSubmissionSortKey(savedSort)) {
                setSortKey(savedSort);
            }
        } catch {
            // Ignore storage errors.
        } finally {
            setHasRestoredSort(true);
        }
    }, []);

    useEffect(() => {
        if (!hasRestoredSort) return;
        try {
            window.localStorage.setItem(SUBMISSIONS_SORT_STORAGE_KEY, sortKey);
        } catch {
            // Ignore storage errors.
        }
    }, [hasRestoredSort, sortKey]);

    useEffect(() => {
        const storageKey = getWorkflowStorageKey(projectId);
        try {
            const savedWorkflow = window.localStorage.getItem(storageKey);
            setSelectedWorkflowId(savedWorkflow || '');
        } catch {
            setSelectedWorkflowId('');
        } finally {
            setRestoredWorkflowKey(storageKey);
        }
    }, [projectId]);

    useEffect(() => {
        const storageKey = getWorkflowStorageKey(projectId);
        if (restoredWorkflowKey !== storageKey) return;
        if (loading || fetchError) return;
        if (!selectedWorkflowId) return;
        const hasMatch = workflows.some((wf) => wf.workflowId === selectedWorkflowId);
        if (!hasMatch) {
            persistWorkflowFilter('');
        }
    }, [loading, fetchError, workflows, selectedWorkflowId, restoredWorkflowKey, projectId, persistWorkflowFilter]);

    // Reset paging when filters change
    useEffect(() => {
        setCursorHistory([null]);
        setCursorIndex(0);
    }, [debouncedSearch, selectedWorkflowId, perPage, projectId, sortKey]);

    const applyActionFilters = (filters: TaskSearchFilter[]) => {
        setFilterState({ projectId, filters });
        setCursorHistory([null]);
        setCursorIndex(0);
        if (filters.length) persistWorkflowFilter('');
    };

    const applyWorkflowChip = (workflowId: string) => {
        applyActionFilters([]);
        persistWorkflowFilter(workflowId);
    };

    // Check chip row scroll state
    const updateChipScroll = useCallback(() => {
        const el = chipRowRef.current;
        if (!el) return;
        setChipScrollState({
            canScrollLeft: el.scrollLeft > 2,
            canScrollRight: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
        });
    }, []);

    useEffect(() => {
        const el = chipRowRef.current;
        if (!el) return;
        updateChipScroll();
        el.addEventListener('scroll', updateChipScroll, { passive: true });
        const resizeObserver = new ResizeObserver(updateChipScroll);
        resizeObserver.observe(el);
        return () => {
            el.removeEventListener('scroll', updateChipScroll);
            resizeObserver.disconnect();
        };
    }, [workflows, updateChipScroll]);

    const scrollChips = (direction: 'left' | 'right') => {
        const el = chipRowRef.current;
        if (!el) return;
        el.scrollBy({ left: direction === 'left' ? -200 : 200, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };

    // Click-to-drag handlers for chip row
    const handleChipMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        const el = chipRowRef.current;
        if (!el) return;
        dragState.current = {
            isDragging: true,
            startX: e.pageX - el.offsetLeft,
            scrollLeft: el.scrollLeft,
            hasMoved: false,
        };
        el.style.cursor = 'grabbing';
        el.style.scrollBehavior = 'auto';
    }, []);

    const handleChipMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (!dragState.current.isDragging) return;
        e.preventDefault();
        const el = chipRowRef.current;
        if (!el) return;
        const x = e.pageX - el.offsetLeft;
        const walk = x - dragState.current.startX;
        if (Math.abs(walk) > 5) {
            dragState.current.hasMoved = true;
        }
        el.scrollLeft = dragState.current.scrollLeft - walk;
    }, []);

    const handleChipMouseUp = useCallback(() => {
        const el = chipRowRef.current;
        if (el) {
            el.style.cursor = 'grab';
            el.style.scrollBehavior = '';
        }
        // Small delay so click events on chip buttons can check hasMoved
        setTimeout(() => {
            dragState.current.isDragging = false;
            dragState.current.hasMoved = false;
        }, 0);
    }, []);

    const handleChipMouseLeave = useCallback(() => {
        if (dragState.current.isDragging) {
            handleChipMouseUp();
        }
    }, [handleChipMouseUp]);

    const handleChipClick = useCallback((callback: () => void) => {
        // If the user was dragging, don't trigger the chip click
        if (dragState.current.hasMoved) return;
        callback();
    }, []);

    // Handlers
    const handleOpenEntry = (entry: SubmissionEntry, editMode: boolean) => {
        setSelectedEntry(entry);
        setIsEditMode(editMode);
    };

    const handleEntrySubmitSuccess = (payload?: ActionFormSubmitSuccessPayload) => {
        setSubmittedFields(payload?.submittedFields || []);
        setSelectedEntry(null);
        setIsSubmitSuccessOpen(true);
        fetchData(true);
    };

    const scrollToTop = () => {
        if (resultsRef.current) resultsRef.current.scrollTop = 0;
    };

    const handlePreviousPage = () => {
        if (cursorIndex === 0) return;
        setCursorIndex((current) => Math.max(0, current - 1));
        scrollToTop();
    };

    const handleNextPage = () => {
        if (!pagination.nextCursor) return;

        setCursorHistory((current) => {
            const next = current.slice(0, cursorIndex + 1);
            next.push(pagination.nextCursor);
            return next;
        });
        setCursorIndex((current) => current + 1);
        scrollToTop();
    };

    const rangeStart = entries.length > 0 ? ((currentPage - 1) * pagination.limit) + 1 : 0;
    const rangeEnd = entries.length > 0 ? rangeStart + entries.length - 1 : 0;
    const visibleRange = entries.length ? `${rangeStart.toLocaleString()}–${rangeEnd.toLocaleString()}` : '0';
    const totalLabel = pagination.total === null ? '' : ` of ${pagination.total.toLocaleString()}`;
    const pageLabel = `Page ${currentPage}${pagination.totalPages ? ` of ${pagination.totalPages}` : ''}`;

    // ──────────────────────────────────────────
    // Render
    // ──────────────────────────────────────────

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            {/* ─── Top Bar: Search + Controls ─── */}
            <div className="flex shrink-0 flex-col gap-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                    <SearchBar
                        value={searchInput}
                        onChange={event => setSearchInput(event.target.value)}
                        placeholder={serializedFilters || selectedWorkflowId ? 'Search within filters…' : isMobile ? 'Search' : 'Search submissions or dates...'}
                        aria-label={serializedFilters || selectedWorkflowId ? 'Search selected actions and fields' : 'Search submissions or dates'}
                        containerClassName="min-w-0 flex-[1_1_100%] sm:flex-1"
                        className={searchInput ? 'h-9' : 'h-9 pr-2'}
                        endControl={(
                            <TaskSearchFilters
                                key={projectId ?? 'all'}
                                projectId={projectId}
                                actions={filterOptions?.projectId === projectId ? filterOptions?.actions ?? [] : []}
                                value={actionFilters}
                                onChange={applyActionFilters}
                            />
                        )}
                    />

                    {/* Sort + Refresh */}
                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                        <div className="w-[clamp(7rem,36vw,12rem)] max-[359px]:w-28">
                            <Select value={sortKey} onValueChange={(value) => setSortKey(value as SubmissionSortKey)}>
                                <SelectTrigger aria-label="Sort submissions" className="h-9 min-w-0 gap-1 rounded-md border-border bg-card px-2 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-0 focus-visible:ring-offset-0 sm:px-3 sm:text-sm [&>span]:block [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0">
                                    <SelectValue placeholder="Sort submissions" />
                                </SelectTrigger>
                                <SelectContent
                                    className="min-w-48 rounded-md border-border"
                                    sideOffset={6}
                                >
                                    {SORT_OPTIONS.map((option) => (
                                        <SelectItem
                                            key={option.value}
                                            value={option.value}
                                            className="rounded-sm focus:bg-primary-soft focus:text-primary"
                                        >
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <button
                            onClick={() => fetchData(true)}
                            disabled={refreshing}
                            className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                            title="Refresh submissions"
                            aria-label="Refresh submissions"
                        >
                            <RefreshCw size={16} className={refreshing ? 'motion-safe:animate-spin' : ''} />
                        </button>
                    </div>
                </div>

                {workflows.length > 1 && (
                    <div className="relative flex min-w-0 items-center gap-1" role="group" aria-label="Filter submissions by action">
                        {chipScrollState.canScrollLeft && (
                            <button
                                type="button"
                                className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted"
                                onClick={() => scrollChips('left')}
                                aria-label="Scroll filters left"
                            >
                                <ChevronLeft className="size-4" aria-hidden="true" />
                            </button>
                        )}
                        <div
                            ref={chipRowRef}
                            className="no-scrollbar flex min-w-0 flex-1 cursor-grab select-none gap-1.5 overflow-x-auto p-px"
                            onMouseDown={handleChipMouseDown}
                            onMouseMove={handleChipMouseMove}
                            onMouseUp={handleChipMouseUp}
                            onMouseLeave={handleChipMouseLeave}
                        >
                            <WorkflowFilter
                                label="All"
                                count={summaryTotal}
                                active={!selectedWorkflowId && !serializedFilters}
                                onClick={() => handleChipClick(() => applyWorkflowChip(''))}
                            />
                            {workflows.map(workflow => (
                                <WorkflowFilter
                                    key={workflow.workflowId}
                                    label={workflow.workflowName}
                                    count={workflow.count}
                                    active={selectedWorkflowId === workflow.workflowId}
                                    onClick={() => handleChipClick(() => applyWorkflowChip(
                                        selectedWorkflowId === workflow.workflowId ? '' : workflow.workflowId
                                    ))}
                                />
                            ))}
                        </div>
                        {chipScrollState.canScrollRight && (
                            <button
                                type="button"
                                className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted"
                                onClick={() => scrollChips('right')}
                                aria-label="Scroll filters right"
                            >
                                <ChevronRight className="size-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* ─── Loading State ─── */}
            <div className="flex min-h-0 flex-1 flex-col">
                <ContentLoader
                    loading={loading}
                    minimumLoadingMs={200}
                    skeleton={<SubmittedEntriesSkeleton />}
                    className="flex min-h-0 flex-1 flex-col"
                    contentClassName="flex min-h-0 flex-1 flex-col"
                >
                    {!loading && fetchError && (
                        <div role="alert" className="space-y-2 rounded-lg border border-border bg-card p-4">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                <AlertCircle className="size-4 text-status-red" aria-hidden="true" />
                                Couldn&apos;t load submissions
                            </h3>
                            <button type="button" onClick={() => fetchData(true)} disabled={refreshing} className="rounded-md border border-border px-2.5 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-60">
                                {refreshing ? 'Retrying…' : 'Retry'}
                            </button>
                        </div>
                    )}

                    {!loading && !fetchError && entries.length === 0 && (
                        <div className="space-y-2 rounded-lg border border-border bg-card p-4">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                <Inbox className="size-4 text-muted-foreground" aria-hidden="true" />
                                {hasAppliedSearch ? 'No matching submissions' : 'No submissions yet'}
                            </h3>
                            <p className="break-words text-sm text-muted-foreground">
                                {hasAppliedSearch
                                    ? 'No submissions match the current search and filters.'
                                    : 'Completed actions appear here.'}
                            </p>
                            {hasAppliedSearch && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchInput('');
                                        applyWorkflowChip('');
                                    }}
                                    className="rounded-md border border-border px-2.5 py-1.5 text-sm font-medium hover:bg-muted"
                                >
                                    Clear search and filters
                                </button>
                            )}
                        </div>
                    )}

                    {!loading && !fetchError && entries.length > 0 && (
                        <div
                            ref={resultsRef}
                            role="region"
                            aria-label="Submission results"
                            tabIndex={0}
                            className="min-h-0 flex-1 overflow-auto rounded-t-lg border-x border-t border-border bg-card focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-ring"
                        >
                            {isMobile ? (
                                <div className="divide-y divide-border">
                                    {entries.map((entry, idx) => {
                                        const preview = getPreviewValues(entry);
                                        const canEdit = entry.allowEditAfterSubmit && (!!selectedWorkflowId || (entry.workflowDetails?.length || 0) <= 1);
                                        return (
                                            <article
                                                key={entry.rowId}
                                                className="min-w-0 space-y-1.5 px-3 py-2.5 hover:bg-muted/40 focus-within:bg-muted/40"
                                                onClick={() => handleOpenEntry(entry, false)}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-foreground"><SubmissionPreview values={preview} /></h3>
                                                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">#{(rangeStart + idx).toLocaleString()}</span>
                                                </div>
                                                <p className="break-words text-xs text-muted-foreground">{getSubmissionActionNames(entry, !selectedWorkflowId)}</p>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                                        {entry.projectName && <span className="min-w-0 break-words">{entry.projectName}</span>}
                                                        <time dateTime={entry.submittedAt} title={formatDate(entry.submittedAt)} className="whitespace-nowrap">
                                                            {timeAgo(entry.submittedAt)}
                                                        </time>
                                                    </div>
                                                    <SubmissionRowActions
                                                        canEdit={canEdit}
                                                        onEdit={() => handleOpenEntry(entry, true)}
                                                        onView={() => handleOpenEntry(entry, false)}
                                                    />
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            ) : (
                                <table aria-label="Submissions" className="w-full min-w-[720px] table-fixed border-separate border-spacing-0 text-left text-sm">
                                    <thead className="sticky top-0 z-10 bg-secondary text-xs font-semibold text-foreground [&_th]:border-b [&_th]:border-border [&_th]:px-3 [&_th]:py-2">
                                        <tr>
                                            <th scope="col" className="w-14 text-right">#</th>
                                            <th scope="col">Preview</th>
                                            <th scope="col" className="w-[20%]">Action</th>
                                            <th scope="col" className="w-[12%]">Project</th>
                                            <th scope="col" className="w-[16%]">Submitted</th>
                                            <th scope="col" className="w-32 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="[&_td]:border-b [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5">
                                        {entries.map((entry, idx) => {
                                            const preview = getPreviewValues(entry);
                                            const actionNames = getSubmissionActionNames(entry, !selectedWorkflowId);
                                            const canEdit = entry.allowEditAfterSubmit && (!!selectedWorkflowId || (entry.workflowDetails?.length || 0) <= 1);
                                            return (
                                                <tr
                                                    key={entry.rowId}
                                                    className="cursor-pointer hover:bg-muted/50 focus-within:bg-muted/50 [&:last-child>td]:border-b-0"
                                                    onClick={() => handleOpenEntry(entry, false)}
                                                >
                                                    <td className="text-right text-xs tabular-nums text-muted-foreground">{(rangeStart + idx).toLocaleString()}</td>
                                                    <td><p title={preview.join(' · ')} className="line-clamp-2 break-words font-medium text-foreground"><SubmissionPreview values={preview} /></p></td>
                                                    <td><p className="break-words text-xs text-muted-foreground">{actionNames}</p></td>
                                                    <td className="break-words text-xs text-muted-foreground">{entry.projectName || '—'}</td>
                                                    <td>
                                                        <time dateTime={entry.submittedAt} title={timeAgo(entry.submittedAt)} className="block text-xs tabular-nums text-foreground">
                                                            {formatDate(entry.submittedAt)}
                                                        </time>
                                                    </td>
                                                    <td>
                                                        <SubmissionRowActions
                                                            canEdit={canEdit}
                                                            onEdit={() => handleOpenEntry(entry, true)}
                                                            onView={() => handleOpenEntry(entry, false)}
                                                        />
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}

                </ContentLoader>
                {!fetchError && (entries.length > 0 || pagination.hasPreviousPage || pagination.hasNextPage) && (
                    <nav
                        aria-label="Submissions pagination"
                        aria-busy={loading}
                        className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 rounded-b-lg border border-border bg-secondary px-2 py-1.5 text-sm max-[359px]:gap-1 max-[359px]:px-1 sm:gap-4 sm:px-3"
                    >
                        <div className="flex min-w-0 items-center gap-1.5 tabular-nums max-[359px]:gap-1 sm:gap-2.5">
                            <div className="relative shrink-0">
                                <select
                                    value={perPage}
                                    onChange={event => {
                                        setCursorHistory([null]);
                                        setCursorIndex(0);
                                        setPerPage(Number(event.target.value));
                                    }}
                                    aria-label="Rows per page"
                                    disabled={loading}
                                    className="h-8 appearance-none rounded-md border border-border bg-card pl-1.5 pr-5 text-xs font-medium text-foreground hover:border-primary-line disabled:opacity-60 max-[359px]:pl-1 max-[359px]:pr-[18px] max-[359px]:text-[11px] sm:pl-2 sm:pr-7"
                                >
                                    {SUBMISSION_PAGE_SIZES.map(size => (
                                        <option key={size} value={size}>{size} rows</option>
                                    ))}
                                </select>
                                <ChevronDown aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-1 my-auto size-3.5 text-muted-foreground sm:right-2" />
                            </div>
                            <p role="status" title={visibleRange + totalLabel} className="min-w-0 truncate text-xs text-muted-foreground max-[359px]:text-[11px]">
                                <span className="font-medium text-foreground">{visibleRange}</span>
                                {totalLabel}
                            </p>
                        </div>

                        <div className="inline-flex items-stretch divide-x divide-border rounded-md border border-border bg-card tabular-nums">
                            <button
                                type="button"
                                onClick={() => { if (!loading) handlePreviousPage(); }}
                                disabled={cursorIndex === 0}
                                aria-disabled={loading || undefined}
                                aria-label="Previous page"
                                className="inline-flex min-h-8 min-w-7 shrink-0 items-center justify-center gap-1 rounded-l-md px-1 text-foreground transition-colors enabled:hover:bg-accent disabled:text-muted-foreground disabled:opacity-60 max-[359px]:min-w-6 max-[359px]:px-0 sm:px-2"
                            >
                                <ChevronLeft aria-hidden="true" className="size-4" />
                                <span className="hidden text-xs font-medium sm:inline">Previous</span>
                            </button>
                            <span aria-current="page" className="flex items-center whitespace-nowrap px-1.5 text-xs font-medium text-foreground max-[359px]:px-1 max-[359px]:text-[11px] sm:px-2.5">
                                <span className="sr-only sm:not-sr-only">{pageLabel}</span>
                                <span aria-hidden="true" className="sm:hidden">{currentPage}{pagination.totalPages ? ` / ${pagination.totalPages}` : ''}</span>
                            </span>
                            <button
                                type="button"
                                onClick={() => { if (!loading) handleNextPage(); }}
                                disabled={!pagination.hasNextPage}
                                aria-disabled={loading || undefined}
                                aria-label="Next page"
                                className="inline-flex min-h-8 min-w-7 shrink-0 items-center justify-center gap-1 rounded-r-md px-1 text-primary transition-colors enabled:hover:bg-primary-soft disabled:text-muted-foreground disabled:opacity-60 max-[359px]:min-w-6 max-[359px]:px-0 sm:px-2"
                            >
                                <span className="hidden text-xs font-medium sm:inline">Next</span>
                                <ChevronRight aria-hidden="true" className="size-4" />
                            </button>
                        </div>
                    </nav>
                )}
            </div>
            {selectedEntry && (
                <FormViewerModal
                    open={!!selectedEntry}
                    onClose={() => setSelectedEntry(null)}
                    workflow={buildViewerWorkflow(selectedEntry, isEditMode, !!selectedWorkflowId)}
                    projectId={selectedEntry.projectId || ''}
                    rowId={selectedEntry.rowId}
                    onSubmitSuccess={handleEntrySubmitSuccess}
                    readOnly={!isEditMode || !selectedEntry.allowEditAfterSubmit || (!selectedWorkflowId && (selectedEntry.workflowDetails?.length || 0) > 1)}
                />
            )}
            <SubmissionSuccessModal
                open={isSubmitSuccessOpen}
                onClose={() => setIsSubmitSuccessOpen(false)}
                submittedFields={submittedFields}
                title="Update Successful"
                description="Your submitted entry has been updated."
                emptyMessage="Entry updated successfully."
            />
        </div>
    );
}

const EMPTY_PAGINATION: PaginationInfo = {
    limit: DEFAULT_TABLE_PAGE_SIZE,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
    nextCursor: null,
    exactTotal: true,
};
