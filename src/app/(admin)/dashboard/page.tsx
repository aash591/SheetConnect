'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { BarChart3, CheckCircle2, ClipboardList } from 'lucide-react';
import SubmittedEntriesList from '@workflows/Actions/ActionsDashboard/SubmittedEntriesList';
import PendingTasksList from '@workflows/Actions/ActionsDashboard/PendingTasksList';
import AssignedChartsDashboard from '@workflows/Charts/ChartsDashboard/AssignedChartsDashboard';
import type { ActionWorkflow } from '@workflows/Actions/ActionsDashboard/AssignedWorkflowCard';
import { useAdminProjects } from '@/lib/admin/AdminProjectContext';
import { cn } from '@/lib/utils';
import adminStyles from '../admin-layout.module.css';
import styles from './dashboard.module.css';

const dashboardViews = [
  { id: 'stats', label: 'Overview', icon: BarChart3 },
  { id: 'pending', label: 'Tasks', icon: ClipboardList },
  { id: 'submissions', label: 'Submissions', icon: CheckCircle2 },
] as const;

type DashboardView = typeof dashboardViews[number]['id'];
const DASHBOARD_ACTIVE_TAB_KEY = 'sheetconnect:dashboard:active-tab';

function readSavedView(): DashboardView {
  try {
    const saved = window.localStorage.getItem(DASHBOARD_ACTIVE_TAB_KEY);
    return dashboardViews.find(({ id }) => id === saved)?.id ?? 'stats';
  } catch {
    return 'stats';
  }
}

const subscribeToSavedView = (onChange: () => void) => {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
};
const readServerView = () => null;

export default function AdminDashboard() {
  const [workflows, setWorkflows] = useState<ActionWorkflow[]>([]);
  const [selectedView, setSelectedView] = useState<DashboardView | null>(null);
  const savedView = useSyncExternalStore(subscribeToSavedView, readSavedView, readServerView);
  const activeView = selectedView ?? savedView;
  const { selectedProjectId, isProjectSelectionReady } = useAdminProjects();

  useEffect(() => {
    const controller = new AbortController();

    async function fetchAssignedWorkflows() {
      try {
        const response = await fetch('/api/admin/workflows/assigned', {
          credentials: 'include',
          signal: controller.signal,
        });
        const data = await response.json();
        if (data.success) setWorkflows(data.data || []);
      } catch (error) {
        if (!controller.signal.aborted) console.error('Failed to fetch assigned workflows:', error);
      }
    }

    void fetchAssignedWorkflows();
    return () => controller.abort();
  }, []);

  function selectView(view: DashboardView) {
    setSelectedView(view);
    try {
      window.localStorage.setItem(DASHBOARD_ACTIVE_TAB_KEY, view);
    } catch {
      // The current selection still works without storage.
    }
  }

  const projectId = selectedProjectId === 'all' ? undefined : selectedProjectId;
  const actionWorkflows = useMemo(() => workflows.filter(workflow => {
    const triggerType = workflow.formConfig?.trigger?.type;
    return (!triggerType || triggerType === 'none') && (!projectId || workflow.projectId === projectId);
  }), [projectId, workflows]);
  const isReady = isProjectSelectionReady && activeView !== null;

  return (
    <div className={cn('flex flex-col gap-4 sm:gap-5', activeView === 'submissions' ? 'h-full min-h-[22rem]' : 'min-h-full')}>
      <div className={cn(styles.toolbar, 'shrink-0')}>
        <h1 className={styles.title}>Dashboard</h1>
        <div className={cn(adminStyles.views, styles.views)} role="group" aria-label="Dashboard views">
          {dashboardViews.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={adminStyles.view}
              aria-pressed={(activeView ?? 'stats') === id}
              aria-controls="dashboard-view"
              onClick={() => selectView(id)}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <section id="dashboard-view" className="flex min-h-0 min-w-0 flex-1 flex-col" aria-busy={!isReady}>
        {!isReady && <p role="status" className="text-sm text-muted-foreground">Loading dashboard…</p>}
        {isReady && activeView === 'stats' && <AssignedChartsDashboard projectId={projectId} />}
        {isReady && activeView === 'pending' && (
          <PendingTasksList projectId={projectId} actionWorkflows={actionWorkflows} reportWorkflows={workflows} />
        )}
        {isReady && activeView === 'submissions' && <SubmittedEntriesList projectId={projectId} />}
      </section>
    </div>
  );
}
