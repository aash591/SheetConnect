# SheetConnect docs

SheetConnect connects spreadsheet data, forms, tasks, and charts in a project workspace.

| Guide | Start here when you want to… |
| --- | --- |
| [Setup guide](setup/README.md) | Docker Compose, environment, development, builds, and your domain |
| [Try the demo](demo.md) | Walk a service request from public intake to customer resolution |
| [How-to guide](how-to/README.md) | Create a project, build forms that create columns, and assign work |
| [Features](features/README.md) | Column types, conditions, teams, charts, public forms, and exports |
| [Architecture](architecture/README.md) | Stack, data flow, caching, batching, and performance optimizations |

## Product tour

These earlier screenshots use the Northstar Sales demo with fictional orders, five charts, and three actions assigned to Alex Morgan. The [live animated recording](assets/demo.webp) shows cursor movements, opening menus, typing, form submission, saved responses, and chart transitions.

### Sign in

Access the workspace with email and password or the optional Google sign-in.

![SheetConnect sign-in page](screenshots/login.png)

### Dashboard overview

See assigned charts together, including revenue totals, order status, and regional performance.

![Assigned sales charts on the admin dashboard](screenshots/dashboard-overview.png)

### Assigned tasks

Open the new-order form or work through review and fulfilment tasks grouped by action.

![New-order form and 17 assigned review and fulfilment tasks](screenshots/dashboard-tasks.png)

### Submit a form

Enter a fictional order in Capture New Order, then submit the response to its connected sheet.

![Completed order form ready to submit](screenshots/form-submission.png)

![Successful submission confirmation](screenshots/submission-success.png)

### Find your submissions

The saved order appears in **Submissions** with View and Edit actions. Editing depends on the action's response-editing permissions.

![Submissions tab showing the newly submitted NS-DEMO-1073 order](screenshots/submissions-tab.png)

![Saved order opened from the Submissions tab](screenshots/submission-detail.png)

### Spreadsheet workspace

Manage the underlying orders in an editable spreadsheet with typed columns.

![Sales Orders spreadsheet](screenshots/sales-sheet.png)

### Column types and validation

Pick a field type in the form builder, then configure its validation and display settings. See the [type reference](features/README.md#column-data-types) and [setup steps](how-to/README.md#choose-and-configure-column-types).

![Field type selector with text, numeric, date, tracking, attachment, and choice types](screenshots/column-types.png)

![Number column range and formatting settings](screenshots/column-number-settings.png)

### Action configuration

Connect a form to its sheet, choose a trigger, and assign it to the people responsible.

![Review Pending Orders action assigned to Alex Morgan](screenshots/project-actions.png)

### Conditional fields and tasks

Show questions only when another answer matches a rule, and create assigned tasks when a watched sheet value changes. Follow the [conditional field example](how-to/README.md#show-a-form-field-conditionally) or [task trigger setup](how-to/README.md#configure-and-check-the-trigger-condition).

![Conditional form field using a numeric comparison](screenshots/conditional-field.png)

![Task trigger matching Status to Pending](screenshots/conditional-task-trigger.png)

### Charts and breakdowns

Compare regional revenue and inspect the values behind the visualization.

![Revenue by Region chart and underlying breakdown](screenshots/regional-revenue.png)

Use a donut chart to show how orders are distributed across statuses.

![Order Status donut chart](screenshots/order-status.png)

[Back to project overview](../README.md)
