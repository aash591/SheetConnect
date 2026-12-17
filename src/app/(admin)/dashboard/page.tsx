'use client';

import { useState, useEffect, useMemo } from 'react';
import { ClipboardList, CheckCircle2, BarChart3 } from 'lucide-react';
import SubmittedEntriesList from '@workflows/Actions/ActionsDashboard/SubmittedEntriesList';
import PendingTasksList from '@workflows/Actions/ActionsDashboard/PendingTasksList';
import AssignedChartsDashboard from '@workflows/Charts/ChartsDashboard/AssignedChartsDashboard';
import type { ActionWorkflow } from '@workflows/Actions/ActionsDashboard/AssignedWorkflowCard';
import { cn } from '@/lib/utils';
import { useAdminProjects } from '@/lib/admin/AdminProjectContext';

interface Project {
  id: string;
  name: string;
  description: string | null;
}

type DashboardTab = 'stats' | 'pending' | 'submissions';
const DASHBOARD_ACTIVE_TAB_KEY = 'sheetconnect:dashboard:active-tab';

const isDashboardTab = (value: string): value is DashboardTab =>
  value === 'stats' || value === 'pending' || value === 'submissions';

export default function AdminDashboard() {
  const [workflows, setWorkflows] = useState<ActionWorkflow[]>([]);
  const [activeTab, setActiveTab] = useState<DashboardTab>('stats');
  const [hasRestoredTab, setHasRestoredTab] = useState(false);

  // Project Filtering State
  const { projects: availableProjects, selectedProjectId, isProjectSelectionReady } = useAdminProjects();

  // Share the assigned workflows between standalone forms and task report options.
  useEffect(() => {
    const fetchAssignedWorkflows = async () => {
      try {
        const response = await fetch('/api/admin/workflows/assigned', {
          credentials: 'include',
        });
        const data = await response.json();

        if (data.success) {
          setWorkflows(data.data || []);
        }
      } catch (error) {
        console.error('Failed to fetch assigned workflows:', error);
      }
    };

    fetchAssignedWorkflows();
  }, []);

  // Restore active dashboard tab from localStorage on refresh/navigation.
  useEffect(() => {
    try {
      const savedTab = window.localStorage.getItem(DASHBOARD_ACTIVE_TAB_KEY);
      if (savedTab && isDashboardTab(savedTab)) {
        setActiveTab(savedTab);
      }
    } catch {
      // Ignore storage errors (private mode / blocked storage).
    } finally {
      setHasRestoredTab(true);
    }
  }, []);

  // Persist current active tab so browser remembers user choice.
  useEffect(() => {
    if (!hasRestoredTab) return;
    try {
      window.localStorage.setItem(DASHBOARD_ACTIVE_TAB_KEY, activeTab);
    } catch {
      // Ignore storage errors.
    }
  }, [activeTab, hasRestoredTab]);

  // Pending tasks are now managed internally by PendingTasksList component
  // Submissions are now managed internally by SubmittedEntriesList component

  const standaloneForms = useMemo(() => workflows.filter(wf => {
    const trigger = wf.formConfig?.trigger;
    return !trigger?.type || trigger.type === 'none';
  }), [workflows]);

  // Combine user's projects with projects from assigned workflows/tasks to create a full project list
  const allProjects = useMemo(() => {
    const projectMap = new Map<string, Project>();

    // 1. Add fetched projects (owned)
    availableProjects.forEach(p => {
      projectMap.set(p.id, { ...p, description: null });
    });

    // 2. Add projects from assigned workflows
    standaloneForms.forEach(wf => {
      const pId = wf.projectId;
      const pName = wf.projectName;
      if (pId && !projectMap.has(pId)) {
        projectMap.set(pId, { id: pId, name: pName || 'Unknown Project', description: null });
      }
    });

    // Tasks and submissions projects are handled internally by their components

    return Array.from(projectMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [availableProjects, standaloneForms]);

  // Filter content based on selected project
  const filteredWorkflows = selectedProjectId === 'all'
    ? standaloneForms
    : standaloneForms.filter(wf => wf.projectId === selectedProjectId);
  const isDashboardReady = isProjectSelectionReady && hasRestoredTab;

  return (
    <div className="m-0 flex h-full min-h-0 flex-col space-y-2.5 p-0">
      <div className="flex w-full items-center gap-0.5 overflow-x-auto border-b border-border no-scrollbar">
        <button
          onClick={() => setActiveTab('stats')}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2 text-sm font-medium transition-colors sm:flex-none sm:px-4",
            activeTab === 'stats'
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <BarChart3 className={cn("w-4 h-4 transition-colors", activeTab === 'stats' ? "text-primary" : "")} />
          Overview
        </button>

        <button
          onClick={() => setActiveTab('pending')}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2 text-sm font-medium transition-colors sm:flex-none sm:px-4",
            activeTab === 'pending'
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <ClipboardList className={cn("size-4 shrink-0", activeTab === 'pending' ? "text-primary" : "")} aria-hidden="true" />
          Tasks View
        </button>

        <button
          onClick={() => setActiveTab('submissions')}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2 py-2 text-sm font-medium transition-colors sm:flex-none sm:px-4",
            activeTab === 'submissions'
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <CheckCircle2 className={cn("w-4 h-4 transition-colors", activeTab === 'submissions' ? "text-primary" : "")} />
          Submissions
        </button>
      </div>

      {/* Tab Content Area */}
      <div className="flex min-h-0 flex-1 flex-col" aria-busy={!isDashboardReady}>
        {!isDashboardReady && (
          <p role="status" className="text-sm text-muted-foreground">Loading dashboard…</p>
        )}
        {/* Stats Content */}
        {isDashboardReady && activeTab === 'stats' && (
          <div className="h-full min-h-0 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <AssignedChartsDashboard
              projectId={selectedProjectId === 'all' ? undefined : selectedProjectId}
            />
          </div>
        )}

        {/* Pending Tasks Content */}
        {isDashboardReady && activeTab === 'pending' && (
          <div className="h-full min-h-0">
            <PendingTasksList
              projectId={selectedProjectId === 'all' ? undefined : selectedProjectId}
              actionWorkflows={filteredWorkflows}
              reportWorkflows={workflows}
            />
          </div>
        )}



        {/* Submitted Entries Content */}
        {isDashboardReady && activeTab === 'submissions' && (
          <div className="h-full min-h-0 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <SubmittedEntriesList
              projectId={selectedProjectId === 'all' ? undefined : selectedProjectId}
            />
          </div>
        )}

        {/* Charts Content - Removed as it's now Stats */}
      </div>
    </div>
  );
}
