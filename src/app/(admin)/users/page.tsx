'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Edit, Trash2, Shield, Mail, Phone, MoreHorizontal, Plus, Eye } from 'lucide-react';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { DeleteConfirmationDialog, DeleteDataCard } from '@/components/ui/DeleteConfirmationDialog';
import DataTable, { type Column } from '@/components/ui/DataTable';
import { cn } from '@/lib/utils';
import { formatDateShort } from '@/lib/utils/format-date';
import { usePersistentTablePageSize } from '@/lib/admin/usePersistentTablePageSize';
import AddUserModal from '@users/AddUserModal';
import EditUserModal from '@users/EditUserModal';
import ViewSessionsModal from '@users/ViewSessionsModal';

interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatar_url?: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
}

export default function AdminUsersPage() {
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentAdmin, setCurrentAdmin] = useState<AdminUser | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize, isPageSizeReady] = usePersistentTablePageSize('sheetconnect:table-page-size:users');
  const [totalCount, setTotalCount] = useState(0);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const [refreshCount, setRefreshCount] = useState(0);
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState('desc');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<AdminUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewSessionsDialogOpen, setViewSessionsDialogOpen] = useState(false);
  const [userToViewSessions, setUserToViewSessions] = useState<AdminUser | null>(null);

  useEffect(() => {
    fetchCurrentAdmin();
  }, []);

  const fetchCurrentAdmin = async () => {
    try {
      const response = await fetch('/api/admin/auth/me', {
        credentials: 'include',
      });
      const data = await response.json();
      if (data.success) {
        setCurrentAdmin({
          id: data.data.id,
          name: data.data.name,
          email: data.data.email,
          phone: data.data.phone || null,
          role: data.data.role,
          is_active: true,
          created_at: '',
          last_login: data.data.lastLogin
        });
      }
    } catch (err) {
      console.error('Failed to fetch current admin:', err);
    }
  };

  useEffect(() => {
    if (!isPageSizeReady) return;

    const controller = new AbortController();
    const { signal } = controller;
    const loadUsers = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/admin/admin-users?page=${page}&limit=${pageSize}&sortBy=${sortBy}&sortOrder=${sortOrder}`, {
          credentials: 'include',
          signal,
        });
        const data = await response.json();
        if (signal.aborted) return;

        if (data.success) {
          const lastPage = Math.max(1, data.pagination.totalPages);
          setTotalCount(data.pagination.totalCount);
          if (page > lastPage) {
            setPage(lastPage);
          } else {
            setAdminUsers(data.data);
          }
        } else {
          setError(data.message || 'Failed to fetch admin users');
        }
      } catch (err) {
        if (signal.aborted) return;
        setError('An unexpected error occurred while fetching users.');
        console.error('Fetch admin users error:', err);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    void loadUsers();
    return () => controller.abort();
  }, [isPageSizeReady, page, pageSize, sortBy, sortOrder, refreshCount]);

  const refreshUsers = () => setRefreshCount(count => count + 1);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setPage(newPage);
    }
  };

  const handleSortChange = (field: string) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
    setPage(1);
  };

  const openDeleteDialog = (user: AdminUser) => {
    setUserToDelete(user);
    setDeleteDialogOpen(true);
  };

  const closeDeleteDialog = () => {
    setDeleteDialogOpen(false);
    setUserToDelete(null);
    setIsDeleting(false);
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;

    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/admin/admin-users/${userToDelete.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setError(data.message || `Failed to delete admin user (${response.status})`);
        setIsDeleting(false);
        return;
      }

      // Success - update UI
      setAdminUsers(adminUsers.filter(user => user.id !== userToDelete.id));
      closeDeleteDialog();
      refreshUsers();
    } catch (err) {
      setError('An unexpected error occurred while deleting admin user.');
      console.error('Delete admin user error:', err);
      setIsDeleting(false);
    }
  };

  const openViewSessionsDialog = (user: AdminUser) => {
    setUserToViewSessions(user);
    setViewSessionsDialogOpen(true);
    setError(null);
  };

  const openEditDialog = (user: AdminUser) => {
    setEditingUser(user);
    setShowEditDialog(true);
  };

  const filteredUsers = adminUsers.filter(user => {
    return user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (user.phone && user.phone.toLowerCase().includes(searchTerm.toLowerCase()));
  });



  const getRoleBadgeVariant = (role: string): "default" | "secondary" | "destructive" | "outline" => {
    switch (role) {
      case 'super_admin':
        return 'default'; // Custom styled
      case 'admin':
        return 'default'; // Custom styled
      case 'member':
      case 'user':
        return 'secondary';
      default:
        return 'outline';
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'super_admin':
        return 'Super Admin';
      case 'admin':
        return 'Admin';
      case 'member':
        return 'Member';
      case 'user':
        return 'Member';
      default:
        return role.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }
  };

  const columns: Column<AdminUser>[] = [
    {
      header: 'User info',
      sortable: true,
      sortField: 'name',
      render: (user, index) => {
        const rowNumber = index !== undefined && !isNaN(index)
          ? ((page - 1) * pageSize) + index + 1
          : null;
        return (
          <div className="flex items-center">
            {rowNumber !== null && (
              <span className="text-slate-400 text-xs mr-4 w-4">
                {String(rowNumber)}
              </span>
            )}
            <Avatar className="h-10 w-10 shadow-sm">
              {user.avatar_url && (
                <AvatarImage src={user.avatar_url} alt="" referrerPolicy="no-referrer" className="object-cover" />
              )}
              <AvatarFallback className="bg-primary text-sm font-bold text-primary-foreground">
                {user.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="ml-4">
              <div className="text-sm font-bold text-slate-900 group-hover:text-status-blue transition-colors">{user.name}</div>
            </div>
          </div>
        );
      }
    },
    {
      header: 'Role & Status',
      sortable: true,
      sortField: 'role',
      render: (user) => (
        <div className="flex flex-col gap-2 items-start">
          <Badge
            variant={getRoleBadgeVariant(user.role)}
            className={cn("capitalize shadow-sm", {
              "bg-purple-100 text-status-purple hover:bg-purple-200 border-purple-200": user.role === 'super_admin',
              "bg-blue-100 text-status-blue hover:bg-blue-200 border-blue-200": user.role === 'admin',
              "bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200": user.role === 'member' || user.role === 'user'
            })}
          >
            {getRoleLabel(user.role)}
          </Badge>
          <div className="flex items-center">
            <div className={`h-2 w-2 rounded-full mr-2 ${user.is_active ? 'bg-green-500' : 'bg-slate-300'}`}></div>
            <span className={`text-xs font-medium ${user.is_active ? 'text-status-green' : 'text-slate-500'}`}>
              {user.is_active ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>
      )
    },
    {
      header: 'Contact',
      sortable: true,
      sortField: 'email',
      render: (user) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-center text-sm text-slate-600">
            <Mail className="h-3.5 w-3.5 mr-2 text-slate-400" />
            {user.email}
          </div>
          {user.phone && (
            <div className="flex items-center text-sm text-slate-600">
              <Phone className="h-3.5 w-3.5 mr-2 text-slate-400" />
              {user.phone}
            </div>
          )}
        </div>
      )
    },
    {
      header: 'Activity',
      sortable: true,
      sortField: 'last_login',
      render: (user) => (
        <div className="flex flex-col">
          <span className="text-sm font-medium text-slate-900">
            {user.last_login ? formatDateShort(user.last_login).split(',')[0] : 'Never Logged In'}
          </span>
          <span className="text-xs text-slate-500">
            {user.last_login ? formatDateShort(user.last_login).split(',')[1] : ''}
          </span>
        </div>
      )
    },
    {
      header: 'Actions',
      className: 'text-right',
      render: (user) => (
        <div className="flex justify-end">
          <CustomDropdown
          trigger={
            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-status-blue hover:bg-blue-50 rounded-full">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          }
          align="end"
          side="bottom"
          matchWidth={false}
          avoidCollisions={true}
          contentClassName="min-w-[160px]"
        >
          <CustomDropdownContent>
            {/* Only super_admin can edit super_admin users */}
            {!(user.role === 'super_admin' && currentAdmin?.role !== 'super_admin') && (
              <CustomDropdownItem onClick={() => openEditDialog(user)} className="cursor-pointer">
                <Edit className="h-4 w-4 mr-2" />
                Edit Details
              </CustomDropdownItem>
            )}
            {currentAdmin && user.id !== currentAdmin.id && (
              <CustomDropdownItem onClick={() => openViewSessionsDialog(user)} className="cursor-pointer text-slate-700 focus:text-slate-900 focus:bg-slate-50">
                <Eye className="h-4 w-4 mr-2" />
                View Sessions
              </CustomDropdownItem>
            )}
            {/* Only super_admin can delete super_admin users */}
            {user.id !== currentAdmin?.id && !(user.role === 'super_admin' && currentAdmin?.role !== 'super_admin') && (
              <CustomDropdownItem onClick={() => openDeleteDialog(user)} className="cursor-pointer text-status-red focus:text-status-red focus:bg-red-50">
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Account
              </CustomDropdownItem>
            )}
          </CustomDropdownContent>
          </CustomDropdown>
        </div>
      )
    }
  ];

  return (
    <div className="flex h-full flex-col gap-4 animate-fade-in">
      {error && (
        <div className="flex items-center rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-status-red">
          <Shield className="mr-2 h-5 w-5" />
          {error}
        </div>
      )}

      <DataTable
        data={filteredUsers}
        columns={columns}
        keyField="id"
        search={{
          value: searchTerm,
          placeholder: 'Search by name, email, or phone...',
          onChange: (value) => {
            setSearchTerm(value);
            setPage(1);
          },
        }}
        actions={(
          <Button
            onClick={() => setShowCreateDialog(true)}
            className="h-9 rounded-lg bg-primary px-4 text-primary-foreground hover:bg-primary-hover"
          >
            <Plus className="mr-2 h-4 w-4" />
            Add user
          </Button>
        )}
        isLoading={loading}
        pagination={{
          currentPage: page,
          totalPages,
          totalItems: totalCount,
          pageSize,
          onPageChange: handlePageChange,
          onPageSizeChange: (limit) => {
            setPageSize(limit);
            setPage(1);
          },
        }}
        sorting={{
          field: sortBy,
          direction: sortOrder as 'asc' | 'desc',
          onSort: handleSortChange,
        }}
        emptyMessage="No users found"
        tableMinWidth="900px"
      />

      {/* Add User Modal */}
      <AddUserModal
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        onSuccess={(user) => {
          setAdminUsers([...adminUsers, user]);
          refreshUsers();
        }}
        currentUserRole={currentAdmin?.role}
      />

      {/* Edit User Modal */}
      <EditUserModal
        open={showEditDialog}
        onClose={() => {
          setShowEditDialog(false);
          setEditingUser(null);
        }}
        onSuccess={(updatedUser) => {
          setAdminUsers(adminUsers.map(user => user.id === updatedUser.id ? updatedUser : user));
        }}
        user={editingUser}
        currentUserRole={currentAdmin?.role}
      />

      {/* View Sessions Modal */}
      <ViewSessionsModal
        open={viewSessionsDialogOpen}
        onClose={() => {
          setViewSessionsDialogOpen(false);
          setUserToViewSessions(null);
        }}
        onSuccess={refreshUsers}
        user={userToViewSessions}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmationDialog
        isOpen={deleteDialogOpen}
        onClose={closeDeleteDialog}
        onConfirm={confirmDeleteUser}
        title="Delete Admin User"
        description="Are you sure you want to delete this admin user? This action cannot be undone."
        itemName="User"
        isDeleting={isDeleting}
        error={error}
        warningMessage="This will remove the user's access, end their sessions, and cancel their open tasks. Submission records, submitter identity, and task history will be preserved. This action cannot be undone."
      >
        {userToDelete && (
          <DeleteDataCard
            title="User Details:"
            data={{
              Name: userToDelete.name,
              Email: userToDelete.email || 'N/A',
              Role: getRoleLabel(userToDelete.role),
            }}
          />
        )}
      </DeleteConfirmationDialog>
    </div>
  );
}
