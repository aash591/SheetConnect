# Features

[All docs](../README.md) · [How-to guide](../how-to/README.md) · [Architecture](../architecture/README.md)

## Projects and sheets

A project groups related sheets, actions, charts, and teams. Each sheet has column definitions and editable rows, with a Univer spreadsheet editor for formulas, formatting, filters, sorting, find and replace, and data validation.

Columns support text, numbers, dates, email, URLs, single and multiple choices, attachments, and tracking fields such as created time, updated time, and who made a change. Column settings supply validation and choices to connected forms.

Sheet protection adds controls over cells and ranges. Spreadsheet import and export help move data into and out of a project.

<details>
<summary>View screenshot: Sales Orders sheet</summary>

<a href="../screenshots/sales-sheet.png"><img src="../screenshots/sales-sheet.png" alt="Sales Orders sheet" width="640"></a>

</details>

## Column data types

Choose from 11 column types. The type determines how a connected form displays the field; its settings supply validation, choices, or automatic tracking behavior.

| Type | Use it for | Available settings |
| --- | --- | --- |
| **Text** | Names, references, and descriptions | Minimum/maximum characters and words |
| **Number** | Revenue, quantities, and other numeric values | Minimum/maximum value and comma separators |
| **Date & Time** | Order dates, appointments, and task due dates | Date/time display patterns, custom formats, year range, and time range |
| **Created At** | Tracking when an entry was created | Creation timestamp display format |
| **Updated At** | Tracking when an entry was last changed | Modification timestamp display format |
| **Who Did** | Tracking the person responsible | Created By or Updated By |
| **Attachment** | Files, images, and supporting documents | File categories or extensions, maximum size, and optional image compression |
| **Single Select** | One status, region, or category | Manual options or options from a sheet column; dropdown or radio presentation |
| **Multi Select** | Several tags, interests, or categories | Manual options or options from a sheet column; searchable selection or list presentation |
| **Email** | Contact email addresses | Allowed and excluded domains |
| **URL** | Website or document links | Allowed/excluded domains and an HTTPS requirement |

<details>
<summary>View screenshot: Column type selector in the action editor; scroll the menu to see more types</summary>

<a href="../screenshots/column-types.png"><img src="../screenshots/column-types.png" alt="Column type selector in the action editor; scroll the menu to see more types" width="640"></a>

</details>

Expand **More settings** to configure the selected type. For Number, this exposes the allowed range and comma formatting:

<details>
<summary>View screenshot: Number column settings showing minimum, maximum, and comma separator controls</summary>

<a href="../screenshots/column-number-settings.png"><img src="../screenshots/column-number-settings.png" alt="Number column settings showing minimum, maximum, and comma separator controls" width="640"></a>

</details>

Column names, types, and settings belong to the shared sheet. A form can give a field its own label, required setting, read-only mode, and visibility rule. Formula calculations are entered in spreadsheet cells rather than selected as a separate column type.

Changing a column's type does not convert existing values. Use numeric columns for chart sums/averages, date columns for date grouping and task due dates, and choice columns when you want consistent categories. Who Did fields are excluded from public forms.

## Teams and permissions

Teams belong to a project. A new project automatically gets an **Admins** team. Other teams can represent groups such as Sales, Operations, or Reviewers.

| Access level | Purpose |
| --- | --- |
| Super admin | Full access across projects and user management |
| Project owner | Full access to their project |
| Other project users | Access determined by project team membership and permissions |

Team permissions cover projects, sheets, charts, actions, and team management. Membership in multiple teams combines the permissions those teams grant. Team members can have a lead or member role.

**Permissions and assignments serve different purposes.** Permissions control access to project tools. Assigning an action or chart to a person or team makes it available on their dashboard. Merely creating a chart does not put it on everyone's dashboard.

## Actions and tasks

An action connects a form or in-app notification to a trigger and its assigned users or teams.

| Trigger | Behavior |
| --- | --- |
| Manual / no trigger | A form users can open when needed |
| Row created | Creates assigned tasks when a row is added |
| Field changed | Creates tasks when the watched field meets the configured condition |

Form actions use fields from a sheet. Fields can have custom labels, required settings, conditional visibility, and editable or read-only modes. Manual forms require editable fields. Optional settings allow editing after submission and team member editing.

Tasks link an action, row, and assignee. They track status, priority, notes, and lifecycle dates. An optional due date comes from a date column, with an offset and time of day. Submitting a form can update a configured column to move a row into the next workflow step.

In-app notifications are available as an action type. The editor lists push, email, and SMS channels as unavailable.

The demo connects three actions:

1. **Capture New Order** — manually enter an order.
2. **Review Pending Orders** — review rows whose status becomes Pending; submission changes the status to Processing.
3. **Confirm Order Fulfilment** — review Processing rows; submission changes the status to Completed.

<details>
<summary>View screenshot: Action configuration</summary>

<a href="../screenshots/project-actions.png"><img src="../screenshots/project-actions.png" alt="Action configuration" width="640"></a>

</details>

## Conditional fields and task triggers

Conditions control two different things:

| Rule | Evaluates | Result | Example |
| --- | --- | --- | --- |
| **Field visibility — Show only if** | Another field's current answer in the same form | Shows or hides a question as the user fills in the form | Show Bulk order quote only when Units is greater than `10` |
| **Task trigger — When a value changes** | An update to a watched sheet column | Creates or refreshes tasks for the action's assigned users | When Status becomes `Pending`, create a Review Pending Orders task |

### Conditional form fields

Each editable form field can have a **Show only if** rule referencing another editable field in that form. Supported comparisons depend on the source type: equals/not equals, matches any/none of a list, numeric comparisons, date before/after comparisons, and empty/answered checks. A rule references one source field; the editor prevents circular dependencies.

**Example:** label the Revenue form field **Bulk order quote**, then show it only when **Units > 10**. At 5 units it stays hidden; at 12 units it appears. The shared sheet column keeps its Revenue name. In the form UI, hidden questions are excluded from the current visible-field validation and submission path.

<details>
<summary>View screenshot: Conditional field rule: show Bulk order quote when Units is greater than 10</summary>

<a href="../screenshots/conditional-field.png"><img src="../screenshots/conditional-field.png" alt="Conditional field rule: show Bulk order quote when Units is greater than 10" width="640"></a>

</details>

### Conditional task creation

An action can watch one column and run when its new value matches a condition. Supported choices include equality, inequality, a list of matching/excluded values, numeric/date comparisons where applicable, and **Any change**. The action's assignments determine who receives the task.

**Example:** watch **Status**, choose **Equals specific value**, and enter `Pending`. Changing an order from Draft to Pending creates a review task. Changing it to Completed does not match that review trigger. A separate action watching Processing can handle fulfilment on the same order.

<details>
<summary>View screenshot: Review Pending Orders trigger watching Status for the value Pending</summary>

<a href="../screenshots/conditional-task-trigger.png"><img src="../screenshots/conditional-task-trigger.png" alt="Review Pending Orders trigger watching Status for the value Pending" width="640"></a>

</details>

A date condition evaluates when its watched value changes; it is not a scheduled timer. A task's optional due date is a separate setting. Field visibility changes the questions in a form; it does not create tasks.

## Charts

| Chart | Useful for |
| --- | --- |
| Bar | Comparing categories such as regions |
| Line or area | Showing a series such as monthly revenue |
| Pie or donut | Showing the share of each category |
| Number card | Displaying totals and other headline metrics |
| Pivot | Comparing row and column dimensions |

Chart configuration selects a source sheet, grouping columns, and aggregation. Supported aggregations include count, distinct count, sum, and average, depending on the chart. Date grouping supports day, week, month, quarter, and year. Number cards support multiple metrics; pivots support dimension filters and display options.

Assign charts to users or teams to show them in **Dashboard → Overview**. Deactivating a chart removes it from the active assigned charts list.

<details>
<summary>View screenshot: Revenue by Region bar chart with category totals and percentages</summary>

<a href="../screenshots/regional-revenue.png"><img src="../screenshots/regional-revenue.png" alt="Revenue by Region bar chart with category totals and percentages" width="640"></a>

</details>

<details>
<summary>View screenshot: Order Status donut chart showing completed, processing, and pending orders</summary>

<a href="../screenshots/order-status.png"><img src="../screenshots/order-status.png" alt="Order Status donut chart showing completed, processing, and pending orders" width="640"></a>

</details>

## Public forms

Manual form actions can enable **Public Access** so people can submit without signing in. Responses go into the connected sheet and can feed its workflow rules.

The shareable path is `/forms/<action-name-slug>`. For example, **Customer Enquiry** becomes `/forms/customer-enquiry`. The name is resolved across active actions, so use a distinct name; renaming an action changes its URL.

Public forms expose configured form fields rather than a spreadsheet editing interface. Identity tracking fields (`who_did`) are excluded. The submission path checks public access and field validation, and includes honeypot, timing, and rate-limit checks.

## Dashboard and submissions

- **Overview:** charts assigned to the signed-in user directly or through a team.
- **Tasks View:** manual forms and assigned tasks, with search, sorting, and Excel export.
- **Submissions:** the user's submitted entries, with editing behavior controlled by the action settings.

The project selector scopes the dashboard to a project or all available projects.

<details>
<summary>View screenshot: Dashboard overview combining assigned revenue and order-status charts</summary>

<a href="../screenshots/dashboard-overview.png"><img src="../screenshots/dashboard-overview.png" alt="Dashboard overview combining assigned revenue and order-status charts" width="640"></a>

</details>

<details>
<summary>View screenshot: Task dashboard with a manual form and tasks grouped by action</summary>

<a href="../screenshots/dashboard-tasks.png"><img src="../screenshots/dashboard-tasks.png" alt="Task dashboard with a manual form and tasks grouped by action" width="640"></a>

</details>

## Excel export

Download spreadsheet data as an `.xlsx` workbook or export task reports from **Dashboard → Tasks View → Export Excel**. Spreadsheet exports preserve supported cell formatting, column widths, and row heights. Task reports help share assigned work outside the app.

<details>
<summary>View screenshot: Tasks View with the Export Excel control above the assigned tasks</summary>

<a href="../screenshots/dashboard-tasks.png"><img src="../screenshots/dashboard-tasks.png" alt="Tasks View with the Export Excel control above the assigned tasks" width="640"></a>

</details>

## Files, transfers, and account tools

Attachments use either local storage or Supabase Storage. Project ZIP exports can include sheet structure, actions, teams, charts, data, and attachments; import recreates the selected project content. Project duplication is also available.

Accounts support email/password sign-in, optional Google sign-in, profile updates, password changes, and session management. The app includes a web manifest and service worker for installation; this does not provide full offline spreadsheet editing.

<details>
<summary>View screenshot: SheetConnect sign-in screen with email, password, and Google sign-in</summary>

<a href="../screenshots/login.png"><img src="../screenshots/login.png" alt="SheetConnect sign-in screen with email, password, and Google sign-in" width="640"></a>

</details>
