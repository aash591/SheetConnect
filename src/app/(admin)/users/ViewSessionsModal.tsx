'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { Eye, LogOut, Monitor, RefreshCw } from 'lucide-react';
import { DeleteDataCard } from '@/components/ui/DeleteConfirmationDialog';
import { Badge } from '@/components/ui/badge';
import {
  Modal,
  ModalButtonDanger,
  ModalButtonSecondary,
  ModalError,
  ModalFields,
} from '@/components/ui/Modal';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/utils/format-date';

interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
}

interface AdminSession {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

interface ViewSessionsModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  user: AdminUser | null;
}



const getRoleLabel = (role: string) => {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'member':
    case 'user':
      return 'Member';
    default:
      return role.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  }
};

const summarizeUserAgent = (userAgent: string | null) => {
  if (!userAgent) {
    return 'Unknown device';
  }

  const browser = userAgent.includes('Edg/')
    ? 'Edge'
    : userAgent.includes('Chrome/')
      ? 'Chrome'
      : userAgent.includes('Firefox/')
        ? 'Firefox'
        : userAgent.includes('Safari/') && !userAgent.includes('Chrome/')
          ? 'Safari'
          : userAgent.includes('OPR/')
            ? 'Opera'
            : 'Browser';

  const deviceType = /Mobile|Android|iPhone|iPad/i.test(userAgent) ? 'Mobile' : 'Desktop';
  return `${deviceType} ${browser}`;
};

export default function ViewSessionsModal({ open, onClose, onSuccess, user }: ViewSessionsModalProps) {
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [terminating, setTerminating] = useState(false);
  const [terminatingSessionId, setTerminatingSessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loadSessions = useEffectEvent(async (requestedUserId: string) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/admin/admin-users/${requestedUserId}/sessions`, {
        credentials: 'include',
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.success) {
        if (user?.id === requestedUserId) {
          setSessions([]);
          setError(data?.message || 'Failed to load active sessions');
        }
        return;
      }

      if (user?.id !== requestedUserId) {
        return;
      }

      setSessions(Array.isArray(data.data) ? data.data : []);
    } catch (err) {
      if (user?.id === requestedUserId) {
        setSessions([]);
        setError('An unexpected error occurred while loading sessions.');
      }
      console.error('Load sessions error:', err);
    } finally {
      if (user?.id === requestedUserId) {
        setLoading(false);
      }
    }
  });

  useEffect(() => {
    if (!open || !user?.id) {
      // Delay clearing content so the modal close animation finishes without jitter
      const timeout = setTimeout(() => {
        setSessions([]);
        setError(null);
        setLoading(false);
        setTerminating(false);
      }, 300);
      return () => clearTimeout(timeout);
    }

    void loadSessions(user.id);
  }, [open, user?.id, reloadKey]);

  const handleRefresh = () => {
    if (!user?.id || loading || terminating) {
      return;
    }

    setReloadKey((current) => current + 1);
  };

  const handleTerminateAll = async () => {
    if (!user) {
      return;
    }

    setTerminating(true);
    setError(null);

    try {
      const response = await fetch(`/api/admin/admin-users/${user.id}/sessions`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.success) {
        setError(data?.message || 'Failed to terminate sessions');
        return;
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError('An unexpected error occurred while terminating sessions.');
      console.error('Terminate sessions error:', err);
    } finally {
      setTerminating(false);
    }
  };

  const handleTerminateSession = async (sessionId: string) => {
    if (!user) return;
    setTerminatingSessionId(sessionId);
    setError(null);
    try {
      const response = await fetch(`/api/admin/admin-users/${user.id}/sessions?sessionId=${sessionId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.success) {
        setError(data?.message || 'Failed to terminate session');
        return;
      }

      handleRefresh();
    } catch (err) {
      setError('An unexpected error occurred while terminating session.');
      console.error('Terminate session error:', err);
    } finally {
      setTerminatingSessionId(null);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      size="xl"
      title="View Sessions"
      description="Review every active login for this user and revoke them if needed."
      icon={<Eye className="h-5 w-5" />}
      footer={
        <>
          <ModalButtonSecondary onClick={handleRefresh} disabled={loading || terminating || !user}>
            <span className="flex items-center gap-2">
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </span>
          </ModalButtonSecondary>
          <ModalButtonDanger
            onClick={handleTerminateAll}
            disabled={loading || terminating || sessions.length === 0}
            loading={terminating}
            loadingText="Terminating..."
          >
            Terminate All Sessions
          </ModalButtonDanger>
        </>
      }
    >
      <ModalFields>
        {user && (
          <DeleteDataCard
            title="User Details:"
            data={{
              Name: user.name,
              Email: user.email,
              Phone: user.phone || 'Not provided',
              Role: getRoleLabel(user.role),
              Status: user.is_active ? 'Active' : 'Inactive',
              'Last Login': user.last_login ? formatDateTime(user.last_login) : 'Never',
            }}
          />
        )}

        {error && <ModalError>{error}</ModalError>}

        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-slate-900">Active sessions</p>
          <Badge variant="outline" className="w-fit border-slate-300 bg-card px-3 py-1 text-slate-700">
            {loading ? 'Loading...' : `${sessions.length} active`}
          </Badge>
        </div>

        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="rounded-2xl border border-slate-200 bg-card p-4 shadow-sm">
                <div className="mb-3 h-4 w-40 animate-pulse rounded bg-slate-200" />
                <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-card p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100">
              <Monitor className="h-6 w-6 text-slate-500" />
            </div>
            <p className="text-sm font-semibold text-slate-900">No active sessions</p>
            <p className="mt-1 text-sm text-slate-500">
              This user is not currently signed in on any device.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {sessions.map((session) => (
              <div key={session.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-card p-4 shadow-sm transition-colors hover:bg-slate-50">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                    <Monitor className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {summarizeUserAgent(session.user_agent)}
                      </p>
                      {session.is_current && (
                        <Badge variant="outline" className="shrink-0 border-blue-200 bg-blue-50 px-1.5 py-0 text-[10px] uppercase tracking-wider text-status-blue">
                          Current
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      IP: {session.ip_address || 'Unknown'} • Expires: {formatDateTime(session.expires_at)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleTerminateSession(session.id)}
                  disabled={terminatingSessionId === session.id || terminating}
                  className={cn(
                    "flex shrink-0 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-status-red transition-colors hover:bg-red-100 hover:text-status-red disabled:opacity-50",
                    (terminatingSessionId === session.id || terminating) && "cursor-not-allowed"
                  )}
                  title="Terminate Session"
                >
                  {terminatingSessionId === session.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="h-4 w-4" />
                  )}
                  <span className="sm:hidden">Terminate</span>
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-xl border border-orange-200 bg-orange-50 p-3">
          <p className="flex items-start gap-2 text-sm text-status-orange">
            <LogOut className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>Terminating all sessions will sign the user out immediately from every device.</span>
          </p>
        </div>
      </ModalFields>
    </Modal>
  );
}
