import { cookies } from 'next/headers';
import { decodeAdminToken } from '@/lib/shared/auth';
import AdminLayoutClient from './AdminLayoutClient';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_token')?.value;
    const decoded = token ? decodeAdminToken(token) : null;
    const initialAdminUser = decoded?.adminId
        ? {
            id: String(decoded.adminId),
            name: typeof decoded.name === 'string' ? decoded.name : '',
            email: '',
            role: typeof decoded.role === 'string' ? decoded.role : 'member',
            lastLogin: null,
        }
        : null;

    return (
        <AdminLayoutClient initialAdminUser={initialAdminUser}>
            {children}
        </AdminLayoutClient>
    );
}
