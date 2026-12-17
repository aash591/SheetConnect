'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export interface AdminProjectOption {
  id: string;
  name: string;
}

interface AdminProjectContextValue {
  projects: AdminProjectOption[];
  selectedProjectId: string;
  isProjectSelectionReady: boolean;
  setSelectedProjectId: (projectId: string) => void;
}

const AdminProjectContext = createContext<AdminProjectContextValue | null>(null);
const ALL_PROJECTS = 'all';

interface LoadedProjects {
  adminId: string;
  projects: AdminProjectOption[];
  selectedProjectId: string;
}

function getProjectStorageKey(adminId: string) {
  return `sheetconnect:dashboard:selected-project:${adminId}`;
}

function readProjectPreference(adminId: string) {
  try {
    return window.localStorage.getItem(getProjectStorageKey(adminId));
  } catch {
    return null;
  }
}

export function AdminProjectProvider({ adminId, children }: { adminId?: string; children: React.ReactNode }) {
  const [loadedProjects, setLoadedProjects] = useState<LoadedProjects | null>(null);

  useEffect(() => {
    if (!adminId) return;

    const controller = new AbortController();
    const { signal } = controller;
    const loadProjects = async () => {
      try {
        const response = await fetch('/api/admin/projects', { credentials: 'include', signal });
        const data = await response.json();
        if (signal.aborted) return;
        if (!response.ok || !data.success || !Array.isArray(data.data)) {
          throw new Error(data.error || 'Could not load projects');
        }

        const projects: AdminProjectOption[] = data.data.map((project: { id: string; name?: string; displayName?: string }) => ({
          id: project.id,
          name: project.name || project.displayName || 'Untitled project',
        }));
        const savedProjectId = readProjectPreference(adminId);

        setLoadedProjects({
          adminId,
          projects,
          selectedProjectId: projects.find(project => project.id === savedProjectId)?.id ?? ALL_PROJECTS,
        });
      } catch (error) {
        if (signal.aborted) return;
        console.error('Failed to fetch admin projects:', error);
        setLoadedProjects({ adminId, projects: [], selectedProjectId: ALL_PROJECTS });
      }
    };

    void loadProjects();
    return () => controller.abort();
  }, [adminId]);

  const value = useMemo<AdminProjectContextValue>(() => {
    const current = loadedProjects?.adminId === adminId ? loadedProjects : null;

    return {
      projects: current?.projects ?? [],
      selectedProjectId: current?.selectedProjectId ?? ALL_PROJECTS,
      isProjectSelectionReady: Boolean(current),
      setSelectedProjectId(projectId) {
        if (!current || (projectId !== ALL_PROJECTS && !current.projects.some(project => project.id === projectId))) return;

        setLoadedProjects({ ...current, selectedProjectId: projectId });
        try {
          window.localStorage.setItem(getProjectStorageKey(current.adminId), projectId);
        } catch {
          // The current dashboard still works when browser storage is unavailable.
        }
      },
    };
  }, [adminId, loadedProjects]);

  return (
    <AdminProjectContext.Provider value={value}>
      {children}
    </AdminProjectContext.Provider>
  );
}

export function useAdminProjects() {
  const context = useContext(AdminProjectContext);
  if (!context) {
    throw new Error('useAdminProjects must be used within AdminProjectProvider');
  }
  return context;
}
