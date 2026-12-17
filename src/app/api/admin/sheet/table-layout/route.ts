/**
 * Table Layout API
 * Saves column widths and row heights for a table
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tables } from '@/lib/drizzle/schema';
import { eq } from 'drizzle-orm';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';

export interface TableLayoutUpdateRequest {
    tableId: string;
    layout: {
        columnWidths?: Record<number, number>;
        rowHeights?: Record<number, number>;
    };
    replaceColumnWidths?: boolean;
    replaceRowHeights?: boolean;
}

const MAX_LAYOUT_ENTRIES_PER_DIMENSION = 10000;
const MAX_SAVED_DIMENSION_PX = 2000;

function normalizeDimensionMap(value: unknown): Record<string, number> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }

    const entries = Object.entries(value);
    if (entries.length > MAX_LAYOUT_ENTRIES_PER_DIMENSION) {
        return null;
    }

    const normalized: Record<string, number> = {};
    for (const [index, dimension] of entries) {
        const numericIndex = Number(index);
        if (
            !Number.isInteger(numericIndex)
            || numericIndex < 0
            || typeof dimension !== 'number'
            || !Number.isFinite(dimension)
            || dimension <= 0
            || dimension > MAX_SAVED_DIMENSION_PX
        ) {
            return null;
        }
        normalized[String(numericIndex)] = dimension;
    }

    return normalized;
}

/**
 * PATCH /api/admin/sheet/table-layout
 * Update column widths and row heights for a table
 */
export async function PATCH(request: NextRequest) {
    try {
        const body: TableLayoutUpdateRequest = await request.json();
        const {
            tableId,
            layout,
            replaceColumnWidths = false,
            replaceRowHeights = false,
        } = body;

        // Basic UUID validation
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!tableId || !uuidRegex.test(tableId)) {
            return NextResponse.json(
                { success: false, error: 'Invalid Table ID format' },
                { status: 400 }
            );
        }

        if (!tableId || !layout || typeof layout !== 'object') {
            return NextResponse.json(
                { success: false, error: 'Missing required fields' },
                { status: 400 }
            );
        }

        const normalizedColumnWidths = layout.columnWidths === undefined
            ? undefined
            : normalizeDimensionMap(layout.columnWidths);
        const normalizedRowHeights = layout.rowHeights === undefined
            ? undefined
            : normalizeDimensionMap(layout.rowHeights);

        if (
            (layout.columnWidths !== undefined && normalizedColumnWidths === null)
            || (layout.rowHeights !== undefined && normalizedRowHeights === null)
            || (normalizedColumnWidths === undefined && normalizedRowHeights === undefined)
        ) {
            return NextResponse.json(
                { success: false, error: 'Invalid table layout' },
                { status: 400 }
            );
        }

        const projectId = await getProjectIdFromTableId(tableId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Table not found' },
                { status: 404 }
            );
        }

        const permission = await requireProjectPermission(request, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        const updatedTable = await db.transaction(async (tx) => {
            // Lock the row so simultaneous resize requests cannot overwrite one another.
            const [table] = await tx
                .select()
                .from(tables)
                .where(eq(tables.id, tableId))
                .limit(1)
                .for('update');

            if (!table) {
                return null;
            }

            const existingLayout = (table.layout as {
                columnWidths?: Record<string, number>;
                rowHeights?: Record<string, number>;
            } | null) || {};
            const existingColumnWidths = existingLayout.columnWidths || {};
            const existingRowHeights = existingLayout.rowHeights || {};
            const updatedLayout = {
                columnWidths: normalizedColumnWidths !== undefined
                    ? (replaceColumnWidths
                        ? normalizedColumnWidths
                        : { ...existingColumnWidths, ...normalizedColumnWidths })
                    : existingColumnWidths,
                rowHeights: normalizedRowHeights !== undefined
                    ? (replaceRowHeights
                        ? normalizedRowHeights
                        : { ...existingRowHeights, ...normalizedRowHeights })
                    : existingRowHeights,
            };

            const [updated] = await tx
                .update(tables)
                .set({
                    layout: updatedLayout,
                    updatedAt: new Date()
                })
                .where(eq(tables.id, tableId))
                .returning();

            return updated ?? null;
        });

        if (!updatedTable) {
            return NextResponse.json(
                { success: false, error: 'Failed to update table' },
                { status: 500 }
            );
        }

        return NextResponse.json({
            success: true,
            data: updatedTable
        });

    } catch (error) {
        console.error('Error updating table layout:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update table layout' },
            { status: 500 }
        );
    }
}
