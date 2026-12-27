<div align="center">
  <img src="public/logo/sheetconnect.png" alt="SheetConnect logo" width="96" height="96">
  <h1>SheetConnect</h1>
  <hr>
  <p><strong>From sheets to workflows.</strong></p>
  <p>Organize data, collect responses, assign tasks, and track progress in one self-hosted workspace.</p>
  <p>
    <a href="docs/setup/README.md">Get started</a> ·
    <a href="docs/README.md#product-tour">Screenshot tour</a> ·
    <a href="docs/features/README.md">Features</a>
  </p>
  <img src="docs/assets/demo.webp" alt="SheetConnect demo showing spreadsheet editing, conditional fields, assigned tasks, form submission, submission history, and charts" width="960">
  <p><em>Sheet editing → conditional fields → assigned tasks → submissions → charts</em></p>
</div>

## From data to done

- **[Sheets](docs/features/README.md#projects-and-sheets):** organize and edit data with [11 column types](docs/features/README.md#column-data-types), formulas, formatting, validation, and Excel import/export.
- **[Actions](docs/features/README.md#actions-and-tasks):** build forms, trigger tasks from row or field changes, and assign work to people or teams.
- **[Conditions](docs/features/README.md#conditional-fields-and-task-triggers):** show form fields based on answers and create tasks when values match a rule.
- **[Charts](docs/features/README.md#charts):** turn your data into bar, line, donut, number, and pivot views.
- **[Teams](docs/features/README.md#teams-and-permissions):** control project access and give each person the forms, tasks, and charts they need.
- **[Public forms](docs/how-to/README.md#share-a-public-form):** collect responses through a shareable link, without requiring a login.
- **[Excel export](docs/features/README.md#excel-export):** download spreadsheets and task reports as Excel files for sharing and reporting.

## Why SheetConnect?

I tried Airtable and NocoDB while developing this idea. I wanted **Excel-style editing for the people managing data, and focused forms and assigned tasks for the people doing the work**, on my own server.

For example: **New order → Review → Fulfilment → Completed.** Each stage opens a form for the assigned person, updates the same order, and can trigger the next task. Staff work from their task queue while managers work from the sheet and charts.

| What matters | SheetConnect | Airtable | NocoDB |
| --- | --- | --- | --- |
| **Spreadsheet calculations** | Formulas in individual cells, ranges such as `SUM(F2:F20)`, and cell formatting through Univer | Formula fields apply to records; cross-record calculations use linked records and lookups | Computed formula fields reference named fields and linked records |
| **Staff-facing workflow** | Actions define the form, trigger, and assignees; task queues and submission history are built in | Configure record-review pages, current-user filters, and automations | Build record-review, form, and detail pages with apps and workflows |
| **Stage handoffs** | Submitting a task form can change a status and trigger the next assigned action on that row | Assemble the handoff with record updates, automations, and interface actions | Assemble the handoff with record-change workflows and app pages |
| **Self-hosted access controls** | Project teams, sheet protection, and action/chart assignments in this app | Managed cloud service | Community includes roles; Business adds teams and table/field permissions |

The main gap SheetConnect addresses is **a cell-based spreadsheet and an assigned-form workflow packaged together**. Airtable and NocoDB can build review workflows too; SheetConnect supplies this particular workflow directly instead of asking you to design its task screens. You manage its hosting and maintenance.

Sources checked December 17, 2026: [Airtable formulas](https://support.airtable.com/articles/8772429326-getting-started-with-the-airtable-formula-field), [record updates and interfaces](https://support.airtable.com/articles/3684762465-Updating-records-using-a-form-in-Airtable), [NocoDB formulas](https://nocodb.com/docs/product/tables/fields/field-types/formula/formula), [review/form apps](https://product-feed.nocodb.com/docs/classic-apps), and [self-hosted feature tiers](https://nocodb.com/pricing).

## Built with

**[Next.js 16](https://nextjs.org/) · [React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Univer](https://univer.ai/) · [PostgreSQL](https://www.postgresql.org/) · [Drizzle ORM](https://orm.drizzle.team/) · [Recharts](https://recharts.github.io/) · [Tailwind CSS](https://tailwindcss.com/)**

One application for the UI and API, with JWT sessions, optional Google sign-in, and local or Supabase file storage. Docker Compose includes PostgreSQL, automatic migrations, and first-admin setup in your browser.

## Explore

| Guide | What's inside |
| --- | --- |
| [Setup guide](docs/setup/README.md) | Docker Compose, environment, development, builds, and your domain |
| [How-to guide](docs/how-to/README.md) | Create a project, build forms, and assign tasks |
| [Features](docs/features/README.md) | What SheetConnect can do and how the pieces fit together |
| [Architecture](docs/architecture/README.md) | Code layout, data model, and request flows |
| [Product tour](docs/README.md) | Login, spreadsheets, action configuration, and more screenshots |

The animated tour uses fictional Northstar Sales data and includes a real submission in the local demo.
