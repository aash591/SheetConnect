'use client';

import {
    Menu,
    User,
    KeyRound,
    LogOut,
    Monitor,
    FolderOpen,
    ChevronRight
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Ref } from 'react';
import { Button } from '@/components/ui/Button';
import { ColorThemeToggle } from '@/components/ui/ColorThemeToggle';
import {
    CustomDropdown,
    CustomDropdownContent,
    CustomDropdownItem,
    CustomDropdownSeparator,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useAdminProjects } from '@/lib/admin/AdminProjectContext';
import { cn } from '@/lib/utils';
import ProjectHeader from '@workflows/ProjectHeader';

interface AdminUser {
    name: string;
    email: string;
    avatarUrl?: string | null;
}

interface AdminHeaderProps {
    adminUser: AdminUser | null;
    onLogout: () => void;
    onOpenProfile: () => void;
    onOpenChangePassword?: () => void;
    onOpenSessions?: () => void;
    toggleSidebar: () => void;
    title: string;
    projectActionsRef: Ref<HTMLDivElement>;
}

export function AdminHeader({
    adminUser,
    onLogout,
    onOpenProfile,
    onOpenChangePassword,
    onOpenSessions,
    toggleSidebar,
    title,
    projectActionsRef,
}: AdminHeaderProps) {
    const { projects, selectedProjectId, setSelectedProjectId } = useAdminProjects();
    const pathname = usePathname();
    const isDashboard = pathname === '/dashboard';
    const projectId = pathname.match(/^\/workflows\/([^/]+)/)?.[1];
    const project = projectId ? projects.find((item) => item.id === projectId) : undefined;
    const projectPath = projectId ? `/workflows/${projectId}` : undefined;
    const projectSection = projectPath && pathname !== projectPath;
    const shortName = adminUser?.name?.trim().split(/\s+/)[0] || 'there';

    return (
        <header className={cn(
            'sticky top-0 z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4',
            projectPath ? 'min-h-12 flex-wrap gap-y-1 py-1 lg:flex-nowrap' : 'h-12',
        )}>
            <div className={cn('flex min-w-0 items-center gap-2.5', projectPath && 'flex-1 lg:max-w-[30%] lg:flex-none')}>
                <button
                    onClick={toggleSidebar}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
                    aria-label="Open navigation"
                >
                    <Menu className="w-5 h-5" />
                </button>
                {projectPath ? (
                    <nav aria-label="Project breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                            <FolderOpen className="size-3.5" aria-hidden="true" />
                        </span>
                        {projectSection ? (
                            <>
                                <Link href={projectPath} className="truncate rounded-sm text-muted-foreground hover:text-foreground">
                                    {project?.name || 'Project'}
                                </Link>
                                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="shrink-0 font-semibold text-foreground" aria-current="page">{title}</span>
                            </>
                        ) : (
                            <span className="truncate font-semibold text-foreground" aria-current="page">{project?.name || title}</span>
                        )}
                    </nav>
                ) : (
                    <span className="truncate text-sm font-semibold text-foreground">
                        {isDashboard ? `Hi, ${shortName}` : title}
                    </span>
                )}
            </div>

            {projectId && (
                <div className="order-last min-w-0 basis-full empty:hidden lg:order-none lg:flex-1">
                    <ProjectHeader key={projectId} projectId={projectId} actionsRef={projectActionsRef} />
                </div>
            )}

            <div className={cn('flex min-w-0 items-center gap-2', projectPath && 'shrink-0')}>
                {isDashboard && projects.length > 0 ? (
                    <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                        <SelectTrigger aria-label="Project filter" className="h-8 w-[clamp(6rem,28vw,17rem)] rounded-md border-border bg-card px-2.5 text-xs shadow-none sm:w-64">
                            <SelectValue placeholder="All projects" />
                        </SelectTrigger>
                        <SelectContent className="rounded-lg border-slate-200">
                            <SelectItem value="all" className="rounded-md focus:bg-primary-soft focus:text-primary">All projects</SelectItem>
                            {projects.map((project) => (
                                <SelectItem key={project.id} value={project.id} className="rounded-md focus:bg-primary-soft focus:text-primary">
                                    {project.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                ) : null}
                <ColorThemeToggle />
                <CustomDropdown
                    trigger={
                        <Button variant="ghost" aria-label="Account menu" className="relative h-8 w-8 rounded-full p-0 hover:bg-slate-100">
                            <Avatar className="h-7 w-7">
                                {adminUser?.avatarUrl && (
                                    // Google can refuse picture requests that send a referrer.
                                    <AvatarImage src={adminUser.avatarUrl} alt="" referrerPolicy="no-referrer" className="object-cover" />
                                )}
                                <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                                    {adminUser?.name?.charAt(0).toUpperCase() || 'A'}
                                </AvatarFallback>
                            </Avatar>
                        </Button>
                    }
                    align="end"
                    matchWidth={false}
                >
                    <div className="px-2 py-1.5 text-sm font-normal">
                        <div className="flex flex-col space-y-1">
                            <p className="text-sm font-medium leading-none text-gray-900">{adminUser?.name}</p>
                            <p className="text-xs leading-none text-gray-500">
                                {adminUser?.email}
                            </p>
                        </div>
                    </div>
                    <CustomDropdownSeparator />
                    <CustomDropdownItem onClick={onOpenProfile}>
                        <User className="mr-2 h-4 w-4" />
                        <span>Profile</span>
                    </CustomDropdownItem>
                    <CustomDropdownItem onClick={onOpenChangePassword}>
                        <KeyRound className="mr-2 h-4 w-4" />
                        <span>Change Password</span>
                    </CustomDropdownItem>
                    <CustomDropdownItem onClick={onOpenSessions}>
                        <Monitor className="mr-2 h-4 w-4" />
                        <span>Sessions</span>
                    </CustomDropdownItem>
                    <CustomDropdownSeparator />
                    <CustomDropdownItem onClick={onLogout} className="text-status-red focus:text-status-red hover:text-status-red hover:bg-red-50">
                        <LogOut className="mr-2 h-4 w-4" />
                        <span>Log out</span>
                    </CustomDropdownItem>
                </CustomDropdown>
            </div>
        </header>
    );
}
