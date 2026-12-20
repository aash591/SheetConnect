# Architecture

[All docs](../README.md) · [Setup](../setup/README.md) · [How-to guide](../how-to/README.md) · [Features](../features/README.md)

SheetConnect is a Next.js application with a PostgreSQL database. **Univer provides the spreadsheet editor.** SheetConnect adds project permissions, forms, triggers, task assignments, submission history, and dashboards around it.

## Stack

| Layer | Technology |
| --- | --- |
| Application and API | Next.js 16 App Router, React 19, TypeScript |
| Spreadsheet editor | Univer presets and a custom workbook/synchronization layer |
| Interface | Tailwind CSS, Radix UI, TanStack Table |
| Charts | Recharts and pivot views |
| Database | PostgreSQL, postgres-js, Drizzle ORM |
| Authentication | bcrypt passwords, JWT cookies, database sessions, optional Google OAuth |
| Attachments | Local filesystem or Supabase Storage |
| Spreadsheet files | ExcelJS |
| Deployment | Node.js or a standalone Next.js Docker image |

```mermaid
flowchart LR
    User[Browser UI] --> API[Next.js API routes]
    API --> Access[Authentication and permissions]
    Access --> Services[Application services]
    Services --> DB[(PostgreSQL)]
    Services --> Files[Local or Supabase files]
```

## Code layout

| Location | Responsibility |
| --- | --- |
| `src/app/(admin)/` | Dashboard, users, and project pages |
| `src/app/forms/[formName]/` | Public form page |
| `src/app/api/` | Auth, sheet, form, task, chart, team, and file APIs |
| `src/app/(admin)/workflows/ProjectComponents/` | Sheet integration, action builder, charts, and team UI |
| `src/components/` | Shared controls, providers, and branding |
| `src/lib/services/` | Row writes, workflow effects, validation, transfers, and related services |
| `src/lib/drizzle/` | Connection management and database schemas |
| `src/lib/shared/` | Auth, permissions, and request/security helpers |
| `src/lib/storage/` | Attachment storage adapters |
| `drizzle/migrations/` | SQL migrations |
| `scripts/` | Initial account setup, migrations, and repair utilities |

## Forms create the schema

The form builder's Add field card uses the column editor to create a sheet column. The column definition holds its name, `dataType`, and type-specific settings. Saving the action stores its field references and form-specific presentation in `workflows.form_config`.

A form can also reuse existing columns. Its label, required setting, read-only mode, and visibility rule are separate from the shared column definition. Submitting the form writes a row, or updates an existing row when responding to a task/editing an entry.

Entry points: [field list](../../src/app/%28admin%29/workflows/ProjectComponents/Actions/ActionBuilder/CreateWorkFlow/FieldList.tsx), [column editor](../../src/app/%28admin%29/workflows/ProjectComponents/Actions/ActionBuilder/CreateWorkFlow/ColumnEditor.tsx), and [form renderer](../../src/app/%28admin%29/workflows/ProjectComponents/Actions/ActionForm.tsx).

## Data model

| Records | Purpose |
| --- | --- |
| `admin_users`, `admin_sessions` | Identities, roles, and sessions |
| `projects`, `teams`, `team_members` | Ownership, membership, and project permissions |
| `tables`, `table_columns` | Sheet definitions, column types, and configuration |
| `table_rows` | Row identity, order, search, and submission metadata |
| `sheet_cells` | Sparse cell values, formulas, and cell properties |
| Sheet style tables | Shared fonts, fills, borders, alignments, and styles |
| `sheet_shared_formulas` | Shared formula records |
| `workflows` | Actions: fields, triggers, assignments, and submission settings |
| `tasks` | Row/workflow/user assignments and task lifecycle |
| `charts` | Source sheets, visualization configuration, and assignments |

The UI calls a workflow an **action**. Spreadsheet reads hydrate sparse cell records into the workbook/row shape needed by the UI. Some legacy dynamic-table paths remain; new sheet integrations should follow the current row-read and row-write services.

## Request flow

1. A page loads project metadata, permissions, and its sheet/action/chart data.
2. API routes check the signed-in user, project access, and relevant permissions. Sheet writes also check cell/range protection.
3. The row-write service saves cell changes and updates derived row metadata and table versions.
4. Applicable workflow triggers create or refresh tasks for assigned users. Submission metadata is tracked on rows.
5. Dashboard endpoints return assigned work and chart data for the signed-in user.

Visibility rules read another answer in the current form. Task triggers evaluate row-created or watched-field-change events on the server. The two use a shared condition vocabulary but act at different points in the flow.

## Performance optimizations

These are implemented mechanisms, not benchmark results or capacity guarantees.

| Mechanism | How it helps |
| --- | --- |
| Lazy-loaded spreadsheet | The Univer UI is dynamically imported on the client instead of loading it with every page |
| Incremental row loading | The client initially requests 250 rows, then loads background pages of 500 |
| Sparse cell storage | Row metadata and populated cell payloads are stored separately rather than rebuilding one large row JSON document for every cell change |
| Shared styles/formulas | Reusable style and formula records reduce repeated workbook data |
| Workbook hydration batches | Rows are applied in batches of 75, with yields between batches to give the browser time to render |
| Attachment hydration queue | Attachment processing is batched separately, in groups of 20 |
| Bulk paste/write paths | Multi-cell operations can be processed together instead of one request per cell |
| Debounced layout/style writes | Table layout changes wait 250 ms and style-only writes wait 400 ms, grouping rapid changes |
| Session workbook cache | Up to four workbook sessions are retained for five minutes for faster revisits |
| IndexedDB workbook cache | User/project-scoped cached workbooks have a 24-hour TTL and are refreshed against the server |
| Chart response cache | An in-process LRU cache holds up to 200 responses; keys incorporate table data versions and request configuration |
| Recent-write chart bypass | Chart memoization is bypassed briefly after writes to the same table; the default window is 3 seconds |
| SQL date aggregation option | Date and pivot grouping can move from in-memory processing to SQL, with fallback and diagnostic comparison flags |
| Database pool and indexes | A shared postgres-js pool and indexes for row order, assignees, status, and dates support common queries |
| Paginated dashboard reads | Task and sheet endpoints limit the amount of data returned per request |

Relevant code: [sheet constants](../../src/app/%28admin%29/workflows/ProjectComponents/grid/UniverSheet/constants.ts), [browser cache](../../src/app/%28admin%29/workflows/ProjectComponents/grid/UniverSheet/browserCache.ts), [row reads](../../src/lib/services/sheet-row-read-service.ts), [row writes](../../src/lib/services/row-write-service.ts), and [chart cache](../../src/lib/charts/chart-response-cache.ts).

For date grouping, `CHARTS_DATE_AGGREGATION_MODE` and `CHARTS_PIVOT_DATE_AGGREGATION_MODE` default to `in_memory`. `CHARTS_TABLE_HOT_WINDOW_MS` controls the recent-write cache bypass. `SAVE_DATA_AS_RAW=true` preserves full Univer cell data; false trims the stored payload. See [env.example](../../env.example) for the full settings.

## Access and security

Page redirects in `src/proxy.ts` are backed by API-level user and permission checks. Super admins and project owners have full project access; other users receive the combined grants of their project teams. Assignment filters determine which forms, tasks, and charts appear on a dashboard.

Login uses CSRF checks, rate limiting, bcrypt verification, and JWT-backed database sessions. Public forms require an active form action with public access enabled; their submissions include authorization, validation, honeypot, timing, and rate-limit checks.

Caches, background job state, and public form rate limits use process-local memory. They are not a shared queue/cache service across replicas. Browser caching does not provide a complete offline editing system, and this architecture does not claim conflict-free real-time multi-user collaboration.

## Deployment

The Dockerfile produces a standalone Next.js server running as a non-root user. Compose includes PostgreSQL with a health check and a named data volume, mounts uploads, and persists generated JWT secrets in a separate config volume. The app and maintenance commands share database connection handling, including user-selected database names and URL-encoded credentials.

Before serving requests, the entrypoint generates a fresh SQL snapshot with Drizzle Kit using runtime database/schema settings, then runs the original `scripts/run-migrations.ts` reconciler. Dev uses the same generator and migration script. A database advisory lock serializes concurrent reconciliation. There is no additional numbered migration journal or fixed baseline name. The image packages the model source and generator, while development SQL snapshots are excluded. Set `DB_SKIP_MIGRATIONS=true` to manage this separately. See [migration details](migrations.md) and [updating an installation](../setup/updating.md).

An empty installation redirects login to `/setup`. Creating the initial super admin uses CSRF protection, rate limiting, password hashing, and a transaction with a database lock. The account and a durable setup marker are committed together, preventing concurrent requests from creating two initial admins. Existing accounts disable setup; migrations mark existing installations complete. Deleting accounts does not reopen an installation that has completed setup. An empty workspace receives a fictional example project in the first-admin transaction. Docker startup can initialize it for an existing admin too. A separate advisory lock and durable marker prevent duplicate seeds and recreation after deletion; populated workspaces are skipped.

`PROJECT_ENVIRONMENT` selects the development or production database schema. File storage is chosen by `STORAGE_PROVIDER`. Public build-time settings are baked into the build; server settings are read at runtime. See the [setup guide](../setup/README.md) for Compose, development, builds, and serving a domain through cloudflared.
