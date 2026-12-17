import { eq } from 'drizzle-orm';
import { getDrizzleDB } from '../drizzle/db';
import { tables } from '../drizzle/schema/tables';
import * as tableBuilder from './table-builder';

export async function createTableService(data: {
    projectId: string;
    tableName: string;
    displayName: string;
    description?: string
}) {
    const db = getDrizzleDB();

    // 1. Create Physical Table
    const ddlResult = await tableBuilder.createTable(data.tableName, data.displayName, data.description);

    if (!ddlResult.success) {
        throw new Error(ddlResult.error);
    }

    // 2. Save Metadata
    const [table] = await db.insert(tables).values({
        projectId: data.projectId,
        tableName: ddlResult.tableName, // Use sanitized name
        displayName: data.displayName,
        description: data.description,
    }).returning();

    return table;
}

export async function getTablesByProject(projectId: string) {
    const db = getDrizzleDB();
    return db.select()
        .from(tables)
        .where(eq(tables.projectId, projectId))
        .orderBy(tables.createdAt);
}

export async function updateTableService(tableId: string, data: {
    displayName?: string;
    description?: string;
    tableName?: string;
}) {
    const db = getDrizzleDB();
    
    const updateData: { displayName?: string; description?: string; tableName?: string; updatedAt?: Date } = {
        ...(data.displayName !== undefined && { displayName: data.displayName }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.tableName !== undefined && { tableName: data.tableName }),
        updatedAt: new Date(),
    };

    const [updatedTable] = await db
        .update(tables)
        .set(updateData)
        .where(eq(tables.id, tableId))
        .returning();

    return updatedTable;
}