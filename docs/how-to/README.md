# How-to guide

[All docs](../README.md) · [Features](../features/README.md) · [Architecture](../architecture/README.md)

## Run SheetConnect locally

Use Node.js 20.9 or later, npm, and PostgreSQL. Run commands from the project root.

```sh
npm ci
```

Create `.env.local` using your own database details:

```dotenv
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=your-database-password
DB_NAME=sheetconnect
DB_SSL=false

PROJECT_ENVIRONMENT=DEVELOPMENT
DB_SCHEMA_NAME_DEV=public
DB_SCHEMA_NAME_PROD=public

NEXT_PUBLIC_APP_URL=http://localhost:3000
JWT_SECRET=replace-with-generated-secret
JWT_EXPIRES_IN=1d
STORAGE_PROVIDER=local
```

Run `npm run generate-jwt-secret` and put the generated value in `JWT_SECRET`. It must be at least 64 characters long. [env.example](../../env.example) lists additional options; replace its connection details and credentials with your own.

Apply migrations, create the first user, and start the app:

```sh
npx tsx scripts/run-migrations.ts
npm run create-admin
npm run dev
```

Choose `super_admin` for the first user. Open [localhost:3000](http://localhost:3000) and sign in.

<details>
<summary>View screenshot: Sign in to SheetConnect using email and password or Google</summary>

<a href="../screenshots/login.png"><img src="../screenshots/login.png" alt="Sign in to SheetConnect using email and password or Google" width="640"></a>

</details>

For a production Node.js run, use `npm run build` followed by `npm start`. The [Dockerfile](../../Dockerfile) builds a standalone server; [Docker Compose](../../docker-compose.yml) uses a prebuilt image, `.env.local`, port 3000, and a persistent uploads directory. Provide PostgreSQL separately.

## Create a project and sheet

1. Open **Workflows** and create a project with a clear name and description.
2. Open the project and its **Data Sheet** area.
3. Add a sheet and define its columns. Choose the data types and configure validation or choices where needed.
4. Enter, paste, or import data. Use the spreadsheet toolbar for formatting and formulas.

For an order workflow, start with Order, Customer, Region, Product, Revenue, Units, and Status. Add a date column if tasks need due dates or charts need date grouping.

<details>
<summary>View screenshot: Example Sales Orders sheet with customer, region, revenue, and status columns</summary>

<a href="../screenshots/sales-sheet.png"><img src="../screenshots/sales-sheet.png" alt="Example Sales Orders sheet with customer, region, revenue, and status columns" width="640"></a>

</details>

## Choose and configure column types

The [column type reference](../features/README.md#column-data-types) lists all 11 types and their settings. To configure a column through the form builder:

1. Open your project → **Actions**, then create a form action or select one and choose **Edit Action**.
2. On **Fields**, select the source sheet. Use **Add field** to add a field, or expand an existing field such as Revenue.
3. Open **Field type** beside the column name. Pick a type; scroll the menu for the remaining options.
4. Expand **More settings** to configure that type. Some types show their settings directly.
5. Set the form's label, required setting, and visibility rule as needed, then save your changes.

<details>
<summary>View screenshot: Open Field type menu in the Capture New Order form builder</summary>

<a href="../screenshots/column-types.png"><img src="../screenshots/column-types.png" alt="Open Field type menu in the Capture New Order form builder" width="640"></a>

</details>

For Revenue, choose **Number**. Set a minimum of `0` if negative amounts should be rejected by the form, leave the maximum empty if there is no upper bound, and enable comma separators for readability.

<details>
<summary>View screenshot: Number type's More settings panel with range and formatting options</summary>

<a href="../screenshots/column-number-settings.png"><img src="../screenshots/column-number-settings.png" alt="Number type's More settings panel with range and formatting options" width="640"></a>

</details>

### Pick types for an order workflow

| Column | Suggested type | Setup |
| --- | --- | --- |
| Order | Text | Keep identifiers such as `NS-1001` as text |
| Customer | Text | Add a character or word limit if needed |
| Revenue | Number | Minimum `0`; comma separators on |
| Units | Number | Minimum `1` |
| Status | Single Select | Add Pending, Processing, and Completed |
| Tags | Multi Select | Add reusable tags or source choices from another sheet column |
| Order Date | Date & Time | Choose a date pattern for chart grouping |
| Follow-up Date | Date & Time | Use as an action's due-date source |
| Contact Email | Email | Restrict domains only when the workflow requires it |
| Website | URL | Require HTTPS if appropriate |
| Invoice | Attachment | Choose Documents and a suitable maximum file size |
| Created / Last Updated | Created At / Updated At | Select the timestamp display format |
| Created By / Updated By | Who Did | Select which person to track |

For choices maintained in another sheet, choose a table-backed option source and its sheet/column rather than typing the options manually. This supplies choice values; it is not a separate Relation type in the selector.

**Column changes affect the shared sheet and its connected forms.** A custom form label changes only that form's presentation. Changing the type does not convert existing values, so review existing data and dependent charts/actions before changing an established column.

## Add users and teams

1. Use **Users** to create the accounts you need. A super admin can manage users; `npm run create-admin` also creates users or changes an existing account's role.
2. Open your project → **Teams** and create a team such as Sales or Operations.
3. Set the team's permissions for sheets, actions, charts, projects, and team management.
4. Add the relevant users to the team.

Use the automatically created Admins team for people who need full project access. Global account roles and project team roles are separate settings.

## Create a manual form

1. Open the project → **Actions** → **Create Action**.
2. Choose a form action, name it, and select its sheet.
3. Add fields from the sheet. Set labels, required fields, and any visibility rules.
4. In settings, select the manual / no-trigger option.
5. Assign the action to users or teams, then save it.
6. Sign in as an assignee and open **Dashboard → Tasks View**. The form appears with an **Open form** button.

Manual form fields must be editable. Configure the sheet's column settings when you need to change data types or choices.

## Show a form field conditionally

Example: show **Bulk order quote** only for orders with more than 10 units.

1. Edit the form action and open **Fields**. Include an editable Number field named Units and another numeric field for the quote.
2. Expand the quote field. You can use the demo's Revenue column and set **Label on this form** to Bulk order quote.
3. Turn on **Show only if**. Choose **Units** as the source field.
4. Choose **Mathematical comparison**, **Greater than**, and enter `10`.
5. Click **Done**, then save the action. Open **Preview** or the form and try Units = `5`, then `12`: the quote question should appear only for `12`.

<details>
<summary>View screenshot: Show only if rule using Units greater than 10 for the Bulk order quote field</summary>

<a href="../screenshots/conditional-field.png"><img src="../screenshots/conditional-field.png" alt="Show only if rule using Units greater than 10 for the Bulk order quote field" width="640"></a>

</details>

Other useful rules include showing Delivery instructions when Delivery method equals Courier, or showing a follow-up question when Contact Email **Has any answer**. Add those source/target fields to your form before creating their rules. Operators vary by the source column's type.

## Turn a status change into a task

1. Create another form action on the same sheet, such as **Review Pending Orders**.
2. Add the information reviewers need. Make reference fields read-only and leave the response fields editable.
3. Select the field-change trigger, choose Status, and configure a condition such as equals Pending.
4. Assign the action to its reviewers and save.
5. Change an order's Status to Pending. Check the assignee's **Tasks View** for the task.

For a follow-up stage, create a second action that watches Status = Processing. A configured on-submit column update can move the row to that stage.

An optional due-date setting uses a date column, an offset, and a time of day. The task is available as soon as it is created, even if its due date is later.

The demo review action uses the Sales Orders sheet and is assigned to Alex Morgan:

<details>
<summary>View screenshot: Review Pending Orders configuration showing the source sheet, field-change trigger, and assigned user</summary>

<a href="../screenshots/project-actions.png"><img src="../screenshots/project-actions.png" alt="Review Pending Orders configuration showing the source sheet, field-change trigger, and assigned user" width="640"></a>

</details>

### Configure and check the trigger condition

In **Edit Action → Settings**, set:

| Setting | Example value |
| --- | --- |
| When should this run? | When a value changes |
| Watch this column | Status |
| Trigger condition | Equals specific value |
| Changes to value | Pending |

Open **Permissions** and assign the reviewers, then save. Change a test row's Status from Draft to Pending and check an assignee's **Tasks View**. Use a fresh test row to distinguish a new task from an existing task for that row and action.

<details>
<summary>View screenshot: Conditional task trigger configuration for Status becoming Pending</summary>

<a href="../screenshots/conditional-task-trigger.png"><img src="../screenshots/conditional-task-trigger.png" alt="Conditional task trigger configuration for Status becoming Pending" width="640"></a>

</details>

For a high-value review action, watch Revenue and choose **Mathematical comparison → Greater than → 10000**. A change to `12000` matches; a change to `8000` does not. For several accepted statuses, use **Equals any of these** and provide the accepted values. Use **Any change** when every update to the watched column should qualify.

These are event-based checks on the watched column. A date becoming older than today does not create a task by itself; configure due dates separately. **Show only if** rules affect form questions and do not replace the action's task trigger.

## Share a public form

1. Create a manual form action and save it.
2. Select the action in the **Actions** sidebar.
3. Turn on **Public Access** and copy the displayed **Public Form URL**.
4. Open the URL in a signed-out browser and submit a sample response.
5. Check the connected sheet for the new row. Turn off Public Access when you want to stop accepting responses.

Use a distinct action name across the app. URLs come from the name: **Customer Enquiry** becomes `/forms/customer-enquiry`. Renaming it changes the link. The Public Access control appears for manual form actions.

## Build and assign a chart

1. Open the project → **Charts** → **Create Chart**.
2. Select a chart type and source sheet.
3. Choose the grouping column and aggregation. For revenue by region, use Region, Sum, and Revenue.
4. Adjust the chart style and assign it to users or teams.
5. Save and check **Dashboard → Overview** as an assignee.

For a monthly series, use a date column and month grouping. For a pivot, select row and column dimensions and a value aggregation.

<details>
<summary>View screenshot: Saved Revenue by Region chart with Sum aggregation and its data breakdown</summary>

<a href="../screenshots/regional-revenue.png"><img src="../screenshots/regional-revenue.png" alt="Saved Revenue by Region chart with Sum aggregation and its data breakdown" width="640"></a>

</details>

## Work from the dashboard

Use the project selector to narrow the view. **Overview** shows assigned charts. **Tasks View** groups tasks by action and includes manual forms, search, sorting, and Excel export. Open a task, complete its form, and submit it. **Submissions** shows your submitted entries.

<details>
<summary>View screenshot: Overview dashboard displaying the demo admin's assigned charts</summary>

<a href="../screenshots/dashboard-overview.png"><img src="../screenshots/dashboard-overview.png" alt="Overview dashboard displaying the demo admin's assigned charts" width="640"></a>

</details>

The demo's **Tasks View** includes the new-order form and separate task groups for review and fulfilment:

<details>
<summary>View screenshot: Tasks View with the Capture New Order form and 17 assigned tasks</summary>

<a href="../screenshots/dashboard-tasks.png"><img src="../screenshots/dashboard-tasks.png" alt="Tasks View with the Capture New Order form and 17 assigned tasks" width="640"></a>

</details>

## Export or copy a project

Use the project's export control to choose which content to include in its ZIP archive. The options cover sheet structure, actions, teams, charts, row data, and attachments. Use the project creation/import flow to import a SheetConnect ZIP. Review assignments and access in the resulting project before using it with your team.

## Common questions

| Symptom | What to check |
| --- | --- |
| A chart is visible in a project but missing from the dashboard | Its active state and user/team assignments |
| An action is missing from Tasks View | Its assignments; manual forms appear directly, while triggered actions need matching rows/events |
| A teammate cannot open a project section | Their project team membership and that team's permissions |
| A public form is unavailable | The action is active, is a form, has Public Access enabled, and still has the expected name |
| A task has no due date | Its action has a configured source date column and the row contains a usable date |
| Sign-in cannot find the new account | The app, migrations, and user creation script are using the same database and schema |

## Maintenance commands

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check application source with ESLint |
| `npm run db:generate` | Generate SQL migrations after schema changes |
| `npx tsx scripts/run-migrations.ts` | Apply the project's migration runner |
| `npm run db:studio` | Browse the database |
| `npm run create-admin` | Create an account or change its role |

Review generated migrations before applying them to an existing deployment.
