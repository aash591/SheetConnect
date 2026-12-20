# Try the field-service demo

The **Clearview Field Service - Example** project runs a fictional home-repair business. Its 20 requests include new enquiries, upcoming and overdue visits, repairs awaiting confirmation, and resolved jobs with customer feedback.

## Walk through a request

1. Open **Actions > Request a Service Visit**, or visit `/forms/request-a-service-visit` without signing in. Enter the customer, address and problem. Choose **New** as the status. Selecting **Urgent** reveals the required safety/access question.
2. Open the assigned **Triage Request** task. Confirm the priority and choose **Needs scheduling** before submitting.
3. Complete **Schedule Visit** with a date and technician. Choose **Scheduled** to create the technician's task.
4. In **Complete Visit**, record the work and final cost. Choosing **Yes** for parts reveals a required parts-details question. Choose **Awaiting confirmation**.
5. In **Confirm Resolution**, record the customer's rating and feedback, then choose **Resolved**.

Each form updates the same request row. The intake creates a triage task; later status changes trigger the next assigned action. The **Submissions** tab shows the saved responses.

## Explore the existing work

- **Service Requests:** customer issues, priorities, visit dates, technician names, work notes, parts and costs. Start with CV-2407 for an overdue visit and follow-up note.
- **Service Catalog:** six repair services with typical durations, call-out fees and planning notes. This is a reference sheet; it does not calculate invoices.
- **Dashboard:** requests by status, demand by service, daily intake, recorded job value and average customer rating. Blank costs and ratings stay blank until the corresponding work is complete.
- **Teams:** Admins, Dispatch, Technicians and Customer Care. The initial admin belongs to all four so one person can try the full process. Named technicians in the sheet are fictional scheduling choices, not login accounts.
- **Task history:** 14 open tasks and 46 completed tasks illustrate the stages already completed for each request.

New installations receive this project automatically when the first admin is created. Sample dates are relative to that first seed and do not move on restart.

To add the new example to an older local workspace:

```bash
npx tsx scripts/seed-example.ts --replace-demo
```

This archives the recognized Northstar sample and disables its actions/charts, preserving its records. Other projects stay in place. Repeating the command does not duplicate the example.
