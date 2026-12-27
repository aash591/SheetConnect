'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import {
    Search,
    RefreshCw,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    CheckCircle2,
    Columns3,
    FolderOpen,
    CalendarClock,
    ArrowDownUp,
} from 'lucide-react';
import { ContentLoader, Skeleton } from '@/components/ui/Skeleton';
import { SearchBar } from '@/components/ui/SearchBar';
import { Button } from '@/components/ui/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import TaskCard from './TaskCard';
import TaskReportMenu from './TaskReportMenu';
import { TaskSearchFilters } from './TaskSearchFilters';
import type { TaskFilterAction, TaskSearchFilter } from '@/lib/utils/task-search-filters';
import type { PendingTask, TaskCardView } from './TaskCard';
import AssignedWorkflowCard, { ActionWorkflow } from './AssignedWorkflowCard';
import { cn } from '@/lib/utils';
import { compareByDueDate, isTaskDue } from '@/lib/utils/task-due-date';

interface PaginationInfo {
    page: number;
    limit: number;
    total: number | null;
    totalPages: number | null;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
    exactTotal?: boolean;
    itemType?: 'tasks' | 'groups';
    totalTasks?: number | null;
    totalGroups?: number | null;
}

interface PendingTasksListProps {
    projectId?: string;
    onTaskCompleted?: (taskId: string) => void;
    onGoToActions?: () => void;
    actionWorkflows?: ActionWorkflow[];
    reportWorkflows?: ActionWorkflow[];
    projectSelector?: React.ReactNode;
}

type TaskViewMode = 'cards' | 'list' | 'kanban';

interface TaskGroup {
    id: string;
    projectId: string | null;
    workflowId: string | null;
    projectName: string;
    workflowName: string;
    stageNumber: number | null;
    actionCreatedAt: string | null;
    totalCount: number;
    tasks: PendingTask[];
    /** The Due lane has no separate page of tasks to fetch. */
    isDueLane?: boolean;
}

type TaskGroupSummary = Omit<TaskGroup, 'tasks'>;

interface KanbanGroupLoadState {
    page: number;
    hasNextPage: boolean;
    isLoading: boolean;
}

const KANBAN_PAGE_SIZE = 20;
const DUE_LANE_GROUP_ID = '__due__';
const taskSortOptions = [
    { value: 'default', label: 'Default order' },
    { value: 'due-asc', label: 'Earliest due first' },
    { value: 'due-desc', label: 'Latest due first' },
    { value: 'created-desc', label: 'Newest tasks first' },
    { value: 'created-asc', label: 'Oldest tasks first' },
    { value: 'row-asc', label: 'Sheet row order (ascending)' },
    { value: 'row-desc', label: 'Sheet row order (descending)' },
] as const;
type TaskSort = typeof taskSortOptions[number]['value'];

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

const EMPTY_PAGINATION: PaginationInfo = {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
    exactTotal: true,
    itemType: 'tasks',
    totalTasks: 0,
    totalGroups: 0,
};

const getProjectLabel = (task: PendingTask) =>
    task.projectName?.trim() || 'Unassigned Project';

const getWorkflowLabel = (task: PendingTask) =>
    task.workflowName?.trim() || task.title?.trim() || 'General Tasks';

const getNaturalActionOrder = (workflowName: string) => {
    const normalizedName = workflowName.trim().toLowerCase();
    const numericPrefix = normalizedName.match(/^(\d+)(?:st|nd|rd|th)?\b/);
    if (numericPrefix) return Number(numericPrefix[1]);

    const ordinalWords: Record<string, number> = {
        first: 1,
        second: 2,
        third: 3,
        fourth: 4,
        fifth: 5,
        sixth: 6,
        seventh: 7,
        eighth: 8,
        ninth: 9,
        tenth: 10,
    };
    const firstWord = normalizedName.split(/\s+/)[0];
    return ordinalWords[firstWord] ?? Number.MAX_SAFE_INTEGER;
};

const sortTaskGroups = <T extends {
    projectName: string;
    stageNumber: number | null;
    actionCreatedAt: string | null;
    workflowName: string;
}>(groups: T[]) =>
    [...groups].sort((left, right) => {
        const projectCompare = left.projectName.localeCompare(right.projectName);
        if (projectCompare !== 0) return projectCompare;

        const leftStage = left.stageNumber ?? Number.MAX_SAFE_INTEGER;
        const rightStage = right.stageNumber ?? Number.MAX_SAFE_INTEGER;
        if (leftStage !== rightStage) return leftStage - rightStage;

        const naturalOrderDifference = getNaturalActionOrder(left.workflowName)
            - getNaturalActionOrder(right.workflowName);
        if (naturalOrderDifference !== 0) return naturalOrderDifference;

        const leftCreatedAt = left.actionCreatedAt ? new Date(left.actionCreatedAt).getTime() : Number.MAX_SAFE_INTEGER;
        const rightCreatedAt = right.actionCreatedAt ? new Date(right.actionCreatedAt).getTime() : Number.MAX_SAFE_INTEGER;
        if (leftCreatedAt !== rightCreatedAt) return leftCreatedAt - rightCreatedAt;

        return left.workflowName.localeCompare(right.workflowName);
    });

const getTaskGroupId = (task: PendingTask) =>
    `${task.projectId || getProjectLabel(task)}::${task.workflowId || `${getWorkflowLabel(task)}:${task.stageNumber ?? 'none'}`}`;

const buildTaskGroups = (tasks: PendingTask[], groupSummaries: TaskGroupSummary[]): TaskGroup[] => {
    const groupMap = new Map<string, TaskGroup>();

    for (const task of tasks) {
        const groupId = getTaskGroupId(task);
        const existingGroup = groupMap.get(groupId);
        if (existingGroup) {
            existingGroup.tasks.push(task);
            existingGroup.totalCount++;
            continue;
        }

        groupMap.set(groupId, {
            id: groupId,
            projectId: task.projectId || null,
            workflowId: task.workflowId || null,
            projectName: getProjectLabel(task),
            workflowName: getWorkflowLabel(task),
            stageNumber: task.stageNumber,
            actionCreatedAt: task.workflowCreatedAt,
            totalCount: 1,
            tasks: [task],
        });
    }

    // The server already resolved the trigger order. Only unordered groups need a local sort.
    const orderedGroups: TaskGroup[] = [];
    for (const summary of groupSummaries) {
        const group = groupMap.get(summary.id);
        if (!group) continue;
        group.totalCount = Math.max(summary.totalCount, group.tasks.length);
        orderedGroups.push(group);
        groupMap.delete(summary.id);
    }
    return orderedGroups.concat(sortTaskGroups(Array.from(groupMap.values())));
};

/**
 * The cross-workflow "Due" lane: every loaded task that is due today or overdue,
 * pinned as the first column.
 *
 * Includes tasks from the workflow pages and supplemental tasks fetched for
 * this lane. Returns null when nothing is due.
 */
const buildDueLaneGroup = (
    tasks: PendingTask[],
    nowMs: number,
    sort: TaskSort,
): TaskGroup | null => {
    const dueTasks = tasks
        .filter((task) => isTaskDue(task.dueDate, nowMs))
        .sort((left, right) => {
            switch (sort) {
                case 'created-asc': return Date.parse(left.createdAt) - Date.parse(right.createdAt);
                case 'created-desc': return Date.parse(right.createdAt) - Date.parse(left.createdAt);
                case 'due-desc': return compareByDueDate(right, left);
                case 'row-asc':
                case 'row-desc': {
                    const sheetOrder = left.tableId.localeCompare(right.tableId);
                    if (sheetOrder) return sheetOrder;

                    if (left.rowSortKey == null || right.rowSortKey == null) {
                        return Number(left.rowSortKey == null) - Number(right.rowSortKey == null)
                            || left.id.localeCompare(right.id);
                    }

                    const rowOrder = left.rowSortKey - right.rowSortKey || left.rowId.localeCompare(right.rowId);
                    return (sort === 'row-asc' ? rowOrder : -rowOrder) || left.id.localeCompare(right.id);
                }
                default: return compareByDueDate(left, right);
            }
        });

    if (dueTasks.length === 0) return null;

    return {
        id: DUE_LANE_GROUP_ID,
        projectId: null,
        workflowId: null,
        projectName: 'All actions',
        workflowName: 'Due',
        stageNumber: null,
        actionCreatedAt: null,
        totalCount: dueTasks.length,
        tasks: dueTasks,
        isDueLane: true,
    };
};

const viewOptions: Array<{
    id: TaskViewMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    cardView: TaskCardView;
}> = [
    { id: 'kanban', label: 'Kanban', icon: Columns3, cardView: 'kanban' },
];

export default function PendingTasksList({
    projectId,
    onTaskCompleted,
    onGoToActions,
    actionWorkflows = [],
    reportWorkflows = actionWorkflows,
    projectSelector,
}: PendingTasksListProps) {
    const [tasks, setTasks] = useState<PendingTask[]>([]);
    const [supplementalDueTasks, setSupplementalDueTasks] = useState<PendingTask[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
    const [loading, setLoading] = useState(true);
    const [taskLoadFailed, setTaskLoadFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [submittedTotal, setSubmittedTotal] = useState<number | null>(null);
    const [searchInput, setSearchInput] = useState('');
    const [filterState, setFilterState] = useState<{ projectId?: string; filters: TaskSearchFilter[] }>();
    const [filterOptions, setFilterOptions] = useState<{ projectId?: string; actions: TaskFilterAction[] }>();
    const taskFilters = filterState?.projectId === projectId ? filterState?.filters ?? [] : [];
    const serializedFilters = taskFilters.length > 0 ? JSON.stringify(taskFilters) : '';
    const [taskSort, setTaskSort] = useState<TaskSort>('default');
    const [appliedTaskSort, setAppliedTaskSort] = useState<TaskSort>('default');
    const [currentPage, setCurrentPage] = useState(1);
    const [perPage, setPerPage] = useState(20);
    const [viewMode] = useState<TaskViewMode>('kanban');
    const [taskGroupSummaries, setTaskGroupSummaries] = useState<TaskGroupSummary[]>([]);
    const reportActions = useMemo(() => {
        const actions = new Map<string, Pick<ActionWorkflow, 'id' | 'name' | 'projectId' | 'projectName'>>();
        for (const group of taskGroupSummaries) {
            if (group.workflowId) actions.set(group.workflowId, {
                id: group.workflowId,
                name: group.workflowName,
                projectId: group.projectId,
                projectName: group.projectName,
            });
        }
        for (const action of reportWorkflows) {
            if (!actions.has(action.id)) actions.set(action.id, action);
        }
        return Array.from(actions.values());
    }, [taskGroupSummaries, reportWorkflows]);
    const [kanbanGroupLoadState, setKanbanGroupLoadState] = useState<Record<string, KanbanGroupLoadState>>({});
    // Re-evaluated every minute so cards cross into the Due lane on their own,
    // including over a midnight rollover, without needing a refresh.
    const [nowMs, setNowMs] = useState(() => Date.now());
    const debouncedSearch = useDebounce(searchInput, 400);
    const isSearchActive = searchInput.trim().length > 0 || Boolean(serializedFilters);
    const hasAppliedSearch = Boolean(debouncedSearch.trim() || serializedFilters);
    const containerRef = useRef<HTMLDivElement>(null);
    const loadingGroupIdsRef = useRef(new Set<string>());
    const taskRequestRef = useRef<AbortController | null>(null);
    const loadedFiltersRef = useRef<{ search: string; filters: string; projectId?: string } | null>(null);
    const chainedTaskRefreshRef = useRef<number | null>(null);
    const isListMobile = useMediaQuery('(max-width: 768px)');

    const fetchData = useCallback(async (isRefresh = false) => {
        taskRequestRef.current?.abort();
        const controller = new AbortController();
        taskRequestRef.current = controller;
        loadingGroupIdsRef.current.clear();
        try {
            setTaskLoadFailed(false);
            if (isRefresh) setRefreshing(true);
            else setLoading(true);

            const params = new URLSearchParams();

            params.set('page', '1');
            params.set('limit', KANBAN_PAGE_SIZE.toString());
            if (serializedFilters) params.set('filters', serializedFilters);
            if (debouncedSearch) {
                params.set('search', debouncedSearch);
                params.set('timeZone', Intl.DateTimeFormat().resolvedOptions().timeZone);
            }
            if (projectId) params.set('projectId', projectId);
            if (taskSort !== 'default') params.set('sort', taskSort);
            params.set('kanbanView', 'true');

            const res = await fetch(`/api/admin/tasks/assigned?${params.toString()}`, {
                credentials: 'include',
                signal: controller.signal,
            });
            const json = await res.json();
            if (controller.signal.aborted) return;
            if (!res.ok || !json.success) throw new Error(json.error || 'Failed to fetch tasks');

            const allTasks: PendingTask[] = json.data || [];
            const nextSummaries: TaskGroupSummary[] = json.groupSummaries || [];
            // Keep sorted workflow pages intact while filling the Due lane.
            const supplementalIds = new Set<string>(taskSort === 'default' ? [] : json.supplementalTaskIds);
            const nextTasks = allTasks.filter((task) => !supplementalIds.has(task.id));
            const loadedCountByGroup = new Map<string, number>();
            for (const task of nextTasks) {
                const groupId = getTaskGroupId(task);
                loadedCountByGroup.set(groupId, (loadedCountByGroup.get(groupId) ?? 0) + 1);
            }

            setTasks(nextTasks);
            setAppliedTaskSort(taskSort);
            loadedFiltersRef.current = { search: debouncedSearch, filters: serializedFilters, projectId };
            setSupplementalDueTasks(allTasks.filter((task) => supplementalIds.has(task.id)));
            setTaskGroupSummaries(nextSummaries);
            setFilterOptions({ projectId, actions: json.filterActions ?? [] });
            setPagination(json.pagination || EMPTY_PAGINATION);
            setKanbanGroupLoadState(Object.fromEntries(
                nextSummaries.map((group) => [
                    group.id,
                    {
                        page: 1,
                        hasNextPage: (loadedCountByGroup.get(group.id) || 0) < group.totalCount,
                        isLoading: false,
                    },
                ]),
            ));
        } catch (error) {
            if (!controller.signal.aborted) {
                setTaskLoadFailed(true);
                console.error('Failed to fetch tasks:', error);
            }
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [debouncedSearch, projectId, serializedFilters, taskSort]);

    const fetchSubmittedTotal = useCallback(async () => {
        try {
            const params = new URLSearchParams({ limit: '1' });
            if (projectId) params.set('projectId', projectId);

            const response = await fetch(`/api/admin/submissions/mine?${params.toString()}`, {
                credentials: 'include',
            });
            const json = await response.json();
            if (json.success) {
                setSubmittedTotal(Number(json.data?.summaryTotal ?? 0));
            }
        } catch (error) {
            console.error('Failed to fetch submission total:', error);
        }
    }, [projectId]);

    useEffect(() => {
        const loadedFilters = loadedFiltersRef.current;
        const keepBoardVisible = loadedFilters?.search === debouncedSearch &&
            loadedFilters.filters === serializedFilters && loadedFilters.projectId === projectId;
        void fetchData(keepBoardVisible);
        return () => {
            taskRequestRef.current?.abort();
            if (chainedTaskRefreshRef.current !== null) {
                window.clearTimeout(chainedTaskRefreshRef.current);
                chainedTaskRefreshRef.current = null;
            }
        };
    }, [debouncedSearch, fetchData, projectId, serializedFilters]);

    useEffect(() => {
        void fetchSubmittedTotal();
    }, [fetchSubmittedTotal]);

    useEffect(() => {
        const intervalId = window.setInterval(() => setNowMs(Date.now()), 60000);
        return () => window.clearInterval(intervalId);
    }, []);

    useEffect(() => {
        const handleSubmissionRefresh = () => {
            fetchData(true);
            void fetchSubmittedTotal();
        };

        window.addEventListener('sheetconnect:refresh-pending-tasks', handleSubmissionRefresh);
        return () => {
            window.removeEventListener('sheetconnect:refresh-pending-tasks', handleSubmissionRefresh);
        };
    }, [fetchData, fetchSubmittedTotal]);

    const taskGroups = useMemo(() => buildTaskGroups(tasks, taskGroupSummaries), [tasks, taskGroupSummaries]);
    const dueLane = useMemo(
        () => buildDueLaneGroup([...tasks, ...supplementalDueTasks], nowMs, appliedTaskSort),
        [tasks, supplementalDueTasks, nowMs, appliedTaskSort],
    );
    const effectiveViewMode = viewMode;
    const activeView = viewOptions.find((option) => option.id === effectiveViewMode) || viewOptions[0];
    const visibleTaskGroups = useMemo(() => dueLane ? [dueLane, ...taskGroups] : taskGroups, [dueLane, taskGroups]);
    const visibleTaskCount = useMemo(
        () => visibleTaskGroups.reduce((count, group) => count + group.tasks.length, 0),
        [visibleTaskGroups],
    );
    const totalTaskCount = pagination.totalTasks ?? pagination.total ?? tasks.length;
    const totalGroupCount = pagination.totalGroups ?? taskGroupSummaries.length ?? taskGroups.length;

    useEffect(() => {
        setCurrentPage(1);
    }, [debouncedSearch, perPage, projectId]);

    useEffect(() => {
        if (typeof pagination.totalPages !== 'number' || pagination.totalPages < 1) return;
        if (currentPage <= pagination.totalPages) return;
        setCurrentPage(pagination.totalPages);
    }, [currentPage, pagination.totalPages]);

    const handleTaskCompleted = (taskId: string) => {
        const completedTask = tasks.find((task) => task.id === taskId)
            ?? supplementalDueTasks.find((task) => task.id === taskId);

        setTasks((prev) => prev.filter((task) => task.id !== taskId));
        setSupplementalDueTasks((prev) => prev.filter((task) => task.id !== taskId));

        if (completedTask) {
            // Decrement the task's real workflow group. The Due lane is derived
            // and carries no server-side count, so it must not be picked up here.
            const completedGroupId = getTaskGroupId(completedTask);
            setTaskGroupSummaries((current) => current
                .map((group) => group.id === completedGroupId
                    ? { ...group, totalCount: Math.max(0, group.totalCount - 1) }
                    : group)
                .filter((group) => group.totalCount > 0));
        }

        onTaskCompleted?.(taskId);

        // A completed stage usually triggers the next one, which may create a
        // brand-new card (with its own due date) for this same row. Those
        // workflow effects run on a background queue on the server, so they are
        // not guaranteed to be done when the submit call returns -- refresh once
        // now, and once shortly after to pick up a trigger that landed late.
        void fetchData(true);
        void fetchSubmittedTotal();

        if (chainedTaskRefreshRef.current !== null) {
            window.clearTimeout(chainedTaskRefreshRef.current);
        }
        chainedTaskRefreshRef.current = window.setTimeout(() => {
            chainedTaskRefreshRef.current = null;
            void fetchData(true);
            void fetchSubmittedTotal();
        }, 1500);
    };

    const loadMoreTaskGroup = useCallback(async (group: TaskGroup) => {
        // Only workflow columns have their own pages.
        const signal = taskRequestRef.current?.signal;
        if (group.isDueLane || loading || refreshing || taskSort !== appliedTaskSort || !signal || signal.aborted) return;

        const groupState = kanbanGroupLoadState[group.id];
        if (!groupState?.hasNextPage || groupState.isLoading || loadingGroupIdsRef.current.has(group.id)) {
            return;
        }

        loadingGroupIdsRef.current.add(group.id);
        setKanbanGroupLoadState((current) => ({
            ...current,
            [group.id]: {
                ...current[group.id],
                isLoading: true,
            },
        }));

        try {
            const nextPage = groupState.page + 1;
            const params = new URLSearchParams({
                page: nextPage.toString(),
                limit: KANBAN_PAGE_SIZE.toString(),
                includeGroupTasks: 'true',
                paginateGroupTasks: 'true',
            });

            if (serializedFilters) params.set('filters', serializedFilters);
            if (debouncedSearch) {
                params.set('search', debouncedSearch);
                params.set('timeZone', Intl.DateTimeFormat().resolvedOptions().timeZone);
            }
            if (projectId) params.set('projectId', projectId);
            if (group.projectId) params.set('groupProjectId', group.projectId);
            if (taskSort !== 'default') params.set('sort', taskSort);
            if (group.workflowId) {
                params.set('workflowId', group.workflowId);
            } else {
                params.set('workflowName', group.workflowName);
                if (group.stageNumber !== null) {
                    params.set('stageNumber', group.stageNumber.toString());
                }
            }

            const response = await fetch(`/api/admin/tasks/assigned?${params.toString()}`, {
                credentials: 'include',
                signal,
            });
            const json = await response.json();
            if (signal.aborted) return;

            if (!json.success) throw new Error(json.error || 'Failed to load more tasks');

            const nextTasks: PendingTask[] = json.data || [];
            const nextTaskIds = new Set(nextTasks.map((task) => task.id));
            setSupplementalDueTasks((current) => current.filter((task) => !nextTaskIds.has(task.id)));
            setTasks((currentTasks) => {
                const existingIds = new Set(currentTasks.map((task) => task.id));
                return [
                    ...currentTasks,
                    ...nextTasks.filter((task) => !existingIds.has(task.id)),
                ];
            });
            setKanbanGroupLoadState((current) => ({
                ...current,
                [group.id]: {
                    page: json.pagination?.page || nextPage,
                    hasNextPage: Boolean(json.pagination?.hasNextPage),
                    isLoading: false,
                },
            }));
        } catch (error) {
            if (signal.aborted) return;
            console.error(`Failed to load more tasks for ${group.workflowName}:`, error);
            setKanbanGroupLoadState((current) => ({
                ...current,
                [group.id]: {
                    ...current[group.id],
                    isLoading: false,
                },
            }));
        } finally {
            if (!signal.aborted) loadingGroupIdsRef.current.delete(group.id);
        }
    }, [appliedTaskSort, debouncedSearch, kanbanGroupLoadState, loading, projectId, refreshing, serializedFilters, taskSort]);

    const handlePageChange = (newPage: number) => {
        setCurrentPage(newPage);
        containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const getPageNumbers = (): (number | '...')[] => {
        if (typeof pagination.totalPages !== 'number') return [];

        const total = pagination.totalPages;
        const current = pagination.page;
        if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

        const pages: (number | '...')[] = [1];
        if (current > 3) pages.push('...');

        const start = Math.max(2, current - 1);
        const end = Math.min(total - 1, current + 1);
        for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
            pages.push(pageNumber);
        }

        if (current < total - 2) pages.push('...');
        pages.push(total);
        return pages;
    };

    const shouldShowPagination = typeof pagination.totalPages === 'number'
        ? pagination.totalPages > 1
        : Boolean(pagination.hasPreviousPage || pagination.hasNextPage);
    const shouldShowPaginationControls = shouldShowPagination;

    const renderActionWorkflows = () => {
        if (isSearchActive || actionWorkflows.length === 0) return null;

        if (effectiveViewMode === 'list') {
            if (isListMobile) {
                return (
                    <div className="space-y-3">
                        {actionWorkflows.map((workflow, index) => (
                            <AssignedWorkflowCard
                                key={workflow.id}
                                workflow={workflow}
                                projectId={workflow.projectId || projectId || ''}
                                serialNumber={index + 1}
                                view="list-mobile"
                            />
                        ))}
                    </div>
                );
            }

            return (
                <div className="w-full overflow-x-auto border-y border-slate-200">
                    <table className="w-full min-w-[880px] border-collapse">
                        <thead>
                            <tr>
                                <th className="w-[56px] px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    #
                                </th>
                                <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    Form
                                </th>
                                <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    Project
                                </th>
                                <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    Team
                                </th>
                                <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    Updated
                                </th>
                                <th className="w-[112px] px-5 py-3.5 text-right text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                    Actions
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {actionWorkflows.map((workflow, index) => (
                                <AssignedWorkflowCard
                                    key={workflow.id}
                                    workflow={workflow}
                                    projectId={workflow.projectId || projectId || ''}
                                    serialNumber={index + 1}
                                    view="list"
                                />
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        }

        if (effectiveViewMode === 'kanban') {
            return (
                <div className="flex flex-wrap gap-2">
                    {actionWorkflows.map((workflow) => (
                        <div key={workflow.id} className="w-full sm:w-[340px]">
                            <AssignedWorkflowCard
                                workflow={workflow}
                                projectId={workflow.projectId || projectId || ''}
                                view="kanban"
                            />
                        </div>
                    ))}
                </div>
            );
        }

        return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 min-w-0">
                {actionWorkflows.map((workflow) => (
                    <AssignedWorkflowCard
                        key={workflow.id}
                        workflow={workflow}
                        projectId={workflow.projectId || projectId || ''}
                        view={activeView.cardView}
                    />
                ))}
            </div>
        );
    };

    const renderTaskGroups = () => {
        if (visibleTaskGroups.length === 0) return null;

        if (effectiveViewMode === 'kanban') {
            return (
                <KanbanBoard
                    groups={visibleTaskGroups}
                    groupLoadState={kanbanGroupLoadState}
                    onLoadMore={loadMoreTaskGroup}
                    onTaskCompleted={handleTaskCompleted}
                />
            );
        }

        if (effectiveViewMode === 'list') {
            let serialNumber = 0;

            return (
                <div className="space-y-5">
                    {visibleTaskGroups.map((group) => {
                        const groupStartIndex = serialNumber + 1;
                        serialNumber += group.tasks.length;

                        return (
                            <section
                                key={group.id}
                                className="space-y-3"
                            >
                                <TaskGroupHeader group={group} variant="list" />
                                {isListMobile ? (
                                    <div className="space-y-3">
                                        {group.tasks.map((task, index) => (
                                            <TaskCard
                                                key={task.id}
                                                task={task}
                                                projectId={task.projectId}
                                                onCompleted={() => handleTaskCompleted(task.id)}
                                                serialNumber={groupStartIndex + index}
                                                view="list-mobile"
                                            />
                                        ))}
                                    </div>
                                ) : (
                                    <div className="w-full overflow-x-auto border-y border-slate-200">
                                        <table className="w-full min-w-[880px] border-collapse">
                                            <thead>
                                                <tr>
                                                    <th className="w-[56px] px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        #
                                                    </th>
                                                    <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        Preview
                                                    </th>
                                                    <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        Action
                                                    </th>
                                                    <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        Project
                                                    </th>
                                                    <th className="px-5 py-3.5 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        Created
                                                    </th>
                                                    <th className="w-[112px] px-5 py-3.5 text-right text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                                                        Actions
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {group.tasks.map((task, index) => (
                                                    <TaskCard
                                                        key={task.id}
                                                        task={task}
                                                        projectId={task.projectId}
                                                        onCompleted={() => handleTaskCompleted(task.id)}
                                                        serialNumber={groupStartIndex + index}
                                                        view="list"
                                                    />
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        );
                    })}
                </div>
            );
        }

        return (
            <div className="space-y-5">
                {visibleTaskGroups.map((group) => (
                    <section key={group.id} className="space-y-3">
                        <TaskGroupHeader group={group} variant="cards" />
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
                            {group.tasks.map((task) => (
                                <TaskCard
                                    key={task.id}
                                    task={task}
                                    projectId={task.projectId}
                                    onCompleted={() => handleTaskCompleted(task.id)}
                                    view={activeView.cardView}
                                />
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        );
    };

    return (
        <div ref={containerRef} data-task-list className="flex min-h-0 flex-1 flex-col gap-2.5">
            <dl className="flex flex-wrap items-baseline gap-2">
                <div className="flex items-baseline gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
                    <dt className="text-sm text-muted-foreground">Pending tasks</dt>
                    <dd className="text-sm font-semibold tabular-nums text-foreground">
                        {loading ? <Skeleton className="h-5 w-9" /> : totalTaskCount.toLocaleString()}
                    </dd>
                </div>
                <div className="flex items-baseline gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
                    <dt className="text-sm text-muted-foreground">Submitted</dt>
                    <dd className="text-sm font-semibold tabular-nums text-foreground">
                        {submittedTotal === null ? <Skeleton className="h-5 w-9" /> : submittedTotal.toLocaleString()}
                    </dd>
                </div>
            </dl>

            {renderActionWorkflows()}

            <div
                data-task-search-sticky
                className="sticky top-0 z-30 flex shrink-0 flex-col gap-2 bg-background lg:flex-row lg:items-center lg:justify-between"
            >
                <div className="flex min-w-0 flex-wrap items-center gap-2 lg:flex-1">
                    <SearchBar
                        value={searchInput}
                        onChange={(event) => setSearchInput(event.target.value)}
                        aria-label={serializedFilters ? 'Search selected actions and fields' : 'Search tasks, workflows or dates'}
                        placeholder={serializedFilters ? 'Search within filters…' : 'Search tasks, workflows or dates...'}
                        className="h-9"
                        containerClassName="min-w-0 flex-[1_1_100%] sm:flex-1 lg:max-w-lg"
                        endControl={(
                            <TaskSearchFilters
                                key={projectId ?? 'all'}
                                projectId={projectId}
                                actions={filterOptions?.projectId === projectId ? filterOptions?.actions ?? [] : []}
                                value={taskFilters}
                                onChange={(filters) => setFilterState({ projectId, filters })}
                            />
                        )}
                    />
                    <Select
                        value={taskSort}
                        onValueChange={(value) => {
                            const option = taskSortOptions.find((item) => item.value === value);
                            if (option) setTaskSort(option.value);
                        }}
                    >
                        <SelectTrigger
                            aria-label="Sort tasks"
                            className="h-9 w-auto shrink-0 gap-1.5 rounded-md bg-card px-2 hover:bg-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring sm:px-3"
                        >
                            <ArrowDownUp className="size-4 text-primary" aria-hidden="true" />
                            <SelectValue>
                                <span className="sm:hidden">Sort</span>
                                <span className="hidden sm:inline">
                                    {taskSort === 'default' ? 'Sort' : taskSortOptions.find((option) => option.value === taskSort)?.label}
                                </span>
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent align="end" className="select-content-auto-width">
                            {taskSortOptions.map(({ value, label }) => (
                                <SelectItem key={value} value={value}>{label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <TaskReportMenu projectId={projectId} actions={reportActions} />
                </div>

                {projectSelector && <div className="w-full shrink-0 lg:w-auto">{projectSelector}</div>}
            </div>

            <div aria-busy={loading || refreshing} className="flex min-h-0 flex-1 flex-col gap-3 sm:gap-4">
                <ContentLoader
                    loading={loading}
                    minimumLoadingMs={200}
                    skeleton={<PendingTasksSkeleton viewMode={viewMode} isListMobile={isListMobile} />}
                    className="flex min-h-0 flex-1 flex-col"
                    contentClassName="flex min-h-0 flex-1 flex-col"
                >
                    {!loading && taskLoadFailed && (
                        <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-4">
                            <p role="alert" className="text-sm">Couldn’t load tasks.</p>
                            <Button type="button" size="sm" variant="outline" onClick={() => void fetchData()}>
                                Retry
                            </Button>
                        </div>
                    )}

                    {!loading && !taskLoadFailed && tasks.length === 0 && (
                        <div className="flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-4 sm:p-5">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                {hasAppliedSearch ? (
                                    <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                                ) : (
                                    <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                                )}
                                {hasAppliedSearch ? 'No matching tasks' : 'No pending tasks'}
                            </h3>
                            {debouncedSearch && (
                                <p className="break-all text-sm text-muted-foreground">No tasks match “{debouncedSearch}”.</p>
                            )}
                            {hasAppliedSearch ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchInput('');
                                        setFilterState({ projectId, filters: [] });
                                    }}
                                    className="rounded-md border border-border px-2.5 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
                                >
                                    Clear search and filters
                                </button>
                            ) : onGoToActions ? (
                                <button
                                    type="button"
                                    onClick={onGoToActions}
                                    className="text-sm font-medium text-primary hover:underline"
                                >
                                    Start a new action &rarr;
                                </button>
                            ) : null}
                        </div>
                    )}

                    {!loading && !taskLoadFailed && tasks.length > 0 && renderTaskGroups()}

                    {!loading && !taskLoadFailed && effectiveViewMode !== 'kanban' && shouldShowPaginationControls && (
                        <div className="flex items-center justify-between flex-wrap gap-2 py-2">
                            <div className="flex items-center gap-3 flex-wrap">
                                <span className="text-[13px] text-gray-500">
                                    {totalTaskCount === null || totalTaskCount === 0
                                        ? `Showing page ${pagination.page}`
                                        : `Showing ${((pagination.page - 1) * perPage) + 1}-${Math.min(((pagination.page - 1) * perPage) + tasks.length, totalTaskCount)} of ${totalTaskCount}`}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <span className="text-xs text-gray-400">
                                        Per page:
                                    </span>
                                    <select
                                        value={perPage}
                                        onChange={(event) => setPerPage(Number(event.target.value))}
                                        className="h-[34px] px-2 rounded-lg border border-gray-200 text-[13px] text-gray-700 bg-card cursor-pointer outline-none"
                                    >
                                        {[10, 20, 50, 100].map((count) => (
                                            <option key={count} value={count}>
                                                {count}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="flex items-center gap-1">
                                {typeof pagination.totalPages === 'number' ? (
                                    <>
                                        <button
                                            disabled={pagination.page <= 1}
                                            onClick={() => handlePageChange(1)}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronsLeft size={14} />
                                        </button>
                                        <button
                                            disabled={pagination.page <= 1}
                                            onClick={() => handlePageChange(pagination.page - 1)}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronLeft size={14} />
                                        </button>

                                        {getPageNumbers().map((pageNumber, index) =>
                                            pageNumber === '...' ? (
                                                <span key={`ellipsis-${index}`} className="px-1 text-[13px] text-gray-400">
                                                    ...
                                                </span>
                                            ) : (
                                                <button
                                                    key={pageNumber}
                                                    onClick={() => handlePageChange(pageNumber)}
                                                    className={cn(
                                                        'min-w-[34px] h-[34px] flex items-center justify-center rounded-lg text-[13px] transition-all',
                                                        pageNumber === pagination.page
                                                            ? 'border-[1.5px] border-primary bg-primary-soft text-primary font-bold'
                                                            : 'border border-gray-200 bg-card text-gray-700 hover:bg-gray-50',
                                                    )}
                                                >
                                                    {pageNumber}
                                                </button>
                                            ),
                                        )}

                                        <button
                                            disabled={pagination.page >= pagination.totalPages}
                                            onClick={() => handlePageChange(pagination.page + 1)}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronRight size={14} />
                                        </button>
                                        <button
                                            disabled={pagination.page >= pagination.totalPages}
                                            onClick={() => handlePageChange(pagination.totalPages ?? pagination.page)}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronsRight size={14} />
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button
                                            disabled={!pagination.hasPreviousPage}
                                            onClick={() => handlePageChange(Math.max(1, pagination.page - 1))}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronLeft size={14} />
                                        </button>
                                        <span className="px-2 text-[13px] text-gray-500">
                                            Page {pagination.page}
                                        </span>
                                        <button
                                            disabled={!pagination.hasNextPage}
                                            onClick={() => handlePageChange(pagination.page + 1)}
                                            className="min-w-[34px] h-[34px] flex items-center justify-center rounded-lg border border-gray-200 bg-card text-gray-700 text-[13px] transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                                        >
                                            <ChevronRight size={14} />
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </ContentLoader>
            </div>
        </div>
    );
}

function KanbanBoard({
    groups,
    groupLoadState,
    onLoadMore,
    onTaskCompleted,
}: {
    groups: TaskGroup[];
    groupLoadState: Record<string, KanbanGroupLoadState>;
    onLoadMore: (group: TaskGroup) => void;
    onTaskCompleted: (taskId: string) => void;
}) {
    const boardRef = useRef<HTMLDivElement>(null);
    const boardTrackRef = useRef<HTMLDivElement>(null);
    const dragStateRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        scrollLeft: number;
        hasMoved: boolean;
    } | null>(null);
    const horizontalScrollFrameRef = useRef(0);
    const [isDragging, setIsDragging] = useState(false);
    const [horizontalScroll, setHorizontalScroll] = useState({ value: 0, max: 0, thumbSize: 100 });
    const hasHorizontalOverflow = horizontalScroll.max > 1;

    useLayoutEffect(() => {
        const board = boardRef.current;
        const track = boardTrackRef.current;
        const scroller = board?.closest('main');
        const root = board?.closest<HTMLElement>('[data-task-list]');
        const searchBar = root?.querySelector<HTMLElement>('[data-task-search-sticky]');
        const content = searchBar?.nextElementSibling;
        if (!board || !track || !scroller || !root || !searchBar || !content) return;

        let animationFrame = 0;
        let wheelTarget: number | undefined;
        const minimumBoardHeight = 160;
        const measureBoard = () => {
            const viewportBottom = window.visualViewport
                ? window.visualViewport.offsetTop + window.visualViewport.height
                : window.innerHeight;
            const bounds = scroller.getBoundingClientRect();
            const bottom = Math.min(bounds.bottom, viewportBottom);
            const { paddingTop, paddingBottom } = getComputedStyle(scroller);
            const topPadding = parseFloat(paddingTop);
            const bottomPadding = parseFloat(paddingBottom);
            const boardTop = track.getBoundingClientRect().top;
            const toolbarSpace = searchBar.getBoundingClientRect().height
                + (parseFloat(getComputedStyle(root).rowGap) || 0)
                + boardTop - content.getBoundingClientRect().top;

            // Reserve the full board height so growing the viewport does not move the page's scroll limit.
            const trackHeight = Math.max(minimumBoardHeight, Math.round(bottom - bounds.top - topPadding - bottomPadding - toolbarSpace));
            const viewportHeight = Math.min(trackHeight, Math.max(minimumBoardHeight, Math.round(bottom - bottomPadding - boardTop)));
            track.style.setProperty('--task-board-track', `${trackHeight}px`);
            track.style.setProperty('--task-board-viewport', `${viewportHeight}px`);
        };

        const updateHeight = () => {
            window.cancelAnimationFrame(animationFrame);
            animationFrame = window.requestAnimationFrame(measureBoard);
        };

        const resetWheelTarget = () => { wheelTarget = undefined; };
        const scrollPageFirst = (event: WheelEvent) => {
            if (event.deltaY < 0) resetWheelTarget();
            if (!event.cancelable || event.ctrlKey || event.shiftKey || event.deltaY <= 0 || event.deltaY <= Math.abs(event.deltaX)) return;
            const maxScroll = scroller.scrollHeight - scroller.clientHeight;
            if (maxScroll - scroller.scrollTop <= 1) return;

            const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
                : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroller.clientHeight : 1;
            const delta = event.deltaY * unit;
            const useNativeMomentum = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && delta < 40;
            event.preventDefault();
            wheelTarget = Math.min(maxScroll, Math.max(scroller.scrollTop, wheelTarget ?? 0) + delta);
            scroller.scrollTo({ top: wheelTarget, behavior: useNativeMomentum ? 'instant' : 'auto' });
        };

        measureBoard();
        const resizeObserver = new ResizeObserver(updateHeight);
        resizeObserver.observe(scroller);
        resizeObserver.observe(searchBar);
        resizeObserver.observe(root);
        scroller.addEventListener('scroll', updateHeight, { passive: true });
        scroller.addEventListener('scrollend', resetWheelTarget);
        board.addEventListener('wheel', scrollPageFirst, { passive: false });
        window.addEventListener('resize', updateHeight);
        window.visualViewport?.addEventListener('resize', updateHeight);

        return () => {
            window.cancelAnimationFrame(animationFrame);
            resizeObserver.disconnect();
            scroller.removeEventListener('scroll', updateHeight);
            scroller.removeEventListener('scrollend', resetWheelTarget);
            board.removeEventListener('wheel', scrollPageFirst);
            window.removeEventListener('resize', updateHeight);
            window.visualViewport?.removeEventListener('resize', updateHeight);
        };
    }, []);

    useLayoutEffect(() => {
        const board = boardRef.current;
        if (!board) return;

        let animationFrame = 0;
        const updateScrollMetrics = () => {
            window.cancelAnimationFrame(animationFrame);
            animationFrame = window.requestAnimationFrame(() => {
                const max = Math.max(0, board.scrollWidth - board.clientWidth);
                setHorizontalScroll({
                    value: Math.min(board.scrollLeft, max),
                    max,
                    thumbSize: Math.min(100, Math.max(8, (board.clientWidth / board.scrollWidth) * 100)),
                });
            });
        };

        updateScrollMetrics();
        const resizeObserver = new ResizeObserver(updateScrollMetrics);
        resizeObserver.observe(board);
        if (board.firstElementChild) resizeObserver.observe(board.firstElementChild);
        window.addEventListener('resize', updateScrollMetrics);

        return () => {
            window.cancelAnimationFrame(animationFrame);
            resizeObserver.disconnect();
            window.removeEventListener('resize', updateScrollMetrics);
        };
    }, [groups.length]);

    useEffect(() => () => {
        window.cancelAnimationFrame(horizontalScrollFrameRef.current);
    }, []);

    const beginHorizontalDrag = (board: HTMLDivElement) => {
        board.style.scrollBehavior = 'auto';
    };

    const snapToNearestColumn = (board: HTMLDivElement) => {
        const columns = Array.from(board.querySelectorAll<HTMLElement>('[data-kanban-column]'));
        const nearestColumn = columns.reduce<HTMLElement | null>((nearest, column) => {
            if (!nearest) return column;
            return Math.abs(column.offsetLeft - board.scrollLeft) < Math.abs(nearest.offsetLeft - board.scrollLeft)
                ? column
                : nearest;
        }, null);

        if (nearestColumn) {
            const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            board.scrollTo({ left: nearestColumn.offsetLeft, behavior: reduceMotion ? 'instant' : 'smooth' });
        }
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        // Portaled dialogs bubble through the React tree but sit outside the board in the DOM.
        const target = event.target;
        if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
        if (target.closest('button:not([data-task-card-open]), a, input, select, textarea')) return;
        beginHorizontalDrag(event.currentTarget);

        dragStateRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            scrollLeft: event.currentTarget.scrollLeft,
            hasMoved: false,
        };
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const dragState = dragStateRef.current;
        if (!dragState || dragState.pointerId !== event.pointerId) return;

        const horizontalDistance = event.clientX - dragState.startX;
        const verticalDistance = event.clientY - dragState.startY;
        if (!dragState.hasMoved) {
            if (Math.abs(horizontalDistance) < 5 && Math.abs(verticalDistance) < 5) return;

            // Leave vertical gestures to the independently scrollable action list.
            if (Math.abs(verticalDistance) > Math.abs(horizontalDistance)) {
                dragStateRef.current = null;
                return;
            }

            dragState.hasMoved = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            beginHorizontalDrag(event.currentTarget);
        }

        setIsDragging(true);
        event.currentTarget.scrollLeft = dragState.scrollLeft - horizontalDistance;
        event.preventDefault();
    };

    const finishDragging = (event: React.PointerEvent<HTMLDivElement>) => {
        const dragState = dragStateRef.current;
        if (!dragState || dragState.pointerId !== event.pointerId) return;

        dragStateRef.current = null;
        setIsDragging(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }

        if (dragState.hasMoved && window.matchMedia('(max-width: 639px)').matches) {
            snapToNearestColumn(event.currentTarget);
        }
    };

    const handleBoardScroll = (event: React.UIEvent<HTMLDivElement>) => {
        const board = event.currentTarget;
        if (horizontalScrollFrameRef.current) return;

        horizontalScrollFrameRef.current = window.requestAnimationFrame(() => {
            horizontalScrollFrameRef.current = 0;
            const max = Math.max(0, board.scrollWidth - board.clientWidth);
            setHorizontalScroll({
                value: Math.min(board.scrollLeft, max),
                max,
                thumbSize: Math.min(100, Math.max(8, (board.clientWidth / board.scrollWidth) * 100)),
            });
        });
    };

    const handleSliderChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const nextScrollLeft = Number(event.target.value);
        if (boardRef.current) boardRef.current.scrollLeft = nextScrollLeft;
        setHorizontalScroll((current) => ({ ...current, value: nextScrollLeft }));
    };

    return (
        <div ref={boardTrackRef} data-task-board className="h-[var(--task-board-track,24rem)] w-full shrink-0">
          <div
            className={cn(
                'flex h-[var(--task-board-viewport,24rem)] w-full select-none flex-col overflow-hidden',
                isDragging ? 'cursor-grabbing' : 'cursor-grab',
            )}
          >
            <div
                ref={boardRef}
                role="region"
                tabIndex={0}
                className="kanban-touch-snap min-h-0 flex-1 touch-auto overscroll-x-contain overflow-x-auto overflow-y-hidden focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-ring [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishDragging}
                onPointerCancel={finishDragging}
                onScroll={handleBoardScroll}
                aria-label="Tasks by action"
            >
                <div
                    className={cn(
                        'relative flex h-full items-stretch gap-2.5 sm:gap-3',
                        groups.length === 1 ? 'w-full min-w-0' : 'min-w-max',
                    )}
                >
                    {groups.map((group) => (
                        <KanbanColumn
                            key={group.id}
                            group={group}
                            isOnlyGroup={groups.length === 1}
                            loadState={groupLoadState[group.id]}
                            onLoadMore={onLoadMore}
                            onTaskCompleted={onTaskCompleted}
                        />
                    ))}
                </div>
            </div>

            {hasHorizontalOverflow && (
                <div className="relative mt-1 flex h-6 shrink-0 items-center rounded-lg border border-border bg-card px-2 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
                    <div className="pointer-events-none absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-muted">
                        <div
                            className="absolute inset-y-0 rounded-full bg-primary/70"
                            style={{
                                width: `${horizontalScroll.thumbSize}%`,
                                left: `${(horizontalScroll.value / horizontalScroll.max) * (100 - horizontalScroll.thumbSize)}%`,
                            }}
                        />
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={horizontalScroll.max}
                        step={1}
                        value={horizontalScroll.value}
                        onChange={handleSliderChange}
                        aria-label="Scroll actions horizontally"
                        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                    />
                </div>
            )}
          </div>
        </div>
    );
}

function KanbanColumn({
    group,
    isOnlyGroup,
    loadState,
    onLoadMore,
    onTaskCompleted,
}: {
    group: TaskGroup;
    isOnlyGroup: boolean;
    loadState?: KanbanGroupLoadState;
    onLoadMore: (group: TaskGroup) => void;
    onTaskCompleted: (taskId: string) => void;
}) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const loadTriggerRef = useRef<HTMLDivElement>(null);
    const hasNextPage = Boolean(loadState?.hasNextPage);
    const isLoadingMore = Boolean(loadState?.isLoading);
    const loadTriggerIndex = Math.max(0, group.tasks.length - 6);
    useEffect(() => {
        const root = scrollRef.current;
        const trigger = loadTriggerRef.current;
        if (!root || !trigger || !hasNextPage || isLoadingMore) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) onLoadMore(group);
            },
            {
                root,
                rootMargin: '0px 0px 80px 0px',
                threshold: 0.01,
            },
        );

        observer.observe(trigger);
        return () => observer.disconnect();
    }, [group, group.tasks.length, hasNextPage, isLoadingMore, onLoadMore]);

    return (
        <section
            data-kanban-column
            className={cn(
                'flex h-full shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-border bg-secondary/65 sm:w-[clamp(16rem,19vw,19rem)]',
                isOnlyGroup ? 'w-full' : 'w-[calc(100vw-3.5rem)]',
            )}
        >
            <TaskGroupHeader group={group} variant="kanban" />
            <div className="relative min-h-0 flex-1">
                <div
                    ref={scrollRef}
                    data-kanban-scroll
                    tabIndex={0}
                    role="region"
                    aria-label={`${group.workflowName} tasks`}
                    className="flex h-full flex-col gap-2 overflow-y-auto overscroll-y-auto p-2 [scrollbar-width:thin] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-ring"
                >
                    {group.tasks.map((task, index) => (
                        <React.Fragment key={task.id}>
                            <TaskCard
                                task={task}
                                projectId={task.projectId}
                                onCompleted={() => onTaskCompleted(task.id)}
                                serialNumber={index + 1}
                                view="kanban"
                                showActionLabel={group.isDueLane}
                            />
                            {hasNextPage && index === loadTriggerIndex && (
                                <div ref={loadTriggerRef} className="h-px shrink-0" aria-hidden="true" />
                            )}
                        </React.Fragment>
                    ))}

                    {isLoadingMore && (
                        <div className="flex items-center justify-center gap-2 py-3 text-xs font-medium text-slate-500">
                            <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
                            Loading 20 more
                        </div>
                    )}

                    {!hasNextPage && group.tasks.length > KANBAN_PAGE_SIZE && (
                        <div className="py-2 text-center text-[11px] font-medium text-slate-400">
                            End of action
                        </div>
                    )}
                </div>

            </div>
        </section>
    );
}

function TaskGroupHeader({
    group,
    variant,
}: {
    group: TaskGroup;
    variant: TaskViewMode;
}) {
    const isKanban = variant === 'kanban';
    const isDueLane = Boolean(group.isDueLane);

    return (
        <div
            className={cn(
                'relative overflow-hidden',
                isKanban ? 'shrink-0 border-b px-3 py-2' : 'rounded-xl border px-3.5 py-3 sm:px-4',
                isDueLane
                    ? 'border-amber-300/60 bg-amber-50'
                    : 'border-border bg-secondary',
            )}
        >
            <div
                className={cn(
                    'absolute inset-y-0 left-0 w-1',
                    isDueLane ? 'bg-amber-500' : 'hidden',
                )}
            />

            <div className={cn("relative flex items-start justify-between gap-2", isDueLane && "pl-1.5")}>
                <div className="min-w-0">
                    <h3 className="flex items-start gap-1.5 text-sm font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
                        {isDueLane && <CalendarClock className="h-3.5 w-3.5 shrink-0 text-status-amber" />}
                        {group.workflowName}
                    </h3>
                    <div className="mt-0.5 flex min-w-0 items-start gap-1 text-xs leading-snug">
                        {isDueLane ? (
                            <span className="text-status-amber">
                                Due today or overdue, across all actions
                            </span>
                        ) : (
                            <>
                                <FolderOpen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                                <span className="text-muted-foreground [overflow-wrap:anywhere]">
                                    {group.projectName}
                                </span>
                            </>
                        )}
                    </div>
                </div>
                <span
                    className={cn(
                        'shrink-0 rounded border bg-card px-1.5 py-0.5 text-xs font-medium tabular-nums',
                        isDueLane
                            ? 'border-amber-300 text-status-amber'
                            : 'border-border text-foreground',
                    )}
                >
                    {group.tasks.length < group.totalCount && !isDueLane
                        ? `${group.tasks.length} of ${group.totalCount} shown`
                        : `${group.tasks.length} ${group.tasks.length === 1 ? 'task' : 'tasks'}`}
                </span>
            </div>
        </div>
    );
}

function PendingTasksSkeleton({
    viewMode,
    isListMobile,
}: {
    viewMode: TaskViewMode;
    isListMobile: boolean;
}) {
    if (viewMode === 'kanban') {
        return (
            <div className="overflow-hidden">
                <div className="flex min-w-max gap-2 sm:gap-3">
                    {Array.from({ length: 4 }, (_, columnIndex) => (
                        <div key={columnIndex} className="w-[calc(100vw-3.25rem)] rounded-lg border border-border bg-card sm:w-[300px] xl:w-[clamp(17.5rem,22vw,21rem)]">
                            <div className="space-y-1 border-b border-border bg-secondary px-3 py-2">
                                <Skeleton className="h-4 w-32" />
                                <Skeleton className="h-3 w-20" />
                            </div>
                            <div className="divide-y divide-border">
                                {Array.from({ length: 5 }, (_, cardIndex) => (
                                    <div key={cardIndex} className="space-y-1.5 px-3 py-2.5">
                                        <Skeleton className="h-4 w-3/4" />
                                        <Skeleton className="h-3 w-1/2" />
                                        <div className="flex items-center justify-between gap-2">
                                            <Skeleton className="h-3 w-24" />
                                            <Skeleton className="h-8 w-14" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (viewMode === 'list') {
        if (isListMobile) {
            return (
                <div className="space-y-4">
                    {Array.from({ length: 3 }).map((_, sectionIndex) => (
                        <div key={sectionIndex} className="space-y-3">
                            <div className="space-y-2 px-1">
                                <Skeleton className="h-5 w-36" />
                                <Skeleton className="h-4 w-44" />
                            </div>
                            {Array.from({ length: 2 }).map((__, rowIndex) => (
                                <div
                                    key={rowIndex}
                                    className="rounded-xl border border-gray-200 bg-card p-4 space-y-3"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1 space-y-2">
                                            <Skeleton className="h-4 w-5/6" />
                                            <div className="flex flex-wrap gap-2">
                                                <Skeleton className="h-5 w-24 rounded-full" />
                                                <Skeleton className="h-5 w-16 rounded-full" />
                                            </div>
                                        </div>
                                        <Skeleton className="h-4 w-8" />
                                    </div>
                                    <div className="space-y-2">
                                        <Skeleton className="h-4 w-2/3" />
                                        <Skeleton className="h-4 w-1/2" />
                                    </div>
                                    <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3">
                                        <Skeleton className="h-4 w-20" />
                                        <Skeleton className="h-8 w-20 rounded-lg" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            );
        }

        return (
            <div className="space-y-4">
                {Array.from({ length: 3 }).map((_, sectionIndex) => (
                    <div
                        key={sectionIndex}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-card shadow-sm"
                    >
                        <div className="border-b border-slate-100 bg-slate-50/70 p-4 space-y-2">
                            <Skeleton className="h-5 w-32" />
                            <Skeleton className="h-4 w-48" />
                        </div>
                        <div className="divide-y divide-slate-100">
                            {Array.from({ length: 2 }).map((__, rowIndex) => (
                                <div key={rowIndex} className="p-4 space-y-3">
                                    <div className="flex items-center gap-2">
                                        <Skeleton className="h-5 w-20 rounded-full" />
                                        <Skeleton className="h-5 w-16 rounded-full" />
                                    </div>
                                    <Skeleton className="h-4 w-2/3" />
                                    <Skeleton className="h-4 w-1/2" />
                                    <Skeleton className="h-9 w-28 rounded-lg" />
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {Array.from({ length: 2 }).map((_, sectionIndex) => (
                <div key={sectionIndex} className="space-y-3">
                    <div className="px-1 space-y-2">
                        <Skeleton className="h-5 w-36" />
                        <Skeleton className="h-4 w-44" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {Array.from({ length: 3 }).map((__, cardIndex) => (
                            <div
                                key={cardIndex}
                                className="rounded-xl border border-gray-200 bg-card p-4 shadow-sm space-y-3"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <Skeleton className="h-5 w-1/2" />
                                    <Skeleton className="h-5 w-14 rounded-full" />
                                </div>
                                <Skeleton className="h-4 w-5/6" />
                                <Skeleton className="h-4 w-2/3" />
                                <div className="flex items-center justify-between gap-3 pt-2 border-t border-gray-100">
                                    <Skeleton className="h-4 w-20" />
                                    <Skeleton className="h-8 w-24 rounded-lg" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
