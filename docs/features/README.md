# Features

[All docs](../README.md) · [Setup](../setup/README.md) · [How-to guide](../how-to/README.md) · [Architecture](../architecture/README.md)

SheetConnect combines Univer's spreadsheet editor with forms, assigned tasks, and dashboards. A project holds the sheets, actions, charts, and teams for one workflow.

## Projects and sheets

Work in a familiar cell-based spreadsheet with formulas, formatting, sorting, filters, find and replace, and data validation. Sheet protection controls access to cells and ranges. Excel import/export moves data between the app and workbooks.

Forms provide a direct way to build the sheet's structure: **adding a question creates its column; submitting a response creates a row**. You can edit the same data in the sheet afterward.

![Spreadsheet workspace](../screenshots/sales-sheet.png)

## Column data types

The form builder offers 11 types. Each type supplies its answer control and settings to connected forms.

| Type | Purpose | Settings |
| --- | --- | --- |
| Text | Names, references, and descriptions | Minimum/maximum characters and words |
| Number | Quantities, prices, and amounts | Minimum/maximum value; comma separators |
| Date & Time | Dates, appointments, and follow-ups | Date/time patterns, custom formats, year/time ranges |
| Created At | Entry creation time | Timestamp display format |
| Updated At | Last modification time | Timestamp display format |
| Who Did | Person responsible for the entry | Created By or Updated By |
| Attachment | Documents, images, and other files | Allowed categories/extensions, size limit, optional image compression |
| Single Select | One status or category | Manual or sheet-backed options; dropdown/radio presentation |
| Multi Select | Multiple tags or choices | Manual or sheet-backed options; searchable/list presentation |
| Email | Contact addresses | Allowed and excluded domains |
| URL | Website or document links | Domain restrictions and optional HTTPS requirement |

![Column types in the form builder](../screenshots/column-types.png)

Column names, types, and settings are shared by the sheet and its forms. Form labels, required flags, read-only modes, and visibility rules belong to each action. Changing a column's type does not convert existing data. Spreadsheet formulas are entered into cells rather than selected as another column type.

## Actions and tasks

An action defines a form or in-app notification, its trigger, and the people or teams assigned to it.

| Trigger | Behavior |
| --- | --- |
| Manual / no trigger | Makes a form available to open when needed |
| When a new row is added | Creates tasks for the action's assignees when data arrives |
| When a value changes | Creates or refreshes assigned tasks when a watched column matches a condition |

Forms can show a different set of questions at each stage while updating the same row. Tasks track their assignee, workflow, status, priority, notes, and dates. A due date can come from a date column, with an offset and time of day. Response-editing settings control whether users can edit submissions later and whether assigned teammates can edit one another's responses.

The order example uses a manual Capture New Order form, a Pending-status review action, and a Processing-status fulfilment action. Configured on-submit column updates can move the order between stages.

In-app notifications are available. The notification editor lists email, SMS, and push channels as unavailable.

## Conditional fields and task triggers

| Condition | What it affects | Example |
| --- | --- | --- |
| Show only if | A question's visibility while answering a form | Show Bulk order quote only when Units > 10 |
| Field-change trigger | Creation of assigned tasks after a sheet value changes | When Status becomes Pending, create a review task |

### Conditional form fields

A question can depend on another editable field in the same form. Depending on the field type, rules support equality, inequality, matching/excluding several values, number comparisons, date before/after comparisons, and empty/answered checks. The editor prevents circular dependencies.

For Units = 5, a quote question conditioned on Units > 10 stays hidden. For Units = 12, it appears. The form UI excludes hidden questions from its current visible-field validation and submission path.

![Conditional field rule](../screenshots/conditional-field.png)

### Conditional task creation

An action watches one column. A change whose new value matches the configured condition creates or refreshes tasks for its assignees. A Revenue > 10000 rule qualifies a change to 12000, while a Status = Pending rule qualifies a change from Draft to Pending. Any change qualifies every update to the watched column.

Date conditions run when the watched value changes; they are not scheduled timers. Task due dates are separate from trigger conditions.

![Conditional task trigger](../screenshots/conditional-task-trigger.png)

## Teams and permissions

Each project has an Admins team created automatically for its owner. Additional teams organize people such as Sales, Reviewers, or Operations.

| Access level | Scope |
| --- | --- |
| Super admin | Full access across projects and user management |
| Project owner | Full access to their project |
| Other users | Project access through team membership and permissions |

Team permissions cover projects, sheets, actions, charts, and team management. Grants from multiple teams combine. Action and chart assignments separately determine what appears on a user's dashboard; project access alone does not assign all of its work.

## Charts

Build bar, line/area, pie/donut, number, and pivot views from sheet data. Aggregations include count, distinct count, sum, and average where supported. Date grouping supports day, week, month, quarter, and year. Number cards can show several metrics, and pivots can compare dimensions with filter controls.

Assign charts to people or teams to show them in Dashboard → Overview. Chart appearance and assignments are saved with the project.

![Revenue chart](../screenshots/regional-revenue.png)

## Public forms

Enable Public Access on a manual form action to accept responses without sign-in. Responses enter its connected sheet and can feed subsequent workflows. Who Did fields are excluded.

The URL comes from the action name: Customer Enquiry becomes `/forms/customer-enquiry`. Use a distinct name across the app; renaming the action changes its link. Deactivating the action or disabling Public Access stops access to the form.

## Dashboard and submissions

- **Overview:** charts assigned directly to the signed-in user or through their teams.
- **Tasks View:** available manual forms and assigned tasks, with search, sorting, and reporting.
- **Submissions:** saved responses with View and, when permitted, Edit actions.

The project selector filters the dashboard to one project or all available projects.

![Assigned tasks](../screenshots/dashboard-tasks.png)

## Excel export

Download sheet data as `.xlsx` workbooks or task reports through Tasks View → Export Excel. Spreadsheet export preserves supported cell formatting, column widths, and row heights.

## Files, transfers, and account tools

Store attachments locally or in Supabase Storage. Duplicate projects or transfer selected sheet structure, actions, teams, charts, data, and attachments using project ZIP export/import.

Accounts support email/password sign-in, optional Google sign-in for existing users, profiles, password changes, and session management. The manifest and service worker support app installation; most operations require the server and database.
