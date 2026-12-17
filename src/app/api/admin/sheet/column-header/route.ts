/**
 * Column Header Update API
 * Updates the header cell data (styling, formatting) in table_columns.data
 * The displayName/columnName are still used for the text value
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableColumns } from '@/lib/drizzle/schema';
import { eq } from 'drizzle-orm';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';
import { canWriteSheetCells } from '@/lib/services/sheet-protection-service';

export interface ColumnHeaderUpdateRequest {
    tableId: string;
    columnId: string;
    data: unknown; // Raw Univer cell data
}

/**
 * PATCH /api/admin/sheet/column-header
 * Update header cell data in table_columns.data
 */
export async function PATCH(request: NextRequest) {
    try {
        const body: ColumnHeaderUpdateRequest = await request.json();
        const { tableId, columnId, data } = body;

        if (!tableId || !columnId) {
            return NextResponse.json(
                { success: false, error: 'Missing required fields' },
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

        // 1. Verify column exists and belongs to the table
        const [column] = await db
            .select()
            .from(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .limit(1);

        if (!column) {
            return NextResponse.json(
                { success: false, error: 'Column not found' },
                { status: 404 }
            );
        }

        if (column.tableId !== tableId) {
            return NextResponse.json(
                { success: false, error: 'Column does not belong to this table' },
                { status: 400 }
            );
        }

        const canWriteProtectedCell = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: [{ rowIndex: 0, columnNames: [column.columnName] }],
        });
        if (!canWriteProtectedCell) {
            return NextResponse.json(
                { success: false, error: 'This header cell is protected in the spreadsheet' },
                { status: 403 }
            );
        }

        // 2. Merge the data field (raw Univer cell data) - preserve config if it exists
        const existingData = (column as any).data;
        
        // Extract existing config if it exists (our custom config structure)
        const existingConfig = existingData && typeof existingData === 'object' && 'config' in existingData
            ? (existingData as Record<string, unknown>).config
            : null;
        
        // Extract existing univerCell if it exists
        // If data has 'univerCell' key, use that; otherwise if it has 'config' key, it's our new format without univerCell yet (use null)
        // Otherwise, it's legacy format (use the whole existingData)
        let existingUniverCell: unknown = null;
        if (existingData && typeof existingData === 'object') {
            const dataObj = existingData as Record<string, unknown>;
            if ('univerCell' in dataObj) {
                existingUniverCell = dataObj.univerCell;
            } else if (!('config' in dataObj)) {
                // Legacy format - no univerCell or config keys, so it's raw Univer cell data
                existingUniverCell = existingData;
            }
            // If it has 'config' but no 'univerCell', existingUniverCell stays null (new column, no styling yet)
        }
        
        // Deep merge function for Univer cell objects (same as in cell/route.ts)
        const mergeCellData = (existing: unknown, incoming: unknown): unknown => {
            // If incoming is null/undefined, return existing (don't clear)
            if (incoming === null || incoming === undefined) {
                return existing;
            }

            // If existing is null/undefined or not an object, use incoming
            if (existing === null || existing === undefined || typeof existing !== 'object') {
                return incoming;
            }

            // If incoming is not an object, replace (new value)
            if (typeof incoming !== 'object') {
                return incoming;
            }

            // Both are objects - check if they're Univer cell objects
            const existingObj = existing as Record<string, unknown>;
            const incomingObj = incoming as Record<string, unknown>;

            // If both have "a" property (Univer cell format), merge the "a" objects
            if (existingObj.a && incomingObj.a && typeof existingObj.a === 'object' && typeof incomingObj.a === 'object') {
                const existingA = existingObj.a as Record<string, unknown>;
                const incomingA = incomingObj.a as Record<string, unknown>;
                
                // Deep merge function for nested objects (like styles, borders, etc.)
                const deepMerge = (target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> => {
                    const result = { ...target };
                    for (const key in source) {
                        if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) && 
                            target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
                            // Recursively merge nested objects
                            result[key] = deepMerge(target[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
                        } else {
                            // Replace with source value (or merge arrays if needed)
                            result[key] = source[key];
                        }
                    }
                    return result;
                };
                
                // Deep merge the "a" object - preserve v (value) from existing if incoming doesn't have it
                // BUT: For header cells, we always use displayName/columnName for v, so we preserve styling only
                const mergedA = {
                    ...existingA,
                    ...incomingA,
                    // Keep existing value (displayName/columnName) - don't override with incoming v
                    v: existingA.v, // Always preserve the existing text (displayName/columnName)
                    // Deep merge styles to preserve all properties (bg, fc, bl, bd (borders), etc.)
                    s: existingA.s && incomingA.s 
                        ? deepMerge(existingA.s as Record<string, unknown>, incomingA.s as Record<string, unknown>)
                        : (incomingA.s || existingA.s),
                    // Preserve other properties like f (formula), p (rich text), etc.
                    f: incomingA.f !== undefined ? incomingA.f : existingA.f,
                    p: incomingA.p !== undefined ? incomingA.p : existingA.p,
                };

                return {
                    ...existingObj,
                    ...incomingObj,
                    a: mergedA
                };
            }

            // If both have direct v/s properties (alternative Univer format), merge them
            if ((existingObj.v !== undefined || existingObj.s !== undefined) && 
                (incomingObj.v !== undefined || incomingObj.s !== undefined)) {
                
                // Deep merge function for nested objects
                const deepMerge = (target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> => {
                    const result = { ...target };
                    for (const key in source) {
                        if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) && 
                            target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
                            result[key] = deepMerge(target[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
                        } else {
                            result[key] = source[key];
                        }
                    }
                    return result;
                };
                
                return {
                    ...existingObj,
                    ...incomingObj,
                    // Keep existing value (displayName/columnName) - don't override
                    v: existingObj.v, // Always preserve the existing text
                    // Deep merge styles to preserve all properties
                    s: existingObj.s && incomingObj.s
                        ? deepMerge(existingObj.s as Record<string, unknown>, incomingObj.s as Record<string, unknown>)
                        : (incomingObj.s || existingObj.s),
                    // Preserve other properties
                    f: incomingObj.f !== undefined ? incomingObj.f : existingObj.f,
                    p: incomingObj.p !== undefined ? incomingObj.p : existingObj.p,
                };
            }

            // Default: incoming replaces existing
            return incoming;
        };

        const mergedUniverCell = mergeCellData(existingUniverCell, data);

        // Reconstruct data object preserving config
        const finalData: Record<string, unknown> = {
            univerCell: mergedUniverCell,
        };
        
        // Preserve existing config if it exists (CRITICAL: always preserve config)
        if (existingConfig) {
            finalData.config = existingConfig;
            console.log('✅ Preserved config when updating header:', JSON.stringify(existingConfig));
        } else {
            console.log('⚠️ No existing config found to preserve');
        }

        const [updatedColumn] = await db
            .update(tableColumns)
            .set({
                data: finalData as any,
            })
            .where(eq(tableColumns.id, columnId))
            .returning();

        return NextResponse.json({
            success: true,
            data: updatedColumn
        });

    } catch (error) {
        console.error('Error updating column header:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update column header' },
            { status: 500 }
        );
    }
}
