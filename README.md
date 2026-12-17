![SheetConnect — From sheets to workflows](docs/assets/banner.png)

# Turn spreadsheet data into work that moves.

SheetConnect brings sheets, forms, assigned tasks, and charts into one workspace. Collect information, route it to the right people, and track progress from the same data.

![SheetConnect dashboard showing revenue, order status, and sales charts](docs/screenshots/dashboard-overview.png)

## From data to done

- **Sheets:** organize and edit data with formulas, formatting, validation, and Excel import/export.
- **Actions:** build forms, trigger tasks from row or field changes, and assign work to people or teams.
- **Charts:** turn your data into bar, line, donut, number, and pivot views.
- **Teams:** control project access and give each person the forms, tasks, and charts they need.
- **Public forms:** collect responses through a shareable link, without requiring a login.
- **Excel export:** download spreadsheets and task reports as Excel files for sharing and reporting.

### Spreadsheet workspace

Edit your data in the Univer sheet interface, with familiar cells, formulas, and formatting tools.

![Univer spreadsheet interface showing the Sales Orders sheet](docs/screenshots/sales-sheet.png)

### Assigned work

![Assigned tasks grouped by workflow, alongside the new-order form](docs/screenshots/dashboard-tasks.png)

## Why SheetConnect?

SheetConnect grew out of trying Airtable and NocoDB and running into limits for this workflow. The goal: a self-hosted spreadsheet workspace where forms, assigned tasks, and charts work together around your data.

| | SheetConnect | Airtable | NocoDB |
| --- | --- | --- | --- |
| Main workspace | Univer spreadsheet + assigned-task inbox | Relational bases + Interface Designer | Database views + interfaces |
| Hosting | Your Node.js server and PostgreSQL | Managed cloud | Cloud or self-hosted |
| Entry-tier records | Capacity depends on your deployment | Free: 1,000 records per base | Cloud Free: 1,000 records; Community: unlimited records and seats |
| Workflows | Row/field triggers create assigned form tasks | Free: 100 automation runs per workspace/month | Cloud Free: 100 automation runs; Community: 2 workflows per base |

Both alternatives offer forms, automation, and interfaces; their availability and limits depend on the plan. NocoDB Community also allows two interfaces per workspace. SheetConnect's scope is narrower, with hosting and maintenance handled by you.

Checked December 17, 2026 against [Airtable's plan overview](https://support.airtable.com/articles/2277136852-airtable-plans-overview) and [NocoDB's Cloud and self-hosted plans](https://nocodb.com/pricing). Limits can change.

## Built with

**[Next.js 16](https://nextjs.org/) · [React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Univer](https://univer.ai/) · [PostgreSQL](https://www.postgresql.org/) · [Drizzle ORM](https://orm.drizzle.team/) · [Recharts](https://recharts.github.io/) · [Tailwind CSS](https://tailwindcss.com/)**

One application for the UI and API, with JWT sessions, optional Google sign-in, local or Supabase file storage, and Docker support.

## Explore

| Guide | What's inside |
| --- | --- |
| [Get started](docs/how-to/README.md) | Local setup, first project, teams, actions, and charts |
| [Features](docs/features/README.md) | What SheetConnect can do and how the pieces fit together |
| [Architecture](docs/architecture/README.md) | Code layout, data model, and request flows |
| [Product tour](docs/README.md) | Login, spreadsheets, action configuration, and more screenshots |

Screenshots show the Northstar Sales demo with 72 fictional orders, five charts, and three assigned actions.
