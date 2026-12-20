import { randomUUID } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { getSchemaName } from '@/lib/drizzle/schema-helper';
import { projects, tables, tableColumns, tableRows, sheetCells, workflows, tasks, charts, teams, teamMembers, instanceSetup } from '@/lib/drizzle/schema';
import { TEAM_PERMISSION_FULL, TEAM_PERMISSION_DEFAULTS } from '@/lib/shared/permission-model';

type Transaction = Parameters<Parameters<ReturnType<typeof getDrizzleDB>['transaction']>[0]>[0];

export async function seedExampleProject(tx: Transaction, adminId: string, options: { replaceExistingDemo?: boolean } = {}): Promise<boolean> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`sheetconnect:example:${getSchemaName()}`}, 0))`);
  // Repair only the exact 12-row position pattern produced by the old seed.
  // Do not compact user-created sheets or change a demo that was reordered.
  const exampleTables = await tx.select({ id: tables.id }).from(tables)
    .where(sql`starts_with(${tables.tableName}, 'example_orders_')`);
  for (const table of exampleTables) {
    const rows = await tx.select({ id: tableRows.id, sortKey: tableRows.sortKey }).from(tableRows)
      .where(eq(tableRows.tableId, table.id)).orderBy(asc(tableRows.sortKey)).for('update');
    if (rows.length === 12 && rows.every((row, index) => row.sortKey === index * 1000)) {
      await tx.update(tableRows).set({ sortKey: sql`CASE ${sql.join(rows.map((row, index) => sql`WHEN ${tableRows.id} = ${row.id}::uuid THEN ${index + 1}`), sql` `)} ELSE ${tableRows.sortKey} END` })
        .where(inArray(tableRows.id, rows.map(row => row.id)));
    }
  }
  const [version] = await tx.select({ id: instanceSetup.id }).from(instanceSetup).where(eq(instanceSetup.id, 'example-service-v2')).limit(1);
  if (version) return false;
  const existing = await tx.select({ id: projects.id }).from(projects).limit(1);
  const initialized = await tx.select({ id: instanceSetup.id }).from(instanceSetup).where(eq(instanceSetup.id, 'example-project')).limit(1);
  if (!options.replaceExistingDemo && (existing.length || initialized.length)) return false;

  // An explicit upgrade archives only the recognizable original sample, retaining its data.
  if (options.replaceExistingDemo) {
    const old = await tx.select({ projectId: tables.projectId }).from(tables)
      .innerJoin(projects, eq(projects.id, tables.projectId))
      .where(sql`starts_with(${tables.tableName}, 'example_orders_') AND starts_with(${projects.name}, 'Northstar Sales')`);
    const ids = old.flatMap(row => row.projectId ? [row.projectId] : []);
    if (ids.length) {
      await tx.update(projects).set({ status: 'archived' }).where(inArray(projects.id, ids));
      await tx.update(workflows).set({ isActive: false }).where(inArray(workflows.projectId, ids));
      await tx.update(charts).set({ isActive: false }).where(inArray(charts.projectId, ids));
      await tx.update(tasks).set({ status: 'cancelled' }).where(sql`${inArray(tasks.projectId, ids)} AND ${tasks.status} IN ('pending', 'in_progress', 'overdue')`);
    }
  }

  const projectId = randomUUID(), tableId = randomUUID(), catalogId = randomUUID();
  const teamIds = { Admins: randomUUID(), Dispatch: randomUUID(), Technicians: randomUUID(), 'Customer Care': randomUUID() };
  await tx.insert(projects).values({ id: projectId, name: 'Clearview Field Service - Example', ownerId: adminId,
    description: 'Run a home-repair service: public requests, dispatcher triage, scheduled visits, repair reports, and customer follow-up. All customers and technicians are fictional. You belong to every team so you can try the complete process.' });
  await tx.insert(teams).values(Object.entries(teamIds).map(([name, id]) => ({ id, projectId, name, isDefault: name === 'Admins', permissions: name === 'Admins' ? TEAM_PERMISSION_FULL : TEAM_PERMISSION_DEFAULTS, TEAM_PERMISSION_DEFAULTS })));
  await tx.insert(teamMembers).values(Object.values(teamIds).map(teamId => ({ teamId, userId: adminId, role: 'lead' })));
  await tx.insert(tables).values([
    { id: tableId, projectId, tableName: `example_service_${tableId.replace(/-/g, '')}`, displayName: 'Service Requests', description: 'One row per customer request. Actions update the same row as work progresses.', schemaName: getSchemaName(), dataVersion: 1, tabColor: '#0f766e', layout: { columnWidths: { 0: 105, 1: 160, 2: 155, 3: 95, 4: 170, 5: 155, 6: 130, 7: 130 } } },
    { id: catalogId, projectId, tableName: `example_catalog_${catalogId.replace(/-/g, '')}`, displayName: 'Service Catalog', description: 'Planning reference. Call-out fees exclude parts and additional labour; these are not automatically billed.', schemaName: getSchemaName(), dataVersion: 1, tabColor: '#2563eb' },
  ]);
  const services = ['AC repair', 'AC maintenance', 'Plumbing repair', 'Drain clearance', 'Electrical repair', 'Appliance repair'];
  const statuses = ['New', 'Needs scheduling', 'Scheduled', 'Awaiting confirmation', 'Resolved'];
  type Definition = { name: string; type: string; options?: string[]; min?: number; max?: number };
  const definitions: Definition[] = [
    { name: 'Ticket', type: 'text' }, { name: 'Customer', type: 'text' },
    { name: 'Service', type: 'select', options: services }, { name: 'Priority', type: 'select', options: ['Normal', 'High', 'Urgent'] },
    { name: 'Status', type: 'select', options: statuses }, { name: 'Visit date', type: 'datetime' },
    { name: 'Technician', type: 'select', options: ['Maya Patel', 'Ben Carter', 'Luis Romero'] },
    { name: 'Final cost (USD)', type: 'number', min: 0 }, { name: 'Area', type: 'select', options: ['Riverside', 'Old Town', 'West End', 'North Park'] },
    { name: 'Site address', type: 'text' }, { name: 'Reported', type: 'created_at' }, { name: 'Issue', type: 'text' },
    { name: 'Contact email', type: 'email' }, { name: 'Safety / access notes', type: 'text' },
    { name: 'Parts replaced', type: 'select', options: ['No', 'Yes'] }, { name: 'Parts details', type: 'text' },
    { name: 'Work notes', type: 'text' }, { name: 'Customer rating', type: 'number', min: 1, max: 5 }, { name: 'Customer feedback', type: 'text' },
  ];
  const columns = definitions.map((d, order) => ({ id: randomUUID(), tableId, columnName: d.name, displayName: d.name, dataType: d.type, order,
    data: { config: { ...(d.options ? { options: d.options } : {}), ...(d.min !== undefined ? { min: d.min } : {}), ...(d.max !== undefined ? { max: d.max } : {}) } } }));
  const byName = Object.fromEntries(columns.map(c => [c.columnName, c.id]));
  await tx.insert(tableColumns).values(columns);
  const workflowIds = Array.from({ length: 5 }, () => randomUUID());
  const field = (name: string, editable = true, required = true, extra = {}) => {
    const d = definitions.find(d => d.name === name)!;
    return { columnId: byName[name], columnName: name, label: name, dataType: d.type, mode: editable ? 'editable' : 'readonly', required: editable && required,
      ...(d.options ? { options: d.options } : {}), ...(d.min !== undefined ? { min: d.min } : {}), ...(d.max !== undefined ? { max: d.max } : {}), ...extra };
  };
  const context = () => [field('Ticket', false), field('Customer', false), field('Service', false), field('Issue', false), field('Site address', false)];
  const stages = [
    { name: 'Request a Service Visit', team: 'Dispatch' as const, description: 'Public intake: describe the problem and where we should visit.', fields: [field('Customer'), field('Contact email'), field('Service'), field('Area'), field('Site address'), field('Issue'), field('Priority'), field('Safety / access notes', true, true, { showIf: { fieldId: byName.Priority, operator: 'equals', value: 'Urgent' }, description: 'For urgent requests, explain any hazards and safe access instructions.' })] },
    { name: 'Triage Request', team: 'Dispatch' as const, description: 'Check the issue, confirm priority and access, then send it for scheduling.', fields: [...context(), field('Priority'), field('Safety / access notes', true, false)] },
    { name: 'Schedule Visit', team: 'Dispatch' as const, description: 'Choose a visit time and technician. Submitting creates the technician task.', fields: [...context(), field('Priority', false), field('Visit date'), field('Technician')] },
    { name: 'Complete Visit', team: 'Technicians' as const, description: 'Record the repair, parts used and final charge, then request customer confirmation.', fields: [...context(), field('Visit date', false), field('Technician', false), field('Work notes'), field('Parts replaced'), field('Parts details', true, true, { showIf: { fieldId: byName['Parts replaced'], operator: 'equals', value: 'Yes' } }), field('Final cost (USD)')] },
    { name: 'Confirm Resolution', team: 'Customer Care' as const, description: 'Follow up with the customer, record their rating and close the request.', fields: [...context(), field('Work notes', false), field('Final cost (USD)', false), field('Customer rating'), field('Customer feedback', true, false)] },
  ];
  await tx.insert(workflows).values(stages.map((stage, i) => ({ id: workflowIds[i], projectId, tableId, assignedTeamId: teamIds[stage.team], name: stage.name, description: stage.description,
    stageNumber: i + 1, canCreate: i === 0, canRead: true, canUpdate: i > 0,
    formConfig: { actionType: 'form', publicAccess: i === 0, fields: [...stage.fields, field('Status', true, true, { options: [statuses[i]], description: `Choose ${statuses[i]} to move this request to the next stage.` }), ...(i === 0 ? [field('Reported', false)] : [])], layout: 'single_column',
      assignments: { teamIds: [teamIds[stage.team]], memberIds: [adminId] },
      trigger: i === 0 ? { type: 'none' } : i === 1 ? { type: 'row_created', tableId } : { type: 'field_changed', tableId, fieldChangedConfig: { columnId: byName.Status, operator: 'equals', value: statuses[i - 1] } },
      ...(i === 3 ? { dueDateConfig: { sourceColumnId: byName['Visit date'] } } : {}) } })));

  // Individually written cases cover a useful dispatch queue, late visits, and closed-job history.
  // Dates are relative to the first seed, so a fresh installation has current work to explore.
  const day = (offset: number, hour = 10) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(hour, 0, 0, 0); return d; };
  const cases: [string, string, number, string, number, number | null, string, string, number | null, string, string, number | null][] = [
    ['Emma Brooks', 'AC repair', 0, 'High', -1, null, 'Riverside', 'AC runs but does not cool the upstairs rooms.', null, '', '', null],
    ['Daniel Reed', 'Plumbing repair', 0, 'Urgent', 0, null, 'Old Town', 'Water leaking under the kitchen sink; stop valve is closed.', null, '', '', null],
    ['Olivia Chen', 'Electrical repair', 0, 'Urgent', 0, null, 'West End', 'Burning smell from a hallway socket; circuit switched off.', null, '', '', null],
    ['Noah Wilson', 'AC maintenance', 1, 'Normal', -2, null, 'North Park', 'Annual service for two bedroom AC units.', null, '', '', null],
    ['Ava Thompson', 'Appliance repair', 1, 'High', -1, null, 'Riverside', 'Washing machine stops during the spin cycle.', null, '', '', null],
    ['Liam Garcia', 'Drain clearance', 1, 'High', -1, null, 'Old Town', 'Shower drain backs up after a few minutes.', null, '', '', null],
    ['Sofia Martinez', 'AC repair', 2, 'High', -3, -1, 'West End', 'Outdoor unit trips after ten minutes.', null, '', '', null],
    ['Ethan Davis', 'Plumbing repair', 2, 'Normal', -2, 0, 'North Park', 'Bathroom tap drips continuously.', null, '', '', null],
    ['Isabella Moore', 'Electrical repair', 2, 'Normal', -2, 1, 'Riverside', 'Replace a broken dimmer in the dining room.', null, '', '', null],
    ['Lucas Taylor', 'AC maintenance', 2, 'Normal', -1, 2, 'Old Town', 'Pre-season cleaning for a living room AC.', null, '', '', null],
    ['Mia Anderson', 'Appliance repair', 2, 'High', -4, -2, 'West End', 'Dishwasher leaves water in the base after each cycle.', null, '', '', null],
    ['James Thomas', 'Drain clearance', 3, 'High', -5, -3, 'North Park', 'Kitchen sink draining slowly.', 145, 'Removed grease blockage and tested flow for ten minutes.', '', null],
    ['Amelia White', 'AC repair', 3, 'High', -4, -2, 'Riverside', 'Bedroom AC blowing warm air.', 285, 'Replaced failed capacitor; verified outlet temperature.', 'Run capacitor, 35 uF', null],
    ['Benjamin Harris', 'Electrical repair', 3, 'Normal', -3, -1, 'Old Town', 'Exterior security light stays on all day.', 180, 'Replaced faulty photocell and tested day/night operation.', 'Dusk-to-dawn photocell', null],
    ['Charlotte Clark', 'Plumbing repair', 4, 'High', -14, -12, 'West End', 'Toilet cistern fills continuously.', 165, 'Replaced fill valve and checked for leaks.', 'Universal fill valve', 5],
    ['Henry Lewis', 'AC maintenance', 4, 'Normal', -12, -10, 'North Park', 'Routine service for two AC units.', 150, 'Cleaned filters and coils; checked refrigerant pressure.', '', 5],
    ['Harper Walker', 'Appliance repair', 4, 'High', -10, -8, 'Riverside', 'Washing machine will not drain.', 230, 'Replaced blocked drain pump and ran full test cycle.', 'Drain pump assembly', 4],
    ['Alexander Hall', 'Drain clearance', 4, 'Normal', -8, -6, 'Old Town', 'Patio drain overflows in rain.', 120, 'Cleared leaves and sediment; tested with hose.', '', 5],
    ['Evelyn Allen', 'Electrical repair', 4, 'Normal', -7, -5, 'West End', 'Kitchen under-cabinet lights flicker.', 195, 'Replaced LED driver and secured connections.', '24 V LED driver', 4],
    ['Jack Young', 'AC repair', 4, 'High', -6, -4, 'North Park', 'AC fan rattles on startup.', 210, 'Replaced fan mount and balanced assembly.', 'Anti-vibration mounting kit', 5],
  ];
  const sample = cases.map((c, index) => {
    const [customer, service, state, priority, reported, visit, area, issue, cost, notes, parts, rating] = c;
    const values: Record<string, string | number | Date | null> = {
      Ticket: `CV-${2401 + index}`, Customer: customer, Service: service, Priority: priority, Status: statuses[state],
      'Visit date': visit === null ? null : day(visit, 9 + index % 7), Technician: visit === null ? null : ['Maya Patel', 'Ben Carter', 'Luis Romero'][index % 3],
      'Final cost (USD)': cost, Area: area, 'Site address': `${24 + index * 7} ${['Willow Lane', 'Market Street', 'Cedar Avenue', 'Park Road'][index % 4]}, ${area}`,
      Reported: day(reported, 8), Issue: issue, 'Contact email': `${customer.toLowerCase().replaceAll(' ', '.')}@example.invalid`,
      'Safety / access notes': priority === 'Urgent' ? (service === 'Electrical repair' ? 'Circuit is off. Do not energize until inspected. Customer is home.' : 'Water supply isolated. Enter through side gate; customer is home.') : null,
      'Parts replaced': state >= 3 ? (parts ? 'Yes' : 'No') : null, 'Parts details': parts || null, 'Work notes': notes || null,
      'Customer rating': rating, 'Customer feedback': rating === null ? null : rating === 5 ? 'Arrived on time, explained the repair and left the area clean.' : 'Problem fixed; a clearer arrival-time update would help.',
    };
    return { id: randomUUID(), values, state, reported: day(reported, 8), visit: visit === null ? null : day(visit, 9 + index % 7) };
  });
  await tx.insert(tableRows).values(sample.map((r, i) => ({ id: r.id, tableId, sortKey: i + 1, createdBy: adminId, assignedTo: adminId, hasMeaningfulData: true,
    searchDocument: Object.values(r.values).filter(v => v !== null).join(' '), createdAt: r.reported, updatedAt: r.visit && r.visit < new Date() ? r.visit : r.reported,
    submittedWorkflowIds: workflowIds.slice(0, r.state + 1), submittedAtLatest: r.visit && r.visit < new Date() ? r.visit : r.reported, submittedByLatest: adminId })));
  const cell = (targetTable: string, rowId: string, columnId: string, value: string | number | Date) => {
    // Match the spreadsheet's local wall-clock representation of a date.
    const serial = value instanceof Date ? (Date.UTC(value.getFullYear(), value.getMonth(), value.getDate(), value.getHours(), value.getMinutes()) - Date.UTC(1899, 11, 30)) / 86400000 : null;
    return { tableId: targetTable, rowId, columnId, textValue: String(serial ?? value), valueType: typeof value === 'number' || serial !== null ? 2 : 1,
      numberValue: serial ?? (typeof value === 'number' ? value : null), dateValue: value instanceof Date ? value : null,
      formatPattern: value instanceof Date ? 'yyyy-mm-dd hh:mm' : null };
  };
  await tx.insert(sheetCells).values(sample.flatMap(r => columns.flatMap(c => { const v = r.values[c.columnName]; return v === null ? [] : [cell(tableId, r.id, c.id, v)]; })));
  await tx.insert(tasks).values(sample.flatMap(r => Array.from({ length: Math.min(r.state + 1, 4) }, (_, j) => {
    const stage = j + 1, completed = j < r.state;
    const createdAt = stage === 1 ? r.reported : stage >= 3 && r.visit ? new Date(Math.min(r.visit.getTime(), Date.now())) : new Date(r.reported.getTime() + 3600000);
    return { rowId: r.id, projectId, tableId, workflowId: workflowIds[stage], assignedTo: adminId, assignedTeamId: teamIds[stages[stage].team], stageNumber: stage + 1,
      title: `${stages[stage].name}: ${r.values.Ticket} - ${r.values.Customer}`, status: completed ? 'completed' : r.values.Ticket === 'CV-2407' ? 'in_progress' : 'pending',
      priority: String(r.values.Priority).toLowerCase() === 'normal' ? 'normal' : String(r.values.Priority).toLowerCase(),
      dueDate: stage === 3 ? r.visit : new Date(createdAt.getTime() + 86400000), createdBy: adminId, createdAt, updatedAt: createdAt,
      completedAt: completed ? createdAt : null, startedAt: completed || r.values.Ticket === 'CV-2407' ? createdAt : null,
      taskNotes: !completed && r.values.Ticket === 'CV-2407' ? 'Customer called: please confirm a revised arrival time. Original visit is overdue.' : null,
      displayData: { Ticket: r.values.Ticket, Customer: r.values.Customer, Service: r.values.Service, Priority: r.values.Priority },
      completionData: completed ? Object.fromEntries(stages[stage].fields.map(f => [f.columnId, r.values[f.columnName]])) : null };
  })));

  const catalogDefinitions = ['Service', 'Category', 'Typical minutes', 'Call-out fee (USD)', 'Planning notes'];
  const catalogColumns = catalogDefinitions.map((name, order) => ({ id: randomUUID(), tableId: catalogId, columnName: name, displayName: name, dataType: order === 2 || order === 3 ? 'number' : 'text', order }));
  await tx.insert(tableColumns).values(catalogColumns);
  const catalogRows = services.map((service, i) => ({ id: randomUUID(), values: [service, ['Cooling', 'Cooling', 'Plumbing', 'Plumbing', 'Electrical', 'Appliances'][i], [90, 60, 60, 75, 60, 90][i], [85, 65, 75, 80, 85, 90][i], ['Diagnosis first; quote parts before replacement.', 'Filter/coil cleaning and performance checks.', 'Ask customer to isolate water if actively leaking.', 'Confirm indoor or outdoor access.', 'Customer should isolate affected circuit if safe.', 'Ask for appliance model before the visit.'][i]] }));
  await tx.insert(tableRows).values(catalogRows.map((r, i) => ({ id: r.id, tableId: catalogId, sortKey: i + 1, createdBy: adminId, hasMeaningfulData: true, searchDocument: r.values.join(' ') })));
  await tx.insert(sheetCells).values(catalogRows.flatMap(r => r.values.map((v, i) => cell(catalogId, r.id, catalogColumns[i].id, v))));
  const assignments = { teamIds: [teamIds.Admins], memberIds: [adminId] };
  await tx.insert(charts).values([
    { projectId, tableId, name: 'Requests by status', chartType: 'pie', sortOrder: 0, config: { groupByColumnId: byName.Status, aggregation: 'count', valueColumnIds: [], innerRadius: 60, showLegend: true, assignments } },
    { projectId, tableId, name: 'Demand by service', chartType: 'bar', sortOrder: 1, config: { groupByColumnId: byName.Service, aggregation: 'count', valueColumnIds: [], showDataLabels: true, assignments } },
    { projectId, tableId, name: 'Daily requests', chartType: 'line', sortOrder: 2, config: { groupByColumnId: byName.Reported, dateGrouping: 'day', aggregation: 'count', valueColumnIds: [], assignments } },
    { projectId, tableId, name: 'Recorded job value (USD)', chartType: 'number', sortOrder: 3, config: { aggregation: 'sum', valueColumnIds: [byName['Final cost (USD)']], assignments } },
    { projectId, tableId, name: 'Customer rating / 5', chartType: 'number', sortOrder: 4, config: { aggregation: 'avg', valueColumnIds: [byName['Customer rating']], assignments } },
  ]);
  await tx.insert(instanceSetup).values([{ id: 'example-project' }, { id: 'example-service-v2' }]).onConflictDoNothing();
  return true;
}

export async function seedExampleProjectForAdmin(adminId: string, options: { replaceExistingDemo?: boolean } = {}): Promise<boolean> {
  return getDrizzleDB().transaction(tx => seedExampleProject(tx, adminId, options));
}
