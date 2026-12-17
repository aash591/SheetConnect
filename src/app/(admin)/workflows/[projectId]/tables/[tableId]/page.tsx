'use client';

import { UniverSheet } from '@workflows/grid';
import { useParams } from 'next/navigation';

export default function TablePage() {
    const params = useParams();
    const projectId = params.projectId as string;
    const tableId = params.tableId as string;

    if (!projectId) return null;

    return <UniverSheet key={`${projectId}:${tableId}`} projectId={projectId} tableId={tableId} />;
}
