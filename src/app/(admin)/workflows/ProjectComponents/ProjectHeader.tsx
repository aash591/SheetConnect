'use client';

import { useEffect, useLayoutEffect, useRef, type Ref } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Table2, Users, Workflow } from 'lucide-react';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import { cn } from '@/lib/utils';
import styles from '../../admin-layout.module.css';

interface ProjectHeaderProps {
    projectId: string;
    actionsRef: Ref<HTMLDivElement>;
}

function ProjectTabStatus() {
    const { pending } = useLinkStatus();
    return <span aria-hidden="true" className={styles.projectViewPending} data-pending={pending} />;
}

export default function ProjectHeader({ projectId, actionsRef }: ProjectHeaderProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);
    const viewsRef = useRef<HTMLDivElement>(null);

    const basePath = `/workflows/${projectId}`;
    const allTabs = [
        { label: 'Data Sheet', href: basePath, icon: Table2, active: pathname === basePath || pathname.startsWith(`${basePath}/tables/`), visible: can('sheets', 'read') },
        { label: 'Actions', href: `${basePath}/actions`, icon: Workflow, active: pathname === `${basePath}/actions` || pathname.startsWith(`${basePath}/actions/`), visible: can('actions', 'read') },
        { label: 'Charts', href: `${basePath}/charts`, icon: BarChart3, active: pathname === `${basePath}/charts` || pathname.startsWith(`${basePath}/charts/`), visible: can('charts', 'read') },
        { label: 'Teams', href: `${basePath}/teams`, icon: Users, active: pathname === `${basePath}/teams` || pathname.startsWith(`${basePath}/teams/`), visible: can('teams', 'read') },
    ];
    const tabs = permissionsLoading ? [] : allTabs.filter(tab => tab.visible);
    const activeHref = tabs.find(tab => tab.active)?.href;
    const fallbackHref = activeHref ? undefined : tabs[0]?.href;

    useEffect(() => {
        if (fallbackHref) router.replace(fallbackHref);
    }, [fallbackHref, router]);

    useLayoutEffect(() => {
        const views = viewsRef.current;
        const activeTab = views?.querySelector<HTMLAnchorElement>('[aria-current="page"]');
        if (!views || !activeTab) return;

        const placeIndicator = () => {
            views.style.setProperty('--active-tab-offset', `${activeTab.offsetLeft}px`);
            views.style.setProperty('--active-tab-width', `${activeTab.offsetWidth}px`);
        };

        placeIndicator();
        const observer = new ResizeObserver(placeIndicator);
        observer.observe(views);
        observer.observe(activeTab);
        return () => observer.disconnect();
    }, [activeHref, tabs.length]);

    if (tabs.length === 0) return null;

    return (
        <div className="flex min-w-0 items-center gap-2 lg:pl-2">
            <nav aria-label="Project views" className="no-scrollbar min-w-0 flex-1 overflow-x-auto p-px" aria-busy={permissionsLoading}>
                {tabs.length > 0 && (
                    <div ref={viewsRef} className={cn(styles.views, styles.projectViews)}>
                        <span className={styles.projectViewIndicator} aria-hidden="true" hidden={!activeHref} />
                        {tabs.map(({ href, label, icon: Icon, active }) => (
                            <Link key={href} href={href} prefetch={true} className={styles.view} aria-current={active ? 'page' : undefined}>
                                <Icon className="hidden size-3.5 shrink-0 sm:block" aria-hidden="true" />
                                {label}
                                <ProjectTabStatus />
                            </Link>
                        ))}
                    </div>
                )}
            </nav>
            <div ref={actionsRef} className="flex shrink-0 items-center gap-2 empty:hidden" />
        </div>
    );
}
