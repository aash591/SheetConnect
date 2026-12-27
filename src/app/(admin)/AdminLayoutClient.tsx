'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ToastProvider } from '@/components/ui/Toast';
import { AdminSidebar } from '@/components/ui/AdminSidebar';
import { AdminHeader } from '@/components/ui/AdminHeader';
import { AdminProjectProvider } from '@/lib/admin/AdminProjectContext';
import { ProjectHeaderActionsContext } from '@/lib/admin/ProjectHeaderTargetContext';
import { ProjectPermissionsContext, useProjectPermissions } from '@/hooks/useProjectPermissions';
import { ChangePasswordModal } from '@/components/ui/ChangePasswordModal';
import { ProfileEditModal } from '@/components/ui/ProfileEditModal';
import ViewSessionsModal from '@users/ViewSessionsModal';
import TableSkeleton from '@workflows/grid/UniverSheet/components/TableSkeleton';
import { ADMIN_USER_SESSION_KEY } from '@workflows/grid/UniverSheet/browserCache';
import { useAppConfig } from '@/components/providers/AppConfigProvider';
import { cn } from '@/lib/utils';
import styles from './admin-layout.module.css';
import {
    buildCurrentAdminRoute,
    clearAdminRouteRestoreState,
    getLastAdminRoute,
    hasRestoredAdminRouteThisSession,
    markAdminRouteRestored,
    saveLastAdminRoute
} from '@/lib/admin-route-storage';

const LOGIN_PATH = '/login';

const getHeaderTitle = (pathname: string, appName: string) => {
    if (pathname === '/dashboard') return 'Dashboard';
    if (pathname === '/users') return 'Users';
    if (pathname === '/workflows') return 'Workflows';
    if (pathname.includes('/tables/')) return 'Table';
    if (pathname.endsWith('/teams')) return 'Teams';
    if (pathname.endsWith('/actions')) return 'Automations';
    if (pathname.endsWith('/charts')) return 'Charts';
    if (pathname.endsWith('/task-builder')) return 'Task builder';
    if (pathname.startsWith('/workflows/')) return 'Project overview';
    return appName;
};

interface AdminUser {
    id: string;
    name: string;
    email: string;
    role: string;
    lastLogin: string | null;
    avatarUrl?: string | null;
}

interface AdminSessionResponse {
    success: boolean;
    data: AdminUser & {
        tokenExpiresAt?: number;
    };
}

export default function AdminLayoutClient({
    children,
    initialAdminUser,
}: {
    children: React.ReactNode;
    initialAdminUser: AdminUser | null;
}) {
    const { appName } = useAppConfig();
    // The server layout already verified the JWT signature before handing us initialAdminUser,
    // so render the app straight away instead of blocking every refresh on /auth/me.
    // The session is still checked against the DB on every API call, and the 401
    // interceptor below kicks the user to login if it was revoked.
    const [isAuthenticated, setIsAuthenticated] = useState(Boolean(initialAdminUser));
    const [adminUser, setAdminUser] = useState<AdminUser | null>(initialAdminUser);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [projectActionsTarget, setProjectActionsTarget] = useState<HTMLDivElement | null>(null);
    const [profileModalOpen, setProfileModalOpen] = useState(false);
    const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
    const [sessionsModalOpen, setSessionsModalOpen] = useState(false);

    const pathname = usePathname();
    const projectId = pathname.match(/^\/workflows\/([^/]+)/)?.[1];
    const projectAccess = useProjectPermissions(isAuthenticated ? projectId : undefined);
    const isTable = /^\/workflows\/[^/]+\/tables\/[^/]+$/.test(pathname);
    const isSheetWorkspace = isTable || /^\/workflows\/[^/]+$/.test(pathname);
    const router = useRouter();
    const redirectingRef = useRef(false);
    const sessionExpiryTimeoutRef = useRef<number | null>(null);
    const authRetryTimeoutRef = useRef<number | null>(null);
    const initialLoadDoneRef = useRef(false);

    const clearSessionExpiryRedirect = useCallback(() => {
        if (sessionExpiryTimeoutRef.current !== null) {
            window.clearTimeout(sessionExpiryTimeoutRef.current);
            sessionExpiryTimeoutRef.current = null;
        }
    }, []);

    const clearAuthRetryTimeout = useCallback(() => {
        if (authRetryTimeoutRef.current !== null) {
            window.clearTimeout(authRetryTimeoutRef.current);
            authRetryTimeoutRef.current = null;
        }
    }, []);

    // Hard redirect to login, but clear the HttpOnly cookie first so proxy redirect loops do not happen.
    const redirectToLogin = useCallback(async () => {
        if (redirectingRef.current) return;
        redirectingRef.current = true;
        clearSessionExpiryRedirect();
        clearAuthRetryTimeout();
        setIsAuthenticated(false);
        window.sessionStorage.removeItem(ADMIN_USER_SESSION_KEY);
        clearAdminRouteRestoreState();
        console.log('[Auth] Session expired, clearing cookie and redirecting to login');

        try {
            // Cap the wait: the redirect below must happen even if logout hangs.
            await Promise.race([
                fetch('/api/admin/auth/logout', {
                    method: 'POST',
                    credentials: 'include',
                }),
                new Promise((resolve) => window.setTimeout(resolve, 3000)),
            ]);
        } catch {
            // Ignore logout errors because the browser is leaving this screen anyway.
        }

        window.location.replace(LOGIN_PATH);
    }, [clearAuthRetryTimeout, clearSessionExpiryRedirect]);

    const scheduleSessionExpiryRedirect = useCallback((expiresAt?: number) => {
        clearSessionExpiryRedirect();

        if (!expiresAt) {
            return;
        }

        const msUntilExpiry = expiresAt - Date.now();

        if (msUntilExpiry <= 0) {
            void redirectToLogin();
            return;
        }

        sessionExpiryTimeoutRef.current = window.setTimeout(() => {
            void redirectToLogin();
        }, msUntilExpiry);
    }, [clearSessionExpiryRedirect, redirectToLogin]);

    // Global fetch interceptor: catch 401s from admin API calls and redirect to login.
    useEffect(() => {
        const originalFetch = window.fetch;

        window.fetch = async (...args: Parameters<typeof fetch>) => {
            const response = await originalFetch(...args);

            const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof Request ? args[0].url : '';
            const isAdminApi = url.includes('/api/admin/');
            const isAuthEndpoint = url.includes('/api/admin/auth/login') || url.includes('/api/admin/auth/logout');

            if (response.status === 401 && isAdminApi && !isAuthEndpoint) {
                void redirectToLogin();
            }

            return response;
        };

        return () => {
            window.fetch = originalFetch;
        };
    }, [redirectToLogin]);

    useEffect(() => {
        return () => {
            clearSessionExpiryRedirect();
            clearAuthRetryTimeout();
        };
    }, [clearAuthRetryTimeout, clearSessionExpiryRedirect]);

    useEffect(() => {
        if (initialLoadDoneRef.current && isAuthenticated) {
            return;
        }

        let cancelled = false;
        let retryCount = 0;
        const maxRetryDelayMs = 15000;

        const runAuthCheck = async (): Promise<void> => {
            const controller = new AbortController();
            let timedOut = false;
            const timeoutId = window.setTimeout(() => {
                timedOut = true;
                controller.abort();
            }, 20000);

            const scheduleRetry = () => {
                if (cancelled || redirectingRef.current) {
                    return;
                }

                retryCount += 1;
                // Back off, but never stop: giving up here used to leave the shell
                // permanently stuck on the loading bar with no way to recover.
                const delay = Math.min(1500 * 2 ** (retryCount - 1), maxRetryDelayMs);
                clearAuthRetryTimeout();
                authRetryTimeoutRef.current = window.setTimeout(() => {
                    void runAuthCheck();
                }, delay);
            };

            try {
                const response = await fetch('/api/admin/auth/me', {
                    method: 'GET',
                    credentials: 'include',
                    signal: controller.signal,
                });

                if (cancelled) return;

                if (!response.ok) {
                    if (response.status === 401) {
                        await redirectToLogin();
                        return;
                    }

                    scheduleRetry();
                    return;
                }

                const data = await response.json() as AdminSessionResponse;
                if (cancelled) return;

                if (!data.success) {
                    scheduleRetry();
                    return;
                }

                clearAuthRetryTimeout();
                redirectingRef.current = false;
                setIsAuthenticated(true);
                setAdminUser(data.data);
                window.sessionStorage.setItem(ADMIN_USER_SESSION_KEY, data.data.id);
                scheduleSessionExpiryRedirect(data.data.tokenExpiresAt);
                initialLoadDoneRef.current = true;
            } catch (error) {
                if (cancelled) return;

                if ((error as Error).name === 'AbortError' && timedOut) {
                    console.warn('[Auth] Session check timed out, retrying');
                    scheduleRetry();
                } else if ((error as Error).name !== 'AbortError') {
                    console.error('Admin auth check failed:', error);
                    scheduleRetry();
                }
            } finally {
                window.clearTimeout(timeoutId);
            }
        };

        void runAuthCheck();

        return () => {
            cancelled = true;
            clearAuthRetryTimeout();
        };
    }, [redirectToLogin, scheduleSessionExpiryRedirect, isAuthenticated, clearAuthRetryTimeout]);

    const handleLogout = () => {
        void redirectToLogin();
    };

    useEffect(() => {
        if (!isAuthenticated) {
            return;
        }

        const currentRoute = buildCurrentAdminRoute();
        if (currentRoute) {
            saveLastAdminRoute(currentRoute);
        }
    }, [isAuthenticated, pathname]);

    useEffect(() => {
        if (!isAuthenticated || pathname !== '/dashboard') {
            return;
        }

        if (hasRestoredAdminRouteThisSession()) {
            return;
        }

        markAdminRouteRestored();

        const currentRoute = buildCurrentAdminRoute();
        const lastRoute = getLastAdminRoute();

        if (lastRoute && currentRoute && lastRoute !== currentRoute) {
            router.replace(lastRoute);
        }
    }, [isAuthenticated, pathname, router]);

    return (
        <ToastProvider>
            <AdminProjectProvider adminId={adminUser?.id}>
            <div className={cn('flex h-dvh min-h-0 text-foreground font-sans light-mode', styles.shell)}>
                <div className={cn('relative z-40 hidden shrink-0 lg:block', isSheetWorkspace && 'w-12')}>
                    <AdminSidebar
                        role={adminUser?.role}
                        persistent={!isSheetWorkspace}
                    />
                </div>

                {sidebarOpen && (
                    <div
                        className="fixed inset-0 bg-black/50 z-40 lg:hidden"
                        onClick={() => setSidebarOpen(false)}
                    />
                )}

                <div inert={!sidebarOpen} className={`lg:hidden fixed inset-y-0 left-0 z-50 w-64 bg-card transform transition-transform duration-300 ease-in-out motion-reduce:transition-none ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                    <AdminSidebar
                        role={adminUser?.role}
                        isMobile={true}
                        onMenuItemClick={() => setSidebarOpen(false)}
                    />
                </div>

                <ProjectPermissionsContext.Provider value={projectId ? { projectId, access: projectAccess } : null}>
                <div className={cn('relative z-10 flex min-w-0 flex-1 flex-col', styles.frame, isSheetWorkspace && styles.sheetFrame)}>
                    <AdminHeader
                        adminUser={adminUser}
                        onLogout={handleLogout}
                        onOpenProfile={() => setProfileModalOpen(true)}
                        onOpenChangePassword={() => setChangePasswordModalOpen(true)}
                        onOpenSessions={() => setSessionsModalOpen(true)}
                        toggleSidebar={() => setSidebarOpen(true)}
                        title={getHeaderTitle(pathname, appName)}
                        projectActionsRef={setProjectActionsTarget}
                    />

                    <main className={cn('relative flex-1 overflow-auto', styles.content, isSheetWorkspace && styles.sheetContent)}>
                        {isAuthenticated ? (
                            <ProjectHeaderActionsContext.Provider value={projectActionsTarget}>
                                {children}
                            </ProjectHeaderActionsContext.Provider>
                        ) : isTable ? (
                            <div className="relative h-full w-full overflow-hidden">
                                <TableSkeleton />
                            </div>
                        ) : (
                            <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-primary-soft">
                                <div className="h-full w-1/3 animate-pulse motion-reduce:animate-none rounded-full bg-primary" />
                            </div>
                        )}
                    </main>
                </div>
                </ProjectPermissionsContext.Provider>

                {isAuthenticated && <ProfileEditModal
                    open={profileModalOpen}
                    adminUser={adminUser}
                    onOpenChange={setProfileModalOpen}
                    onProfileUpdated={setAdminUser}
                />}
                {isAuthenticated && <ChangePasswordModal
                    open={changePasswordModalOpen}
                    onOpenChange={setChangePasswordModalOpen}
                />}
                {isAuthenticated && <ViewSessionsModal
                    open={sessionsModalOpen}
                    onClose={() => setSessionsModalOpen(false)}
                    onSuccess={() => setSessionsModalOpen(false)}
                    user={adminUser ? {
                        id: adminUser.id,
                        name: adminUser.name,
                        email: adminUser.email,
                        phone: null,
                        role: adminUser.role,
                        is_active: true,
                        created_at: '',
                        last_login: adminUser.lastLogin,
                    } : null}
                />}
            </div>
            </AdminProjectProvider>
        </ToastProvider>
    );
}
