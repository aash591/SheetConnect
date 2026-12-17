import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { projects, sheetCells, tableRows, tables, tasks, teamMembers, teams, workflows } from '@/lib/drizzle/schema';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { searchTimeZone } from '@/lib/utils/search-date';

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function assignedWorkflowCondition(userId: string, includeLegacy = false) {
    const assignments = sql`(${workflows.formConfig} -> 'assignments')`;
    const memberIds = sql`(${assignments} -> 'memberIds')`;
    const teamIds = sql`(${assignments} -> 'teamIds')`;
    const arrayOrEmpty = (value: typeof memberIds) => sql`CASE
        WHEN jsonb_typeof(${value}) = 'array' THEN ${value} ELSE '[]'::jsonb END`;

    // Open tasks also support the legacy assigned-team field and tasks with no workflow.
    // Shared completions use the active, explicitly assigned actions shown in Submissions.
    const memberMatch = includeLegacy ? sql`btrim(member.id)` : sql`member.id`;
    const teamMatch = includeLegacy ? sql`btrim(team.id)` : sql`team.id`;
    const assignedTeamMatch = sql`EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(${arrayOrEmpty(teamIds)}) AS team(id)
        WHERE ${teamMatch} = ${teamMembers.teamId}::text
    )`;
    return or(
        includeLegacy ? isNull(workflows.id) : undefined,
        sql`EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${arrayOrEmpty(memberIds)}) AS member(id)
            WHERE ${memberMatch} = ${userId}
        )`,
        sql`EXISTS (
            SELECT 1 FROM ${teamMembers}
            WHERE ${teamMembers.userId} = ${userId}
              AND ${includeLegacy
                  ? sql`CASE WHEN jsonb_typeof(${assignments}) = 'object' THEN ${assignedTeamMatch}
                     ELSE ${teamMembers.teamId} = ${workflows.assignedTeamId} END`
                  : assignedTeamMatch}
        )`,
    );
}

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

        const params = request.nextUrl.searchParams;
        const report = params.get('report');
        const projectId = params.get('projectId');
        const workflowId = params.get('workflowId');
        if (
            (report !== 'today' && report !== 'completed' && report !== 'pending') ||
            (projectId !== null && !UUID.test(projectId)) ||
            (workflowId !== null && (report !== 'pending' || !UUID.test(workflowId)))
        ) {
            return NextResponse.json({ error: 'Invalid report selection' }, { status: 400 });
        }

        const timeZone = searchTimeZone(params.get('timeZone'));
        const day = new Intl.DateTimeFormat('sv-SE', {
            timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(new Date());
        const dayStart = sql`(${day}::date::timestamp AT TIME ZONE ${timeZone})`;
        const nextDayStart = sql`((${day}::date + 1)::timestamp AT TIME ZONE ${timeZone})`;
        const completed = and(
            eq(tasks.status, 'completed'),
            eq(workflows.isActive, true),
            eq(workflows.projectId, tasks.projectId),
            assignedWorkflowCondition(user.id),
            eq(tableRows.tableId, workflows.tableId),
            sql`${tasks.workflowId} = ANY(${tableRows.submittedWorkflowIds})`,
            sql`EXISTS (SELECT 1 FROM ${sheetCells} WHERE ${sheetCells.rowId} = ${tableRows.id})`,
        );
        const pending = and(
            eq(tasks.assignedTo, user.id),
            inArray(tasks.status, ['pending', 'in_progress']),
            assignedWorkflowCondition(user.id, true),
        );
        const reportFilter = report === 'today'
            ? or(
                and(completed, sql`${tasks.completedAt} >= ${dayStart} AND ${tasks.completedAt} < ${nextDayStart}`),
                and(pending, sql`${tasks.dueDate} < ${nextDayStart}`),
            )
            : report === 'completed' ? completed : pending;

        const rows = await getDrizzleDB()
            .select({
                title: tasks.title,
                action: workflows.name,
                project: projects.name,
                team: teams.name,
                status: tasks.status,
                dueAt: tasks.dueDate,
                completedAt: tasks.completedAt,
                createdAt: tasks.createdAt,
                details: tasks.displayData,
                sheet: tables.displayName,
                sheetRowIndex: tableRows.sortKey,
            })
            .from(tasks)
            .innerJoin(tableRows, eq(tableRows.id, tasks.rowId))
            .innerJoin(tables, eq(tables.id, tableRows.tableId))
            .leftJoin(workflows, eq(workflows.id, tasks.workflowId))
            .innerJoin(projects, eq(projects.id, tasks.projectId))
            .leftJoin(teams, eq(teams.id, tasks.assignedTeamId))
            .where(and(
                projectId ? eq(tasks.projectId, projectId) : undefined,
                workflowId ? eq(tasks.workflowId, workflowId) : undefined,
                reportFilter,
            ))
            .orderBy(desc(tasks.createdAt), desc(tasks.id));

        return NextResponse.json({ rows, day, timeZone }, {
            headers: { 'Cache-Control': 'private, no-store' },
        });
    } catch (error) {
        console.error('Failed to load task report:', error);
        return NextResponse.json({ error: 'Could not load the task report. Try again.' }, { status: 500 });
    }
}
