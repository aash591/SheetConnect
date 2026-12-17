'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Table2, Users, Workflow } from 'lucide-react';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';

interface ProjectHeaderProps {
    projectId: string;
    rightActions?: React.ReactNode;
}

export default function ProjectHeader({ projectId, rightActions }: ProjectHeaderProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);

    const basePath = `/workflows/${projectId}`;
    const allTabs = [
        { label: 'Data Sheet', href: basePath, icon: Table2, active: pathname === basePath || pathname?.startsWith(`${basePath}/tables/`), permissionCheck: () => can('sheets', 'read') },
        { label: 'Actions', href: `${basePath}/actions`, icon: Workflow, active: pathname === `${basePath}/actions` || pathname?.startsWith(`${basePath}/actions/`), permissionCheck: () => can('actions', 'read') },
        { label: 'Charts', href: `${basePath}/charts`, icon: BarChart3, active: pathname === `${basePath}/charts` || pathname?.startsWith(`${basePath}/charts/`), permissionCheck: () => can('charts', 'read') },
        { label: 'Teams', href: `${basePath}/teams`, icon: Users, active: pathname === `${basePath}/teams` || pathname?.startsWith(`${basePath}/teams/`), permissionCheck: () => can('teams', 'read') },
    ];
    const tabs = permissionsLoading ? [] : allTabs.filter((tab) => tab.permissionCheck());

    useEffect(() => {
        if (permissionsLoading || tabs.length === 0 || tabs.some((tab) => tab.active)) return;
        router.replace(tabs[0].href);
    }, [permissionsLoading, tabs, pathname, router]);

    const activeTabIndex = tabs.findIndex((tab) => tab.active);
    const tabsRef = useRef<(HTMLAnchorElement | null)[]>([]);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const previousActiveIndex = useRef(-1);
    const [pillStyle, setPillStyle] = useState({ left: 0, width: 0, shouldAnimate: false });

    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            const activeTab = tabsRef.current[activeTabIndex];
            const container = containerRef.current;
            if (!activeTab || !container) return;

            const containerRect = container.getBoundingClientRect();
            const tabRect = activeTab.getBoundingClientRect();
            setPillStyle({
                left: tabRect.left - containerRect.left,
                width: tabRect.width,
                shouldAnimate: pillStyle.width > 0 && previousActiveIndex.current !== activeTabIndex && previousActiveIndex.current >= 0,
            });
            previousActiveIndex.current = activeTabIndex;
        });
        return () => cancelAnimationFrame(frame);
    }, [activeTabIndex, pillStyle.width]);

    useEffect(() => {
        const handleResize = () => {
            const activeTab = tabsRef.current[activeTabIndex];
            const container = containerRef.current;
            if (!activeTab || !container) return;

            const containerRect = container.getBoundingClientRect();
            const tabRect = activeTab.getBoundingClientRect();
            setPillStyle((previous) => ({
                ...previous,
                left: tabRect.left - containerRect.left,
                width: tabRect.width,
                shouldAnimate: false,
            }));
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [activeTabIndex]);

    if (!permissionsLoading && tabs.length === 0) return null;

    return (
        <div className="relative z-20 shrink-0 border-b border-slate-200 bg-card">
            <div className="flex h-9 items-center gap-2 px-4 sm:px-5">
                <div className="min-w-0 flex-1 overflow-x-auto">
                    <div ref={containerRef} className="relative flex w-max gap-0.5">
                        <div
                            className="pointer-events-none absolute inset-y-1 rounded-md bg-primary shadow-sm"
                            style={{
                                left: `${pillStyle.left}px`,
                                width: `${pillStyle.width}px`,
                                opacity: pillStyle.width > 0 ? 1 : 0,
                                transition: pillStyle.shouldAnimate
                                    ? 'left 0.3s cubic-bezier(0.4, 0, 0.2, 1), width 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
                                    : 'none',
                            }}
                        />
                        {tabs.map((tab, index) => {
                            const TabIcon = tab.icon;
                            return (
                                <Link
                                    key={tab.href}
                                    ref={(element) => { tabsRef.current[index] = element; }}
                                    href={tab.href}
                                    className={`relative z-10 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-200 ${tab.active ? 'text-white' : 'text-slate-600 hover:text-slate-900'}`}
                                >
                                    <TabIcon className="h-3 w-3 shrink-0" />
                                    <span>{tab.label}</span>
                                </Link>
                            );
                        })}
                    </div>
                </div>
                {rightActions && (
                    <div className="ml-auto flex shrink-0 items-center gap-2">
                        {rightActions}
                    </div>
                )}
            </div>
        </div>
    );
}
