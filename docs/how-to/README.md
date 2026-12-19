# How-to guide

[All docs](../README.md) · [Setup](../setup/README.md) · [Features](../features/README.md) · [Architecture](../architecture/README.md)

Start with the [setup guide](../setup/README.md) if the app is not running yet. This guide builds a simple order workflow: **Capture New Order → Review Pending Orders → Confirm Fulfilment**.

## Create a project and sheet

1. Sign in, open **Workflows**, and create a project such as Northstar Sales.
2. Open the project and create an empty sheet named Sales Orders in **Data Sheet**.
3. Leave its columns for the form builder to create in the next step.

The project automatically gets an Admins team containing its owner.

## Create a manual form

Build the form like a Google Form: **each question you add creates a column in the selected sheet**.

1. Open **Actions → Create Action** and choose **Form**.
2. Select Sales Orders as the destination sheet and name the action Capture New Order.
3. Click **Add field**. Enter the question/column name, select its type, and configure its settings. Repeat for the fields below.
4. Mark the questions that must be answered as **Required**. Reorder them as needed.
5. Under **Settings**, choose the manual / no-trigger option.
6. Under **Permissions**, assign yourself or a team, then save.

| Question | Type | Example setup |
| --- | --- | --- |
| Order | Text | An identifier such as NS-1001 |
| Customer | Text | Customer name |
| Product | Single Select | Workspace Pro, Team Essentials, Analytics Plus |
| Units | Number | Minimum 1 |
| Revenue | Number | Minimum 0; comma separators on |
| Status | Single Select | Pending, Processing, Completed |
| Follow-up Date | Date & Time | Choose a date display pattern |
| Invoice | Attachment | Documents; set a suitable size limit |

![Column type selector in the form builder](../screenshots/column-types.png)

You do not need to create these columns separately in the spreadsheet. **Use existing column** is available when another form should reuse a column already in the sheet. Changing a shared column's type or settings affects the other forms that use it.

## Choose and configure column types

Expand a question and use **Field type** beside its name. Open **More settings** for validation and display options; some types show their settings directly. The [type reference](../features/README.md#column-data-types) lists all 11 choices.

![Number settings for range limits and comma separators](../screenshots/column-number-settings.png)

**Label on this form** changes the question label without renaming its sheet column. Changing a column's type does not convert its existing values.

## Submit the first response

1. Open **Dashboard → Tasks View**.
2. Find Capture New Order and select **Open form**.
3. Fill in the questions and choose **Submit response**.
4. Open **Submissions** to view the saved entry. Open **Data Sheet** to see its row in Sales Orders.

![Completed form with the Submit response button](../screenshots/form-submission.png)

![Saved entries in the Submissions tab](../screenshots/submissions-tab.png)

Further submissions add rows using the same columns. Editing a saved response depends on the action's response-editing permissions.

## Add users and teams

1. Create the user accounts under **Users**.
2. Open the project → **Teams** and create a team such as Reviewers.
3. Set the team's project, sheet, action, chart, and team-management permissions.
4. Add the relevant users.
5. Assign actions and charts to those users or teams in each action/chart's permissions or assignment settings.

Project permissions control access to tools. Assignments determine which forms, tasks, and charts appear on a person's dashboard.

## Show a form field conditionally

Example: show **Bulk order quote** only when **Units > 10**.

1. Edit the form and add a Number question named Bulk order quote, or give the Revenue field that form label.
2. Expand that question and turn on **Show only if**.
3. Choose Units → **Mathematical comparison → Greater than**, then enter `10`.
4. Choose **Done**, save, and preview the form.
5. Try Units = 5 and Units = 12. The quote question should appear only for 12.

![Conditional question using Units greater than 10](../screenshots/conditional-field.png)

For a choice field, you could show Delivery instructions when Delivery method equals Courier. Available operators depend on the source field's type.

## Turn a status change into a task

Create another action named Review Pending Orders and select the same Sales Orders sheet. Here, **Use existing column** lets you reuse Order, Customer, Revenue, and Status from the first form. Make reference fields read-only and keep response fields editable.

### Configure and check the trigger condition

In **Settings**, configure:

| Setting | Value |
| --- | --- |
| When should this run? | When a value changes |
| Watch this column | Status |
| Trigger condition | Equals specific value |
| Changes to value | Pending |

In **Permissions**, assign the Reviewers team and save. Change a test row's Status from Draft to Pending, then check an assignee's Tasks View for the review task.

![Task trigger watching Status for Pending](../screenshots/conditional-task-trigger.png)

For a high-value review, watch Revenue and use **Mathematical comparison → Greater than → 10000**. A change to 12000 matches; a change to 8000 does not. **Equals any of these** accepts several values, while **Any change** qualifies every update to the watched column.

Create a fulfilment action watching Status = Processing for the next stage. The action can reuse the same row and show a different set of questions. A configured on-submit column update can move the status between stages.

An optional due date can read Follow-up Date, with an offset and time of day. A date comparison runs on a watched-field change; it does not act as a scheduled timer. **Show only if** controls questions inside a form and does not create tasks.

## Share a public form

1. Select your manual form action in **Actions**.
2. Enable **Public Access** and copy the displayed **Public Form URL**.
3. Open it while signed out, submit a test response, and check the sheet.
4. Disable Public Access when you want to stop submissions.

The link uses the action's name: Customer Enquiry becomes `/forms/customer-enquiry`. Use a distinct name across the app; renaming it changes the URL.

## Build and assign a chart

1. Open **Charts → Create Chart** and choose a chart type.
2. Select the sheet containing your form responses.
3. For revenue by product, choose Product, Sum, and Revenue.
4. Adjust its appearance, assign users or teams, and save.
5. Open **Dashboard → Overview** as an assignee.

![Saved chart built from sheet data](../screenshots/regional-revenue.png)

Use a date column and month grouping for a monthly series, or row/column dimensions for a pivot.

## Work from the dashboard

Use the project selector to narrow the dashboard. **Overview** contains assigned charts; **Tasks View** contains manual forms and assigned tasks; **Submissions** contains your saved responses.

![Tasks grouped by action on the dashboard](../screenshots/dashboard-tasks.png)

## Export or copy a project

Use the project export control for a SheetConnect ZIP containing your chosen structure, data, charts, teams, and attachments. Import that ZIP through the project creation flow. Review the resulting assignments before sharing it.

For Excel files, use the spreadsheet export control or **Dashboard → Tasks View → Export Excel** for task reports.

## Common questions

| Symptom | Check |
| --- | --- |
| No columns in a new sheet | Create questions with Add field in a form action |
| A chart is missing from Overview | Its active state and user/team assignments |
| A form is missing from Tasks View | Its assignments and manual trigger setting |
| A triggered task is missing | The watched column, matching value, active action, and assignees |
| A teammate cannot open a project section | Their team's permissions |
| A public form is unavailable | Its active state, Public Access setting, and name-derived URL |
