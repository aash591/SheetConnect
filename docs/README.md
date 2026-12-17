# SheetConnect docs

SheetConnect connects spreadsheet data, forms, tasks, and charts in a project workspace.

| Guide | Start here when you want to… |
| --- | --- |
| [Features](features/README.md) | Understand sheets, teams, actions, charts, and public forms |
| [How-to guide](how-to/README.md) | Set up the app and build your first workflow |
| [Architecture](architecture/README.md) | Understand the code, database, and request flow |

## Product tour

Expand a screenshot to inspect it; click the image for the full-size view.

These screenshots use the Northstar Sales demo with fictional orders, five charts, and three actions assigned to Alex Morgan. The [animated walkthrough](assets/demo.gif) also follows a new order through form submission and into the Submissions tab.

### Sign in

Access the workspace with email and password or the optional Google sign-in.

<details>
<summary>View screenshot: SheetConnect sign-in page</summary>

<a href="screenshots/login.png"><img src="screenshots/login.png" alt="SheetConnect sign-in page" width="640"></a>

</details>

### Dashboard overview

See assigned charts together, including revenue totals, order status, and regional performance.

<details>
<summary>View screenshot: Assigned sales charts on the admin dashboard</summary>

<a href="screenshots/dashboard-overview.png"><img src="screenshots/dashboard-overview.png" alt="Assigned sales charts on the admin dashboard" width="640"></a>

</details>

### Assigned tasks

Open the new-order form or work through review and fulfilment tasks grouped by action.

<details>
<summary>View screenshot: New-order form and 17 assigned review and fulfilment tasks</summary>

<a href="screenshots/dashboard-tasks.png"><img src="screenshots/dashboard-tasks.png" alt="New-order form and 17 assigned review and fulfilment tasks" width="640"></a>

</details>

### Submit a form

Enter a fictional order in Capture New Order, then submit the response to its connected sheet.

<details>
<summary>View screenshot: Completed order form ready to submit</summary>

<a href="screenshots/form-submission.png"><img src="screenshots/form-submission.png" alt="Completed order form ready to submit" width="640"></a>

</details>

<details>
<summary>View screenshot: Successful submission confirmation</summary>

<a href="screenshots/submission-success.png"><img src="screenshots/submission-success.png" alt="Successful submission confirmation" width="640"></a>

</details>

### Find your submissions

The saved order appears in **Submissions** with View and Edit actions. Editing depends on the action's response-editing permissions.

<details>
<summary>View screenshot: Submissions tab showing the newly submitted NS-DEMO-1073 order</summary>

<a href="screenshots/submissions-tab.png"><img src="screenshots/submissions-tab.png" alt="Submissions tab showing the newly submitted NS-DEMO-1073 order" width="640"></a>

</details>

<details>
<summary>View screenshot: Saved order opened from the Submissions tab</summary>

<a href="screenshots/submission-detail.png"><img src="screenshots/submission-detail.png" alt="Saved order opened from the Submissions tab" width="640"></a>

</details>

### Spreadsheet workspace

Manage the underlying orders in an editable spreadsheet with typed columns.

<details>
<summary>View screenshot: Sales Orders spreadsheet</summary>

<a href="screenshots/sales-sheet.png"><img src="screenshots/sales-sheet.png" alt="Sales Orders spreadsheet" width="640"></a>

</details>

### Column types and validation

Pick a field type in the form builder, then configure its validation and display settings. See the [type reference](features/README.md#column-data-types) and [setup steps](how-to/README.md#choose-and-configure-column-types).

<details>
<summary>View screenshot: Field type selector with text, numeric, date, tracking, attachment, and choice types</summary>

<a href="screenshots/column-types.png"><img src="screenshots/column-types.png" alt="Field type selector with text, numeric, date, tracking, attachment, and choice types" width="640"></a>

</details>

<details>
<summary>View screenshot: Number column range and formatting settings</summary>

<a href="screenshots/column-number-settings.png"><img src="screenshots/column-number-settings.png" alt="Number column range and formatting settings" width="640"></a>

</details>

### Action configuration

Connect a form to its sheet, choose a trigger, and assign it to the people responsible.

<details>
<summary>View screenshot: Review Pending Orders action assigned to Alex Morgan</summary>

<a href="screenshots/project-actions.png"><img src="screenshots/project-actions.png" alt="Review Pending Orders action assigned to Alex Morgan" width="640"></a>

</details>

### Conditional fields and tasks

Show questions only when another answer matches a rule, and create assigned tasks when a watched sheet value changes. Follow the [conditional field example](how-to/README.md#show-a-form-field-conditionally) or [task trigger setup](how-to/README.md#configure-and-check-the-trigger-condition).

<details>
<summary>View screenshot: Conditional form field using a numeric comparison</summary>

<a href="screenshots/conditional-field.png"><img src="screenshots/conditional-field.png" alt="Conditional form field using a numeric comparison" width="640"></a>

</details>

<details>
<summary>View screenshot: Task trigger matching Status to Pending</summary>

<a href="screenshots/conditional-task-trigger.png"><img src="screenshots/conditional-task-trigger.png" alt="Task trigger matching Status to Pending" width="640"></a>

</details>

### Charts and breakdowns

Compare regional revenue and inspect the values behind the visualization.

<details>
<summary>View screenshot: Revenue by Region chart and underlying breakdown</summary>

<a href="screenshots/regional-revenue.png"><img src="screenshots/regional-revenue.png" alt="Revenue by Region chart and underlying breakdown" width="640"></a>

</details>

Use a donut chart to show how orders are distributed across statuses.

<details>
<summary>View screenshot: Order Status donut chart</summary>

<a href="screenshots/order-status.png"><img src="screenshots/order-status.png" alt="Order Status donut chart" width="640"></a>

</details>

[Back to project overview](../README.md)
