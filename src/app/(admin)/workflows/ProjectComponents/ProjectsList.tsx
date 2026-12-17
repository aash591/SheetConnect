'use client';

import type { ReactNode } from 'react';
import { FolderOpen, MoreHorizontal, Edit, Trash2, ArrowRight, Copy, Loader2, Download, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/Button';
import {
    CustomDropdown,
    CustomDropdownContent,
    CustomDropdownItem,
} from '@/components/ui/dropdown-menu';
import DataTable, { type Column } from '@/components/ui/DataTable';

interface Project {
    id: string;
    name: string;
    description?: string;
    createdAt: string;
    status: string;
    ownerName?: string | null;
}

interface ProjectsListProps {
    projects: Project[];
    onEdit: (project: Project) => void;
    onDelete: (id: string) => void;
    onDuplicate: (project: Project) => void;
    onExport: (project: Project) => void;
    onRebuildTasks: (project: Project) => void;
    duplicatingProjectId?: string | null;
    rebuildingProjectId?: string | null;
    rebuildProgress?: number;
    loading?: boolean;
    search: {
        value: string;
        onChange: (value: string) => void;
        placeholder?: string;
    };
    actions?: ReactNode;
    pagination: {
        currentPage: number;
        totalPages: number;
        totalItems: number;
        pageSize: number;
        onPageChange: (page: number) => void;
        onPageSizeChange: (pageSize: number) => void;
    };
}

function formatProjectDate(value: string) {
    return new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}

export default function ProjectsList({
    projects,
    onEdit,
    onDelete,
    onDuplicate,
    onExport,
    onRebuildTasks,
    duplicatingProjectId = null,
    rebuildingProjectId = null,
    rebuildProgress = 0,
    loading = false,
    search,
    actions,
    pagination,
}: ProjectsListProps) {
    const router = useRouter();

    const columns: Column<Project>[] = [
        {
            header: 'Project',
            accessorKey: 'name',
            render: (project) => (
                <div className="flex items-start gap-2.5">
                    <FolderOpen aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
                    <div className="min-w-0">
                        <Link
                            href={`/workflows/${project.id}`}
                            onClick={(event) => event.stopPropagation()}
                            className="rounded-sm text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere] hover:text-primary hover:underline"
                        >
                            {project.name}
                        </Link>
                        {project.description?.trim() && (
                            <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                                {project.description}
                            </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-snug text-muted-foreground md:hidden">
                            <time dateTime={project.createdAt}>{formatProjectDate(project.createdAt)}</time>
                            {project.ownerName && <span className="[overflow-wrap:anywhere]">{project.ownerName}</span>}
                            <span className="capitalize">{project.status}</span>
                        </div>
                    </div>
                </div>
            ),
            width: '52%',
        },
        {
            header: 'Created by',
            render: (project) => (
                <div className="text-sm text-foreground [overflow-wrap:anywhere]">
                    {project.ownerName || 'Unknown'}
                </div>
            ),
            hideBelowMd: true,
        },
        {
            header: 'Status',
            accessorKey: 'status',
            render: (project) => (
                <Badge
                    variant="secondary"
                    className={project.status === 'active'
                        ? 'bg-primary-soft px-2 text-sm font-medium capitalize text-primary hover:bg-primary-soft'
                        : 'bg-secondary px-2 text-sm font-medium capitalize text-foreground hover:bg-secondary'}
                >
                    {project.status}
                </Badge>
            ),
            hideBelowMd: true,
        },
        {
            header: 'Created',
            accessorKey: 'createdAt',
            render: (project) => (
                <time dateTime={project.createdAt} className="whitespace-nowrap text-sm tabular-nums text-foreground">
                    {formatProjectDate(project.createdAt)}
                </time>
            ),
            hideBelowMd: true,
        },
        {
            header: 'Actions',
            className: 'text-right',
            width: '6.5rem',
            render: (project) => (
                <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
                    <Link
                        href={`/workflows/${project.id}`}
                        aria-label={`Open ${project.name}`}
                        className={buttonVariants({
                            variant: 'ghost',
                            size: 'sm',
                            className: 'size-9 !p-0 text-foreground hover:bg-primary-soft hover:text-primary',
                        })}
                    >
                        <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>

                    <CustomDropdown
                        trigger={
                            <Button variant="ghost" size="sm" className="size-9 p-0 text-foreground" aria-label={`Actions for ${project.name}`}>
                                <MoreHorizontal aria-hidden="true" className="size-5" />
                            </Button>
                        }
                        align="end"
                        side="bottom"
                        matchWidth={false}
                        avoidCollisions
                        contentClassName="min-w-[160px]"
                    >
                        <CustomDropdownContent className="relative z-50">
                            <CustomDropdownItem onClick={(event) => { event.stopPropagation(); onEdit(project); }}>
                                <Edit className="mr-2 h-4 w-4" />
                                Edit details
                            </CustomDropdownItem>
                            <CustomDropdownItem
                                disabled={duplicatingProjectId === project.id}
                                onClick={(event) => { event.stopPropagation(); onDuplicate(project); }}
                            >
                                {duplicatingProjectId === project.id ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <Copy className="mr-2 h-4 w-4" />
                                )}
                                {duplicatingProjectId === project.id ? 'Duplicating...' : 'Duplicate project'}
                            </CustomDropdownItem>
                            <CustomDropdownItem onClick={(event) => { event.stopPropagation(); onExport(project); }}>
                                <Download className="mr-2 h-4 w-4" />
                                Export project
                            </CustomDropdownItem>
                            <CustomDropdownItem
                                disabled={rebuildingProjectId === project.id}
                                onClick={(event) => { event.stopPropagation(); onRebuildTasks(project); }}
                            >
                                {rebuildingProjectId === project.id ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <RefreshCw className="mr-2 h-4 w-4" />
                                )}
                                {rebuildingProjectId === project.id
                                    ? `Rebuilding tasks ${Math.round(rebuildProgress)}%`
                                    : 'Rebuild missing tasks'}
                            </CustomDropdownItem>
                            <CustomDropdownItem
                                className="text-status-red focus:bg-red-50 focus:text-status-red"
                                onClick={(event) => { event.stopPropagation(); onDelete(project.id); }}
                            >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete project
                            </CustomDropdownItem>
                        </CustomDropdownContent>
                    </CustomDropdown>
                </div>
            ),
        },
    ];

    return (
        <DataTable
            data={projects}
            columns={columns}
            keyField="id"
            search={search}
            actions={actions}
            isLoading={loading}
            onRowClick={(project) => router.push(`/workflows/${project.id}`)}
            pagination={pagination}
            emptyMessage="No projects found"
            className="mb-2"
        />
    );
}
