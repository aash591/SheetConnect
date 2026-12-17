# Architecture

[All docs](../README.md) · [Features](../features/README.md) · [How-to guide](../how-to/README.md)

SheetConnect is a Next.js application containing both the browser UI and server API. PostgreSQL stores project configuration and spreadsheet content. File attachments use a storage adapter for the local filesystem or Supabase.

```mermaid
flowchart TD
    Browser[Browser: React UI and Univer sheets] --> Pages[Next.js pages]
    Browser --> API[Next.js API routes]
    Public[Public forms] --> API
    API --> Access[Authentication and project permissions]
    Access --> Services[Sheet, form, workflow, chart and transfer services]
    Services --> DB[(PostgreSQL via Drizzle)]
    Services --> Storage[Storage adapter]
    Storage --> Local[Local uploads]
    Storage --> Supabase[Supabase Storage]
```

## Main technologies

| Layer | Technology |
| --- | --- |
| Pages and API | Next.js 16 App Router |
| UI | React 19, TypeScript, Tailwind CSS, Radix UI |
| Spreadsheet | Univer presets and custom synchronization code |
| Tables and charts | TanStack Table and Recharts |
| Persistence | PostgreSQL, postgres-js, Drizzle ORM |
| Authentication | bcrypt passwords, JWT cookies, database sessions; optional Google OAuth |
| Deployment | Node.js; standalone Next.js output in a multi-stage Docker image |

## Code map

| Location | Responsibility |
| --- | --- |
| `src/app/(admin)/` | Signed-in dashboard, users, and project pages |
| `src/app/forms/[formName]/` | Public form page |
| `src/app/api/admin/` | Authenticated APIs for projects, sheets, tasks, charts, and teams |
| `src/app/api/public/forms/` | Public form lookup, field metadata, and options |
| `src/components/` | Shared UI, branding, and application providers |
| `src/app/(admin)/workflows/ProjectComponents/` | Spreadsheet, action builder, chart builder, and team interfaces |
| `src/lib/services/` | Data access and application behavior |
| `src/lib/drizzle/` | Database initialization, schema definitions, and helpers |
| `src/lib/shared/` | Authentication, permission checks, and request security |
| `src/lib/storage/` | Local and Supabase attachment adapters |
| `drizzle/migrations/` | SQL migration files and Drizzle metadata |
| `scripts/` | Account setup, migration runner, and repair utilities |

Paths in this table are relative to the repository root.

## Data model

| Records | What they hold |
| --- | --- |
| `admin_users`, `admin_sessions` | User identities, roles, and active sessions |
| `projects` | Project identity and ownership |
| `teams`, `team_members` | Project groups, permissions, and membership |
| `tables`, `table_columns` | Sheet metadata, column types, ordering, and configuration |
| `table_rows` | Row identities, sort keys, and submission/search metadata |
| `sheet_cells` | Sparse cell content and associated cell properties |
| Sheet style records | Reusable fonts, fills, borders, alignments, and styles |
| `sheet_shared_formulas` | Shared spreadsheet formula records |
| `workflows` | Action definitions, fields, triggers, assignments, and form settings |
| `tasks` | Row-level assignments, workflow links, status, notes, and dates |
| `charts` | Saved visualization definitions and assignments |

An action in the UI is stored as a **workflow** in the code and database.

Column definitions store a `dataType` and type-specific settings in `table_columns.data.config`. The form builder uses the shared type registry to select a renderer and settings panel. Form-specific labels, required flags, read-only modes, and visibility rules live in the workflow's field configuration. See the [11 supported column types](../features/README.md#column-data-types).

Spreadsheet rows use sparse cell storage. `table_rows` carries row-level metadata; cell payloads live in `sheet_cells`. Read services hydrate cells into the row shape expected by the UI. The database also contains table-builder and legacy dynamic-table data paths, so new sheet integrations should follow the current sheet read/write services rather than assume one physical SQL table per sheet contains its complete state.

## Spreadsheet read and write flow

1. A project page loads table metadata, column definitions, and a page of rows.
2. The workbook converter builds Univer workbook data from the saved sheet records.
3. Editing and paste operations call sheet APIs such as `/api/admin/sheet/cell`.
4. The route checks project permissions and sheet protection before invoking the row-write service.
5. Services persist cells, update derived row metadata and table versions, and run applicable workflow effects.

Bulk paste supports existing and new rows. Pagination and browser-side caching support loading sheets incrementally; chart caching has a short bypass window after writes to the same table.

Relevant entry points: [cell API](../../src/app/api/admin/sheet/cell/route.ts), [row-write service](../../src/lib/services/row-write-service.ts), and [sheet storage](../../src/lib/services/sheet-row-storage.ts).

## Actions, tasks, and submissions

Workflow configuration is stored in `formConfig`: action type, fields, trigger, assignments, due-date settings, and submission behavior. Assignments can target individual users or project teams.

Row-created and field-change triggers evaluate sheet events and create or refresh tasks for assignees. A task links its row, workflow, table, project, and user. A unique constraint on row, user, and workflow prevents duplicate tasks for that combination.

Forms validate data against their configured fields and sheet columns. Submission metadata is tracked on rows, while task lifecycle information is stored on tasks. A configured submission action can update a column and advance the business workflow. A project task rebuild job can reconstruct assignments from existing data.

Relevant entry points: [workflow triggers](../../src/lib/services/workflow-trigger-service.ts) and [task rebuild](../../src/lib/services/project-task-rebuild-job.ts).

## Charts and dashboards

Saved charts specify a source table, chart type, and JSON configuration. The chart data API resolves dimensions and value columns, applies aggregation, and returns data for Recharts or pivot views. Date aggregation can run in memory or SQL, controlled by environment settings; fallback and comparison options exist for the SQL path.

The dashboard's assigned-charts endpoint filters charts by direct user assignments or team membership. Workflow assignments drive the available forms, and task assignments drive the task list. Project access alone does not populate these lists.

Relevant entry points: [chart data API](../../src/app/api/admin/projects/%5BprojectId%5D/charts/data/route.ts) and [assigned charts API](../../src/app/api/admin/charts/assigned/route.ts).

## Authentication and authorization

Email/password sign-in checks a bcrypt password hash and creates a JWT-backed session. Login uses double-submit CSRF protection and rate limiting. Google OAuth is enabled when its client credentials are configured.

`src/proxy.ts` redirects unauthenticated visitors away from protected app pages. API routes perform their own user and permission checks. Project owners and super admins receive full project access; other users receive the combined permissions of their project teams. Sheet protection adds cell/range checks to those project permissions.

Public form routes resolve an active action by a slug derived from its name and require public access to be enabled. Submission checks include authorization, field validation, honeypot, timing, and rate limiting. Public rate-limit state is held in process memory, so it is not shared across multiple app instances.

## Storage and deployment

`STORAGE_PROVIDER` selects local uploads or Supabase Storage. Local files are served through the app's file API. Project transfer services package selected structure, data, styles, and attachments into a versioned ZIP format.

Database connections use server-side environment configuration. `PROJECT_ENVIRONMENT=PRODUCTION` selects `DB_SCHEMA_NAME_PROD`; other values select `DB_SCHEMA_NAME_DEV`. The migration runner and account-creation script load `.env.local`.

The Docker build uses Next.js standalone output and runs the server as a non-root user. The included Compose configuration supplies runtime environment variables and persists uploads; it does not provision PostgreSQL. Public build-time configuration and runtime server configuration must be supplied at their respective stages.

The web manifest and service worker support app installation and icon caching. Most application operations still require the server and database.
