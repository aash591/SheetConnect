'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useParams } from 'next/navigation';
import {
    LayoutDashboard,
    ShieldCheck,
    FileText,
    ChevronRight,
    ChevronDown,
    FolderOpen,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppConfig } from '@/components/providers/AppConfigProvider';
import { useAdminProjects } from '@/lib/admin/AdminProjectContext';

interface SidebarItemProps {
    icon: React.ElementType;
    label: string;
    href: string;
    active?: boolean;
    expanded?: boolean;
    items?: Array<{
        label: string;
        href: string;
        icon: React.ElementType;
        isProject?: boolean;
        projectId?: string;
        active?: boolean;
        isOpen?: boolean;
        onToggle?: () => void;
        children?: Array<{ label: string; href: string; icon: React.ElementType; active?: boolean }>;
    }>;
    isOpen?: boolean;
    onToggle?: () => void;
    isProject?: boolean;
    projectId?: string;
    onMenuItemClick?: () => void;
    isMobile?: boolean;
}

function SidebarItem({ icon: Icon, label, href, active, expanded, items, isOpen, onToggle, isProject, projectId, onMenuItemClick, isMobile = false }: SidebarItemProps) {
    const pathname = usePathname();
    const hasChildren = items && items.length > 0;
    const isProjectItem = isProject || false;

    // Helper to prevent navigation when clicking toggle
    const handleToggle = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle && onToggle();
    };

    // Check if any child is active (for collapsed state highlighting)
    const isAnyChildActive = hasChildren && items.some(child => {
        if (child.active !== undefined) return child.active;
        if (child.href && child.href.trim() !== '') {
            return pathname === child.href || pathname?.startsWith(child.href + '/');
        }
        // Check grandchildren too
        if (child.children && child.children.length > 0) {
            return child.children.some(gc =>
                gc.href && (pathname === gc.href || pathname?.startsWith(gc.href + '/'))
            );
        }
        return false;
    });

    const content = (
        <div
            className={cn(
                "flex items-center py-2 rounded-md text-sm transition-all duration-200 select-none",
                isMobile ? "h-10" : "h-9",
                hasChildren && !href ? "cursor-pointer" : "",
                active
                    ? 'bg-primary-soft text-primary font-medium'
                    : isProjectItem
                        ? 'text-slate-600' // Projects: no hover effect, only active color
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900', // Other items: keep hover
                "w-full justify-start min-w-0 gap-0",
                isMobile ? "pl-3 gap-2" : "pl-1.5"
            )}
            onClick={hasChildren && !href ? onToggle : undefined}
            onMouseDown={(e) => {
                // Prevent text selection on click
                if (hasChildren && !href) {
                    e.preventDefault();
                }
            }}
        >
            <div className={cn("flex-shrink-0 flex items-center justify-center", isMobile ? "w-6" : "w-9")}>
                <Icon className={cn(
                    isProjectItem ? "w-4 h-4" : "w-5 h-5",
                    active
                        ? 'text-primary'
                        : isProjectItem
                            ? 'text-slate-500'
                            : 'text-slate-500'
                )} />
            </div>

            <span className={cn(
                "transition-all duration-200 inline-block select-none",
                expanded
                    ? cn("opacity-100 translate-x-0 whitespace-nowrap overflow-hidden text-ellipsis max-w-full flex-1 min-w-0", isMobile ? "ml-0" : "ml-1")
                    : "opacity-0 translate-x-[-10px] w-0 max-w-0"
            )}>
                {label}
            </span>

            {/* Arrow icon for expandable items - separate click handler for items with href */}
            {hasChildren && expanded && (
                <div
                    className="flex-shrink-0 ml-auto p-0.5 hover:bg-slate-200 rounded cursor-pointer transition-colors"
                    onClick={handleToggle}
                >
                    {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                    ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                    )}
                </div>
            )}

            {!hasChildren && active && expanded && (
                <ChevronRight className="w-4 h-4 ml-auto text-primary opacity-50" />
            )}
        </div>
    );

    // Unified submenu renderer - shows children with icons always in same position
    // Handles both simple children and nested projects with grandchildren
    const renderSubmenuItems = () => {
        if (!hasChildren) return null;

        return (
            <div className="flex flex-col gap-0.5 mt-1">
                {items.map((child, idx) => {
                    const ChildIcon = child.icon;
                    const hasGrandChildren = child.children && child.children.length > 0;
                    const isChildActive = child.active !== undefined
                        ? child.active
                        : (child.href && child.href.trim() !== ''
                            ? (pathname === child.href || pathname?.startsWith(child.href + '/'))
                            : false);

                    // If this child has grandchildren (it's a project), render it with collapse functionality
                    if (hasGrandChildren) {
                        return (
                            <div key={idx} className="flex flex-col">
                                {/* Project header with collapse toggle */}
                                <div
                                    className={cn(
                                        "flex items-center rounded-md transition-all duration-200 h-7 cursor-pointer w-full justify-start pl-1.5 gap-0",
                                        isChildActive
                                            ? "text-primary"
                                            : "text-slate-500 hover:bg-slate-50 hover:text-slate-600"
                                    )}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        child.onToggle?.();
                                    }}
                                >
                                    <div className="w-9 flex-shrink-0 flex items-center justify-center">
                                        <ChildIcon className="w-3.5 h-3.5" />
                                    </div>
                                    {/* Project name - only visible when expanded */}
                                    <span className={cn(
                                        "text-xs transition-all duration-200 whitespace-nowrap overflow-hidden select-none",
                                        expanded
                                            ? "opacity-100 max-w-full flex-1 ml-1"
                                            : "opacity-0 max-w-0"
                                    )}>
                                        {child.label}
                                    </span>
                                    {/* Collapse/expand toggle */}
                                    <div className={cn(
                                        "flex-shrink-0 transition-all duration-200",
                                        expanded ? "opacity-100 mr-1" : "opacity-0 w-0"
                                    )}>
                                        {child.isOpen ? (
                                            <ChevronDown className="w-3 h-3 text-slate-400" />
                                        ) : (
                                            <ChevronRight className="w-3 h-3 text-slate-400" />
                                        )}
                                    </div>
                                </div>
                                {/* Tooltip for project - only show when collapsed */}
                                {!expanded && (
                                    <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-neutral-900 text-white text-xs rounded shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 whitespace-nowrap z-[100] pointer-events-none">
                                        {child.label}
                                    </div>
                                )}
                                {/* Grandchildren (project submenu items) - show when project is open */}
                                {child.isOpen && child.children && (
                                    <div className="flex flex-col gap-0.5 mt-0.5">
                                        {child.children.map((gc, gcIdx) => {
                                            const GcIcon = gc.icon;
                                            // Use explicit active property if provided (from parent with correct logic)
                                            // Otherwise fall back to exact path match only (not startsWith to avoid false positives)
                                            const isGcActive = gc.active !== undefined
                                                ? gc.active
                                                : (gc.href && pathname === gc.href);
                                            return (
                                                <Link
                                                    key={gcIdx}
                                                    href={gc.href}
                                                    className="group/subicon relative block"
                                                    onClick={onMenuItemClick}
                                                >
                                                    <div className={cn(
                                                        "flex items-center rounded-md transition-all duration-200 h-6",
                                                        "w-full justify-start pl-1.5 gap-0",
                                                        isGcActive
                                                            ? "bg-primary-soft text-primary"
                                                            : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                                                    )}>
                                                        <div className="w-9 flex-shrink-0 flex items-center justify-center">
                                                            <GcIcon className="w-3 h-3" />
                                                        </div>
                                                        <span className={cn(
                                                            "text-xs transition-all duration-200 whitespace-nowrap overflow-hidden select-none",
                                                            expanded
                                                                ? "opacity-100 max-w-full ml-1"
                                                                : "opacity-0 max-w-0"
                                                        )}>
                                                            {gc.label}
                                                        </span>
                                                    </div>
                                                    {/* Tooltip on hover - only show when collapsed */}
                                                    {!expanded && (
                                                        <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-neutral-900 text-white text-xs rounded shadow-lg opacity-0 invisible group-hover/subicon:opacity-100 group-hover/subicon:visible transition-all duration-200 whitespace-nowrap z-[100] pointer-events-none">
                                                            {gc.label}
                                                        </div>
                                                    )}
                                                </Link>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    }

                    // Simple child without grandchildren (direct submenu item)
                    if (child.href && child.href.trim() !== '') {
                        return (
                            <Link
                                key={idx}
                                href={child.href}
                                className="group/subicon relative block"
                                onClick={onMenuItemClick}
                            >
                                <div className={cn(
                                    "flex items-center rounded-md transition-all duration-200 h-7",
                                    "w-full justify-start pl-1.5 gap-0",
                                    isChildActive
                                        ? "bg-primary-soft text-primary"
                                        : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                                )}>
                                    <div className="w-9 flex-shrink-0 flex items-center justify-center">
                                        <ChildIcon className="w-3.5 h-3.5" />
                                    </div>
                                    <span className={cn(
                                        "text-xs transition-all duration-200 whitespace-nowrap overflow-hidden select-none",
                                        expanded
                                            ? "opacity-100 max-w-full ml-1"
                                            : "opacity-0 max-w-0"
                                    )}>
                                        {child.label}
                                    </span>
                                </div>
                                {/* Tooltip on hover - only show when collapsed */}
                                {!expanded && (
                                    <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-neutral-900 text-white text-xs rounded shadow-lg opacity-0 invisible group-hover/subicon:opacity-100 group-hover/subicon:visible transition-all duration-200 whitespace-nowrap z-[100] pointer-events-none">
                                        {child.label}
                                    </div>
                                )}
                            </Link>
                        );
                    }

                    return null;
                })}
            </div>
        );
    };

    if (hasChildren) {
        return (
            <div className="block group relative">
                {href && href.trim() !== '' ? (
                    <Link href={href} onClick={onMenuItemClick} aria-current={pathname === href ? 'page' : undefined}>
                        {content}
                    </Link>
                ) : (
                    <div>
                        {content}
                    </div>
                )}

                {/* Unified submenu icons - only visible when isOpen is true */}
                {isOpen && renderSubmenuItems()}
            </div>
        );
    }

    return (
        <Link href={href} className="block group relative" onClick={onMenuItemClick} aria-current={pathname === href ? 'page' : undefined}>
            {content}
        </Link>
    );
}

interface AdminSidebarProps {
    role?: string;
    isMobile?: boolean;
    persistent?: boolean;
    onMenuItemClick?: () => void; // Called when a menu item is clicked (for closing mobile sidebar)
}

export function AdminSidebar({ role, isMobile = false, persistent = false, onMenuItemClick }: AdminSidebarProps) {
    const { appName } = useAppConfig();
    const pathname = usePathname();
    const params = useParams();
    const projectId = params.projectId as string | undefined;
    const isInProject = !!projectId && pathname?.includes('/workflows/') && pathname?.includes(`/workflows/${projectId}`);
    const [isHovered, setIsHovered] = useState(false);
    const [projectsOpen, setProjectsOpen] = useState(isInProject);
    const { projects } = useAdminProjects();

    const isExpanded = isMobile || persistent || isHovered;

    const firmName = appName;

    const isActive = (path: string) => pathname === path || pathname?.startsWith(path + '/');

    return (
        <aside
            className={cn(
                "flex h-full flex-col overflow-hidden select-none",
                persistent
                    ? "w-52 bg-transparent"
                    : cn("border-r border-border bg-card transition-[width] duration-300 ease-in-out motion-reduce:transition-none", isMobile ? "w-full" : isExpanded ? "w-48" : "w-12")
            )}
            onMouseEnter={() => !isMobile && setIsHovered(true)}
            onMouseLeave={() => !isMobile && setIsHovered(false)}
        >
            {/* Sidebar Header / Logo Area */}
            <div className={cn(
                "flex h-16 items-center overflow-hidden whitespace-nowrap",
                persistent ? "px-4" : cn("border-b border-slate-100/50", isMobile ? "px-4" : "px-2")
            )}>
                <div className="flex items-center gap-3 text-lg font-semibold text-foreground">
                    <div className={cn("w-9 h-9 flex items-center justify-center flex-shrink-0", isMobile ? "" : "-ml-1")}>
                        <Image src="/logo/sheetconnect.png" alt={`${appName} logo`} width={36} height={36} priority />
                    </div>
                    <span className={cn(
                        "text-foreground",
                        isExpanded ? "opacity-100" : "opacity-0 hidden"
                    )}>
                        {firmName}
                    </span>
                </div>
            </div>


            {/* Scrollable Content */}
            <nav aria-label="Main navigation" className={cn("flex-1 overflow-y-auto py-2 space-y-1 overflow-x-hidden min-w-0", isMobile || persistent ? "px-3" : "px-1")}>

                {/* Main Section */}
                <div className="space-y-0.5">
                    <SidebarItem
                        icon={LayoutDashboard}
                        label="Dashboard"
                        href="/dashboard"
                        active={pathname === '/dashboard'}
                        expanded={isExpanded}
                        onMenuItemClick={onMenuItemClick}
                        isMobile={isMobile}
                    />
                </div>

                {/* User Management */}
                <div>
                    <div className="h-px bg-slate-200 mx-4 my-1.5" />

                    <div className="space-y-0.5">
                        {(role === 'admin' || role === 'super_admin') && (
                            <SidebarItem
                                icon={ShieldCheck}
                                label="Users"
                                href="/users"
                                active={isActive('/users')}
                                expanded={isExpanded}
                                onMenuItemClick={onMenuItemClick}
                                isMobile={isMobile}
                            />
                        )}
                    </div>
                </div>

                {/* Workflows & Data */}
                <div>
                    <div className="h-px bg-slate-200 mx-4 my-1.5" />

                    <div className="space-y-0.5">
                        <SidebarItem
                            icon={FolderOpen}
                            label="Workflows"
                            href="/workflows"
                            active={isActive('/workflows') || isInProject}
                            expanded={isExpanded}
                            isOpen={projectsOpen || isInProject}
                            onToggle={() => setProjectsOpen(!projectsOpen)}
                            onMenuItemClick={onMenuItemClick}
                            isMobile={isMobile}
                            items={projects.map(project => {
                                const projectBasePath = `/workflows/${project.id}`;
                                const isProjectActive = pathname === projectBasePath || pathname?.startsWith(`${projectBasePath}/`);

                                return {
                                    label: project.name,
                                    href: projectBasePath, // Project links directly to project page
                                    icon: FolderOpen,
                                    isProject: true,
                                    projectId: project.id,
                                    active: isProjectActive
                                };
                            })}
                        />
                    </div>
                </div>

            </nav>
        </aside>
    );
}
