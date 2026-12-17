'use client';

import { useState, useEffect } from 'react';
import ProjectsList from '@workflows/ProjectsList';
import CreateProjectModal from '@workflows/CreateProjectModal';
import DuplicateProjectModal from '@workflows/DuplicateProjectModal';
import ProjectExportModal from '@workflows/ProjectExportModal';
import { DeleteConfirmationDialog } from '@/components/ui/DeleteConfirmationDialog';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { usePersistentTablePageSize } from '@/lib/admin/usePersistentTablePageSize';
import { Plus } from 'lucide-react';
import type { ProjectTransferOptions } from '@/lib/project-transfer-types';
import { waitForProjectTransferJob } from '@/lib/project-transfer-client';

type DuplicateProjectMode = 'withData' | 'structureOnly';

export default function ProjectsPage() {
    const toast = useToast();
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [canCreateProject, setCanCreateProject] = useState(false);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = usePersistentTablePageSize('sheetconnect:table-page-size:projects');

    const fetchProjects = async () => {
        try {
            setLoading(true);
            const res = await fetch('/api/admin/projects');
            const data = await res.json();
            if (data.success) {
                setProjects(data.data);
            }
        } catch (error) {
            console.error('Failed to fetch projects', error);
        } finally {
            setLoading(false);
        }
    };

    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [projectToDelete, setProjectToDelete] = useState<any>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleDeleteProject = (id: string) => {
        const project = projects.find((p: any) => p.id === id);
        if (project) {
            setProjectToDelete(project);
            setDeleteDialogOpen(true);
        }
    };

    const confirmDelete = async () => {
        if (!projectToDelete) return;
        setIsDeleting(true);
        try {
            const res = await fetch(`/api/admin/projects/${projectToDelete.id}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (data.success) {
                fetchProjects();
                setDeleteDialogOpen(false);
                setProjectToDelete(null);
            }
        } catch (error) {
            console.error('Failed to delete project', error);
        } finally {
            setIsDeleting(false);
        }
    };

    const [projectToEdit, setProjectToEdit] = useState<any>(null);
    const [showEditModal, setShowEditModal] = useState(false);
    const [duplicatingProjectId, setDuplicatingProjectId] = useState<string | null>(null);
    const [projectToDuplicate, setProjectToDuplicate] = useState<any>(null);
    const [duplicateMode, setDuplicateMode] = useState<DuplicateProjectMode>('withData');
    const [projectToExport, setProjectToExport] = useState<any>(null);
    const [exportingProjectId, setExportingProjectId] = useState<string | null>(null);
    const [exportProgress, setExportProgress] = useState(0);
    const [exportProgressMessage, setExportProgressMessage] = useState('');
    const [rebuildingProjectId, setRebuildingProjectId] = useState<string | null>(null);
    const [rebuildProgress, setRebuildProgress] = useState(0);
    const [rebuildProgressMessage, setRebuildProgressMessage] = useState('');

    const handleEditProject = (project: any) => {
        setProjectToEdit(project);
        setShowEditModal(true);
    };

    const handleDuplicateProject = (project: any) => {
        if (!project?.id || duplicatingProjectId) {
            return;
        }

        setProjectToDuplicate(project);
        setDuplicateMode('withData');
    };

    const confirmDuplicateProject = async () => {
        if (!projectToDuplicate?.id || duplicatingProjectId) {
            return;
        }

        setDuplicatingProjectId(projectToDuplicate.id);
        try {
            const response = await fetch(`/api/admin/projects/${projectToDuplicate.id}/duplicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ mode: duplicateMode }),
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to duplicate project');
            }

            await fetchProjects();
            setProjectToDuplicate(null);
            toast.success(`Project "${data.data?.name || projectToDuplicate.name}" duplicated successfully.`);
        } catch (error) {
            console.error('Failed to duplicate project', error);
            const message = error instanceof Error ? error.message : 'Failed to duplicate project';
            toast.error(message);
        } finally {
            setDuplicatingProjectId(null);
        }
    };

    const exportProject = async (options: ProjectTransferOptions) => {
        if (!projectToExport?.id || exportingProjectId) return;
        setExportingProjectId(projectToExport.id);
        setExportProgress(0);
        setExportProgressMessage('Starting export...');
        try {
            const response = await fetch(`/api/admin/projects/${projectToExport.id}/export`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ options }),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || !result?.success || !result.jobId) {
                throw new Error(result?.error || 'Failed to start project export');
            }
            const job = await waitForProjectTransferJob(result.jobId, (status) => {
                setExportProgress(status.progress);
                setExportProgressMessage(status.message);
            });
            const anchor = document.createElement('a');
            anchor.href = `/api/admin/project-transfer/jobs/${result.jobId}/download`;
            anchor.download = job.fileName || `${projectToExport.name || 'project'}.zip`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            toast.success(`Project "${projectToExport.name}" exported successfully.`);
            setProjectToExport(null);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to export project';
            toast.error(message);
            throw error;
        } finally {
            setExportingProjectId(null);
        }
    };

    const rebuildProjectTasks = async (project: any) => {
        if (!project?.id || rebuildingProjectId) return;
        setRebuildingProjectId(project.id);
        setRebuildProgress(0);
        setRebuildProgressMessage('Starting task rebuild...');
        try {
            const response = await fetch(`/api/admin/projects/${project.id}/tasks/rebuild`, {
                method: 'POST',
                credentials: 'include',
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || !result?.success || !result.jobId) {
                throw new Error(result?.error || 'Failed to start task rebuild');
            }
            const job = await waitForProjectTransferJob(result.jobId, (status) => {
                setRebuildProgress(status.progress);
                setRebuildProgressMessage(status.message);
            });
            toast.success(job.message || `Missing tasks for "${project.name}" were rebuilt.`);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to rebuild project tasks';
            toast.error(message);
        } finally {
            setRebuildingProjectId(null);
            setRebuildProgress(0);
            setRebuildProgressMessage('');
        }
    };

    useEffect(() => {
        fetchProjects();
        // Check if the user can create projects
        fetch('/api/admin/projects/can-create', { credentials: 'include' })
            .then(res => res.json())
            .then(data => { if (data.success) setCanCreateProject(data.canCreate); })
            .catch(() => { });
    }, []);

    const filteredProjects = projects.filter((p: any) =>
        p.name.toLowerCase().includes(searchTerm.toLowerCase())
    );
    const totalCount = filteredProjects.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const currentPage = Math.min(page, totalPages);
    const paginatedTableProjects = filteredProjects.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    const handlePageChange = (newPage: number) => {
        if (newPage >= 1 && newPage <= totalPages) {
            setPage(newPage);
        }
    };

    const handlePageSizeChange = (limit: number) => {
        setPageSize(limit);
        setPage(1);
    };

    useEffect(() => {
        if (page !== currentPage) {
            setPage(currentPage);
        }
    }, [currentPage, page]);

    return (
        <div className="h-full animate-fade-in">
            <ProjectsList
                projects={paginatedTableProjects}
                onEdit={handleEditProject}
                onDelete={handleDeleteProject}
                onDuplicate={handleDuplicateProject}
                onExport={(project) => {
                    setExportProgress(0);
                    setExportProgressMessage('');
                    setProjectToExport(project);
                }}
                onRebuildTasks={rebuildProjectTasks}
                duplicatingProjectId={duplicatingProjectId}
                rebuildingProjectId={rebuildingProjectId}
                rebuildProgress={rebuildProgress}
                loading={loading}
                search={{
                    value: searchTerm,
                    placeholder: 'Search projects...',
                    onChange: (value) => {
                        setSearchTerm(value);
                        setPage(1);
                    },
                }}
                actions={canCreateProject ? (
                    <Button
                        onClick={() => setShowCreateModal(true)}
                        className="h-9 rounded-lg bg-primary px-4 text-primary-foreground hover:bg-primary-hover"
                    >
                        <Plus className="mr-2 h-4 w-4" />
                        New project
                    </Button>
                ) : null}
                pagination={{
                    currentPage,
                    totalPages,
                    totalItems: totalCount,
                    pageSize,
                    onPageChange: handlePageChange,
                    onPageSizeChange: handlePageSizeChange,
                }}
            />

            {/* Create Project Modal */}
            <CreateProjectModal
                open={showCreateModal}
                onClose={() => setShowCreateModal(false)}
                onSuccess={() => {
                    fetchProjects();
                }}
            />

            <DuplicateProjectModal
                open={!!projectToDuplicate}
                project={projectToDuplicate}
                mode={duplicateMode}
                loading={!!duplicatingProjectId}
                onModeChange={setDuplicateMode}
                onClose={() => {
                    if (!duplicatingProjectId) {
                        setProjectToDuplicate(null);
                    }
                }}
                onConfirm={confirmDuplicateProject}
            />

            <ProjectExportModal
                open={!!projectToExport}
                projectName={projectToExport?.name}
                loading={!!exportingProjectId}
                progress={exportProgress}
                progressMessage={exportProgressMessage}
                onClose={() => {
                    if (!exportingProjectId) setProjectToExport(null);
                }}
                onExport={exportProject}
            />

            {/* Edit Project Modal */}
            {projectToEdit && (
                <CreateProjectModal
                    open={showEditModal}
                    onClose={() => {
                        setShowEditModal(false);
                        setProjectToEdit(null);
                    }}
                    onSuccess={() => {
                        fetchProjects();
                        setShowEditModal(false);
                        setProjectToEdit(null);
                    }}
                    initialData={projectToEdit}
                    isEdit={true}
                />
            )}

            {/* Delete Confirmation Dialog */}
            <DeleteConfirmationDialog
                isOpen={deleteDialogOpen}
                onClose={() => {
                    setDeleteDialogOpen(false);
                    setProjectToDelete(null);
                }}
                onConfirm={confirmDelete}
                title="Delete Project"
                itemName="Project"
                description={`Are you sure you want to delete "${projectToDelete?.name}"? This action cannot be undone.`}
                isDeleting={isDeleting}
                warningMessage="Deleting this project will permanently remove all associated tasks, goals, and files."
            >
                {projectToDelete && (
                    <div className="bg-slate-50 p-4 rounded-lg text-sm space-y-2">
                        <div className="flex justify-between">
                            <span className="text-slate-500">Project Name:</span>
                            <span className="font-medium">{projectToDelete.name}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-500">Status:</span>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${projectToDelete.status === 'active' ? 'bg-green-100 text-status-green' : 'bg-slate-200 text-slate-700'}`}>
                                {projectToDelete.status}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-500">Created:</span>
                            <span>{new Date(projectToDelete.createdAt).toLocaleDateString()}</span>
                        </div>
                    </div>
                )}
            </DeleteConfirmationDialog>

            {rebuildingProjectId && (
                <div className="fixed bottom-5 right-5 z-50 w-[min(360px,calc(100vw-2.5rem))] rounded-xl border border-slate-200 bg-card p-4 shadow-xl">
                    <div className="mb-2 flex items-center justify-between gap-3 text-sm font-medium text-slate-800">
                        <span className="truncate">Rebuilding missing tasks</span>
                        <span>{Math.round(rebuildProgress)}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                            className="h-full rounded-full bg-primary transition-[width] duration-300"
                            style={{ width: `${Math.max(2, rebuildProgress)}%` }}
                        />
                    </div>
                    <p className="mt-2 truncate text-xs text-slate-500">{rebuildProgressMessage}</p>
                </div>
            )}
        </div>
    );
}
