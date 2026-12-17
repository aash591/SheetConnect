/**
 * Table Creation API
 * Creates a new table/sheet
 * Used when a new sheet is added in UniverSheet
 */

import { NextRequest, NextResponse } from 'next/server';
import { createTableService } from '@/lib/services/tables-service';
import { requireProjectPermission } from '@/lib/shared/project-access';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';

/**
 * POST /api/admin/sheet/table
 * Create a new table/sheet
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { projectId, displayName, tableName, description } = body;

        if (!projectId || !displayName) {
            return NextResponse.json(
                { success: false, error: 'Missing required fields: projectId and displayName' },
                { status: 400 }
            );
        }

        const permission = await requireProjectPermission(request, projectId, 'sheets', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        // Generate tableName from displayName if not provided
        const sanitizedTableName = sanitizeTableName(
            typeof tableName === 'string' && tableName.trim() ? tableName : displayName,
            {
                uniqueSuffix: typeof tableName === 'string' && tableName.trim()
                    ? undefined
                    : Date.now().toString(36),
            }
        );

        if (!sanitizedTableName) {
            return NextResponse.json(
                { success: false, error: 'Invalid displayName: could not generate table name' },
                { status: 400 }
            );
        }

        const newTable = await createTableService({
            projectId,
            tableName: sanitizedTableName,
            displayName,
            description,
        });

        return NextResponse.json({
            success: true,
            data: newTable
        });

    } catch (error) {
        console.error('Error creating table:', error);
        const errorMessage = error instanceof Error ? error.message : 'Failed to create table';
        return NextResponse.json(
            { success: false, error: errorMessage },
            { status: 500 }
        );
    }
}

