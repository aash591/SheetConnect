<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo/dark.png">
  <img src="public/logo/light.png" alt="SheetConnect" width="325">
</picture>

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
