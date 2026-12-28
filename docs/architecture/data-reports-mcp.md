# Data, reports, analytics and AI access (MCP): architecture

Status: draft (research document, nothing is implemented).
Date: 2026-12-16, against `main` at `e5f966a7` (GatoJS 0.114.0, core 0.71.0).
Related documents:

- [`docs/specs/2026-12-16-data-sync.md`](../specs/2026-12-16-data-sync.md): connectors and synchronization,
- [`docs/specs/2026-12-16-metrics-and-reports.md`](../specs/2026-12-16-metrics-and-reports.md): metrics, reports, dashboards,
- [`docs/specs/2026-12-16-delivery-channels.md`](../specs/2026-12-16-delivery-channels.md): delivery through mail, Slack, Teams,
- [`docs/specs/2026-11-28-mcp-module.md`](../specs/2026-11-28-mcp-module.md): the existing MCP spec (paused); section 3.6 lists what to change in it,
- [`docs/plans/2026-12-16-data-reports-mcp.md`](../plans/2026-12-16-data-reports-mcp.md): initial phase plan,
- [`docs/specs/2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md): shared building blocks for apps built around business documents (outside the scope of this document, see section 8).

Illustrative domains used in examples: an online shop (orders, products, stock), a sales team (deals, activities, plans per person) and a back office with documents (records with statuses, numbers and owners). They stand for typical GatoJS projects, not for any specific one.

Markers used throughout:

- **exists**: verified in the code on `main` (path given),
- **branch**: exists only on an unmerged branch,
- **missing**: does not exist,
- **proposed**: a proposal of this document, open for decision.

## 1. Current state of GatoJS

### 1.1 What exists

| Area                                      | State                                                                                                                                                                                                                                         | Where                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Sign-in                                   | **exists**: better-auth 1.7 with the `admin` and `organization` plugins                                                                                                                                                                       | `src/shared/lib/auth/index.ts`                                               |
| Roles                                     | **exists**: global `user`/`admin`/`superadmin`, organization `owner`/`admin`/`member`                                                                                                                                                         | `src/shared/lib/auth/roles.ts`                                               |
| Permissions                               | **exists**: a module declares `permissions` in `defineModule` and checks them with `can(ctx, key)`; a project overrides default roles in `src/gato.config.ts`; no permission table in the database                                            | `src/shared/lib/auth/permissions.ts`                                         |
| Data isolation                            | **exists**: `getOrgContext()` and the Prisma guard (`TenantScopeError` without an `organizationId` filter); the only exit is `withoutTenantScope(reason, fn)`; in organization jobs `runInOrganizationScope` blocks raw SQL                   | `src/shared/lib/tenant-scope/`, ADR-51, ADR-75                               |
| Isolation in Postgres (RLS)               | **missing**: isolation lives in the application only                                                                                                                                                                                          |                                                                              |
| Data layer                                | **exists**: Prisma 7, schema split into module files; the project commits migrations, GatoJS does not                                                                                                                                         | `prisma/schema/`, ADR-13, ADR-14                                             |
| Ids                                       | **exists**: native `uuid` columns (v4 for the tables better-auth writes, v7 for GatoJS tables), `newId()` and `idSchema`                                                                                                                      | `src/shared/lib/ids/`, ADR-98                                                |
| API                                       | **exists**: route handlers, server actions through `defineCommand`/`runCommand`; one example endpoint with an API key (`/api/v1/organization`)                                                                                                | `src/app/api/`, `src/shared/lib/commands/`                                   |
| API keys                                  | **exists**: one key per organization, HMAC hash, `scopes[]`, expiry, revocation, limit of 10 active keys                                                                                                                                      | `src/features/api-keys/`, ADR-43                                             |
| Public REST API, OpenAPI, API rate limits | **missing**: a rate limit exists only for sign-in (better-auth, Redis)                                                                                                                                                                        | ADR-89                                                                       |
| Background jobs                           | **exists**: the `jobs` module on BullMQ: `defineJobs` (scope `organization`/`system`, retries, backoff, timeout), a transactional outbox, `jobKey` and `coalesceKey` for idempotency, a separate worker                                       | `src/features/jobs/`, `src/shared/lib/jobs/`, ADR-73, ADR-74                 |
| Schedules                                 | **exists**: `defineSchedules` with cron, the organization's timezone, per-organization settings, `/admin/jobs`                                                                                                                                | ADR-76                                                                       |
| Mail                                      | **exists**: SMTP, Resend, console; `defineEmail`, queued sending, `idempotencyKey`, attachments                                                                                                                                               | `src/shared/lib/mail/`, ADR-18, ADR-64                                       |
| Slack, Teams, in-app notifications        | **missing**                                                                                                                                                                                                                                   |                                                                              |
| Outbound webhooks                         | **exists** (added after this inventory, 2026-12-22): the optional `webhooks` module sends signed organization events from the worker                                                                                                          | `src/features/webhooks/`, ADR-106                                            |
| Domain events                             | **exists**: `defineEvents` and subscribers (also queued)                                                                                                                                                                                      | `src/shared/lib/events/`, ADR-61                                             |
| Logs and monitoring                       | **exists**: a logger with redaction and `defineLogSink`, OpenTelemetry (traces, logs) when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; OTel metrics are not wired                                                                                   | `src/shared/lib/logger.ts`, ADR-15, ADR-96                                   |
| Audit                                     | **exists**: `trackAudit`, channels `WEB`/`API`/`SYSTEM`, `credentialId`, pruning after 365 days (off by default)                                                                                                                              | `src/shared/lib/audit.ts`, `prisma/schema/audit-logs.prisma`, ADR-40, ADR-41 |
| Files                                     | **exists**: the `storage` (disk or S3) and `uploads` modules                                                                                                                                                                                  | ADR-49, ADR-91                                                               |
| Encryption                                | **exists**: a per-organization AES-GCM envelope (a library; the `webhooks` module seals its secrets with it)                                                                                                                                  | `src/features/encryption/`, ADR-58                                           |
| Dashboard                                 | **exists**: an empty page and the `dashboard.sections` slot                                                                                                                                                                                   | `src/features/dashboard/`                                                    |
| MCP                                       | **exists**: spec and plan only (paused since 2026-11-28); **branch**: `feat/mcp-request-principal` and `feat/gato-auth-plugins-array`, both far behind `main`                                                                                 | `docs/specs/2026-11-28-mcp-module.md`                                        |
| Hosting                                   | **exists**: app and worker Dockerfiles, `docker-compose.selfhost.yml`, Helm, Railway                                                                                                                                                          | `docs/self-hosting.md`, ADR-65 to ADR-67                                     |
| Personal data                             | **exists**: the `legal` module (terms, privacy policy, cookie banner), account removal by an admin, cascading organization deletion; **missing**: user data export, self-service account deletion, a retention policy beyond the pruning jobs | `src/features/legal/`                                                        |

### 1.2 Gaps

| Need                                   | State in GatoJS                                             | Gap                                              |
| -------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| Connectors to sources (API, CSV)       | **missing**                                                 | large: new `data-sync` module                    |
| Incremental sync every 1 to 3 hours    | schedules and queue **exist**; cursors and runs **missing** | medium                                           |
| CSV/XLSX import as a fallback          | **missing**                                                 | small to medium                                  |
| Canonical data model                   | **missing**                                                 | large, domain-specific (stays in projects first) |
| Metric layer                           | **missing**                                                 | large: new `metrics` module                      |
| Scheduled reports                      | schedules **exist**; reports **missing**                    | medium                                           |
| Dashboards and charts                  | slot **exists**; charting library **missing**               | medium                                           |
| Slack, Teams                           | **missing**                                                 | medium: `delivery` module                        |
| Interactive cards (approve, edit)      | **missing**                                                 | large in Teams (app and bot)                     |
| Read-only MCP server                   | spec **exists**, code **missing**                           | large, spec mostly ready                         |
| AI access logs                         | audit **exists**, `MCP` channel **branch**                  | small                                            |
| Row-level scopes (owner, team)         | **missing**                                                 | medium                                           |
| LLM calls (summaries, recommendations) | **missing**                                                 | medium: `ai` module                              |
| Hosting region notes                   | **missing**                                                 | documentation, not code                          |

## 2. Shared flow

Every project of this kind follows the same flow:

```
sources (API, CSV, webhook)
  -> data-sync: connector, cursor, run
  -> canonical domain model (Prisma tables of the project or a domain module)
  -> metrics: metric definitions, aggregates refreshed after a sync
  -> reports / dashboards: metric sets, thresholds, "needs attention" lists
  -> delivery: mail, Slack, Teams, on a schedule or after an event
  -> mcp: read-only tools on the same metrics and lists
  -> audit: every sync run, every send, every AI tool call
```

| Part       | Generic (GatoJS)                                                                                                            | Domain-specific (illustrative)                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Connectors | `defineConnectors` contract, cursors, runs, retries, CSV import with column mapping, credentials encrypted per organization | a shop platform API, an ERP, a CRM, file exports                   |
| Sync       | schedule, idempotent upsert on an external key, overlap window, run report                                                  | cadence, snapshots of current state                                |
| Data model | conventions: `externalId` + `sourceId`, `syncedAt`, dated snapshots, currency as a code                                     | products, stock, orders; deals, stages, activities                 |
| Metrics    | `defineMetrics` registry: key, unit, dimensions, period, permission, query                                                  | margin, stock rotation; deals without a next step, plan attainment |
| Reports    | `defineReport`: metrics, thresholds, schedule, audience, channels, template                                                 | daily sales report, weekly pipeline review                         |
| Delivery   | channels mail, Slack, Teams; recipients by role                                                                             | which channel, which audience                                      |
| MCP        | server, OAuth, tools generated from the metric and report registries, rate limits, audit                                    | domain tools (a product, a deal, a document)                       |
| AI         | `ai` module: LLM provider, prompt templates, output stored as a proposal for approval                                       | summaries, next-step suggestions, recommendations                  |
| Audit      | channels `SYNC`, `DELIVERY`, `MCP`, tool name, credential id                                                                |                                                                    |

**Recommendation (proposed):** the generic parts go into GatoJS as modules. Domain models start as `projectModules` in each project and move into GatoJS only when a second project needs the same domain ("two uses, then a shared module").

## 3. Proposed GatoJS modules (proposed)

Every module below is a proposal. Names and signatures are working names, to be settled in the specs.

### 3.1 `data-sync`: ingestion and connectors

Boundary: pulls data from outside and writes it into the canonical model. Computes no metrics.

```ts
export default defineConnectors({
  "shop-orders": {
    labelKey: "shop.connectors.orders",
    credentials: shopCredentialsSchema,
    streams: {
      orders: {
        mode: "incremental",
        cursor: "updatedAt",
        fetchPage: async ({ cursor, credentials, signal }) => ({
          records,
          nextCursor,
        }),
        upsert: async ({ records, tx, organizationId }) => ({
          inserted,
          updated,
        }),
      },
    },
    defaultSchedule: "0 */2 * * *",
  },
});
```

- Tables: `SyncSource` (connector, encrypted credentials, schedule, per organization), `SyncCursor` (stream, last cursor), `SyncRun` (start, end, counts, error, trigger).
- Each stream declares `mode: "snapshot" | "incremental" | "batch"`; only a snapshot run may mark missing records as deleted (section 4.1).
- Each stream runs as a `jobs` job with `jobKey` = `sourceId:stream:window`, so the same run never executes twice.
- The CSV connector is a connector like any other: a file from `uploads`, a column mapping saved per source, Zod validation row by row, a rejected-rows report.
- After a successful run the module emits `data-sync.run-finished`; `metrics` (aggregate refresh) and `reports` (data-driven reports) react to it.
- Details: [data-sync spec](../specs/2026-12-16-data-sync.md).

### 3.2 Canonical model per domain

Boundary: the tables metrics are computed on. Owned by the project (at first) or by a domain module.

- Shared conventions (proposed): `sourceId` + `externalId` with a unique index, `syncedAt`, amounts as `Decimal` with a currency code, dated snapshots of current state (for example `StockSnapshot(date, productId, quantity)`), a history of stage changes (for example `DealStageChange`).
- A correction from the source marks the previous record as superseded (`supersededById`) instead of deleting it.

### 3.3 `metrics`: metric layer

Boundary: one definition per metric; reports, dashboards and MCP only read from it.

```ts
export default defineMetrics({
  "commerce.gross-margin": {
    labelKey: "commerce.metrics.grossMargin",
    unit: "percent",
    dimensions: ["product", "brand", "category", "day"],
    permission: "commerce.metrics.read",
    query: async ({ organizationId, period, filters, groupBy }) => rows,
  },
});
```

- The registry is generated by `gato generate`, like jobs and events today.
- Two modes: a live query (small data) and an aggregate materialized after a sync (a `MetricSnapshot` table or a Postgres materialized view); decided in the spec. An aggregate of a metric covered by a row scope (5.2) keeps the scope columns (for example `ownerId`, `teamId`); if it cannot, the metric reads live.
- Forward-looking metrics: a metric may compute future flows (for example payment schedules weighted by probability), not only historical aggregates. One definition per metric also settles disputes about which source table a figure comes from.
- Technical note (**exists**): the tenant-scope guard blocks raw SQL in organization jobs (ADR-75). SQL aggregates need a deliberate decision: either the guard accepts approved queries with an `organization_id` filter, or aggregation goes through Prisma `groupBy`. This is decision D3 in section 7.
- Details: [metrics and reports spec](../specs/2026-12-16-metrics-and-reports.md).

### 3.4 `reports` and dashboards

- `defineReport({ key, metrics, filters, thresholds, schedule, audience, channels, template })`.
- A "needs attention" list is a report type: a threshold rule (for example "below plan and a falling trend", "stock for more than 120 days") returns rows, each with a reason.
- Dashboards: sections in the existing `dashboard.sections` slot (**exists**); Recharts (D5).
- Schedule: the existing `defineSchedules` (**exists**) with per-organization settings.
- A scheduled report is rendered separately for each recipient, on their behalf: the job builds the recipient's context (organization, role, row scope from 5.2) and only then computes the metrics. Recipients may share one render only when both their row scope and their effective permissions on every metric in the report are identical; otherwise each gets their own render. A shared channel (Slack, Teams) receives a report only when every member of the channel would get that same render (same scope and same metric permissions), which in practice means unscoped reports with metrics every member may read.

### 3.5 `delivery`: scheduling and sending

Boundary: sends finished content to a channel; does not know what the report computes.

- Channels: `mail` (the existing `sendEmail`), `slack`, `teams`, through `defineDeliveryChannel({ id, send })`; the naming follows the planned mail transport extension point.
- Slack: an incoming webhook at first (send only); cards with buttons need a Slack app (bot token, interactivity endpoint with signature verification).
- Teams: a webhook through Workflows (Power Automate) at first; adaptive cards with approval need a Teams app with a bot (Azure Bot Service).
- A `Delivery` table (channel, recipient, content summary, status, retries) and idempotency on the report key and period.
- Details: [delivery channels spec](../specs/2026-12-16-delivery-channels.md).

### 3.6 `mcp`: MCP server with permissions from roles

The existing GatoJS spec ([2026-11-28](../specs/2026-11-28-mcp-module.md)) is mostly current: the app as an OAuth 2.1 authorization server (`@better-auth/mcp`, `jwt()`), a stateless `/api/mcp` endpoint, a token acts as one user in one organization, never in service mode, tools go through `getOrgContext`, `can` and the tenant-scope guard.

Patterns worth porting from Firmoster (our own product; **exists** there, **proposed** for GatoJS):

| Firmoster pattern                                                                                            | Where in Firmoster                                    | What to do in GatoJS                                                                                         |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| One tool registry for MCP, in-app chat and agents (`defineTool`, `access: "read" \| "write"`, adapters)      | `src/shared/lib/ai/tool-registry/`                    | port as the `mcp-tools.ts` convention in a module; the AI SDK adapter later, with the `ai` module            |
| Annotations from `access` (`readOnlyHint`), serialization capped at 50,000 characters with `truncated: true` | `adapters/mcp.ts`                                     | port as is                                                                                                   |
| A shared pagination shape (`limit` 1 to 100, `offset`, `hasMore`)                                            | `registry.ts`                                         | port, but paginate in the database (Firmoster slices in memory after loading everything)                     |
| The request principal in AsyncLocalStorage, read by auth helpers                                             | `src/shared/lib/auth/principal.ts`                    | matches task T0.1 of the GatoJS spec (branch `feat/mcp-request-principal`); redo on `main`                   |
| Organization picked before consent, stored in a short-lived table and passed as a token claim                | `src/features/mcp-connect/`, `workspace-selection.ts` | matches the GatoJS spec (`McpConnectSelection`); without the department layer                                |
| Membership and account ban re-checked on every request                                                       | `resolve-principal.ts`                                | port                                                                                                         |
| Rate limit per credential in Redis with 429 and `Retry-After`                                                | `src/shared/lib/mcp/rate-limit.ts`                    | port; the GatoJS spec assumed an in-memory limit because it was written before GatoJS had Redis (it has now) |
| Audit: channel `MCP`, credential type and id, tool name                                                      | migration `audit_log_channel`                         | port and extend to reads (Firmoster logs writes only)                                                        |
| A `mcp.tool_call` log entry without arguments                                                                | route and adapter                                     | port                                                                                                         |
| Tests through a real SDK client on the handler                                                               | `src/app/api/mcp/__tests__/route.test.ts`             | port the pattern                                                                                             |

Not to port: the department layer (`dept_id`), Firmoster's role and module lists, personal API keys as MCP credentials (the GatoJS spec deliberately does not offer them; organization API keys are excluded from MCP v1 until a key principal is designed, D7), localized messages hard-coded in tools.

Changes to the GatoJS spec (proposed):

1. Read-only tools first (`access: "read"`); writes in a separate stage.
2. Generic tools from the metric and report registries: `list_metrics`, `query_metric(key, period, groupBy, filters)`, `list_reports`, `get_report(key, period)`, `list_attention_items(report)`. Each checks the metric's `permission` through `can` and applies row scopes (5.2).
3. Rate limit in Redis (the prerequisite is met today).
4. Audit every call, reads included (section 5.3).
5. SDK version: the spec chose `@modelcontextprotocol/server` 2.x, Firmoster runs `@modelcontextprotocol/sdk` 1.32. Stay on 2.x, because the spec relies on protocol revision 2026-07-28.

### 3.7 `ai`: model calls (proposed, outside the first phases)

Scope: an LLM provider with region selection, prompt templates in modules, output stored as a proposal (`status: proposed | accepted | rejected`, rejection reason), never a direct write to source data. A generated claim that cites source material carries the quote, and code checks that the quote exists in the source. Every entry is marked as written by AI or by a person. The "AI proposes, a person approves with a reason" pattern is shared with interactive delivery cards (delivery spec, C4).

### 3.8 Adapters instead of market and vendor assumptions (proposed)

GatoJS is international, so every element that depends on a country or a vendor comes in through an adapter. The module core knows only the interface; the project installs a concrete implementation.

| Extension point                | Interface (working)                                                                                | Example adapters                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Data sources                   | `defineConnectors` (3.1)                                                                           | shop API, ERP, CRM, CSV, SFTP                                                                     |
| Delivery channels              | `defineDeliveryChannel` (3.5)                                                                      | mail, Slack, Teams, Google Chat, webhook                                                          |
| LLM provider                   | `defineAiProvider({ id, generate, regions })`                                                      | Claude through the Anthropic API, through a cloud provider with an EU or US region, a local model |
| Transcription (audio sources)  | `defineTranscriptionProvider({ id, transcribe, regions })`                                         | cloud speech-to-text services, a local model                                                      |
| Exchange rates                 | `defineExchangeRateProvider({ id, rate(from, to, date) })`                                         | a country's central bank (for example the ECB), a commercial provider                             |
| Business-day calendar          | `defineBusinessCalendar({ id, isBusinessDay(date) })`                                              | public holidays per country, a company calendar                                                   |
| Fiscal year                    | organization setting `fiscalYearStart`                                                             | January, April, any month                                                                         |
| Company and person identifiers | `defineIdentifierTypes`, `defineCompanyLookup` ([spec](../specs/2026-12-16-business-records.md))   | country packs; the EU VIES check                                                                  |
| PDF conversion                 | converter interface ([spec](../specs/2026-12-16-business-records.md))                              | a service in a container, a cloud service                                                         |
| Data protection law            | no code for a single regime; shared tools: retention, deletion by external id, masking, access log | GDPR, CCPA and others, configured per project                                                     |

Shared rules:

- Amounts always carry a currency code; a metric is computed in the organization's base currency (a setting), converted at the transaction date's rate through the exchange-rate adapter.
- Numbers, amounts and dates are formatted with `Intl` in the user's locale, never hard-coded.
- The region of providers (LLM, transcription, hosting) is deployment configuration, not module code; when the setting is on, a module refuses to send data to a provider outside the organization's allowed regions.

## 4. Integrations

### 4.1 Incremental sync (proposed)

- A cursor per stream: the source's `updatedAt` timestamp, or a change number when the source offers one.
- Overlap window: each run also fetches the last N hours before the cursor (for example 2 hours at a 1 to 3 hour cadence), because sources rarely guarantee write order. A proven pattern: poll often over a trailing window, deduplicate on the document number, advance the checkpoint only after the whole window is processed.
- Deletions: only a run that the source declares as a complete snapshot may mark missing records as deleted. A stream declares `mode: "snapshot" | "incremental" | "batch"`; incremental and batch runs never mark deletions. A periodic full sync (for example weekly, at night) detects deletions that incremental sources do not report, and applies only to streams that can produce a snapshot. The `csv-upload` connector asks per source (or per upload) whether a file is a full snapshot or a batch, default `batch`.
- Snapshots: current state (for example stock levels) is stored as a dated snapshot on every sync, because sources usually report only the current value, while rotation and trend metrics need history.

### 4.2 Idempotency

- Upsert on `(organizationId, sourceId, externalId)`; reprocessing the same page changes nothing.
- A job's `jobKey` with the time window (**exists** in `jobs`): a second run of the same window does not start.
- Document corrections: the correcting record marks the previous one as superseded (`supersededById`) instead of deleting it.
- Delivery: key `organizationId:reportKey:period:recipient:channel`; a retry never re-sends a delivery recorded as sent. When a channel gives no confirmation (a webhook accepted but the response lost), the delivery is marked `unknown` and is not retried automatically: an admin sees it and can resend, so a rare duplicate is preferred over a silent loss only on explicit action.

### 4.3 Errors

- Retries with exponential backoff (**exists** in `jobs`); permanent errors (401, 403, bad configuration) stop the source and mark it as needing attention instead of retrying forever.
- A single record's error does not stop the run: the rejected-rows report gets the external id, row number, field names and error codes, never the raw record (records may carry personal data, see 5.5).
- The cursor moves only after the whole page is written in a transaction.
- An alert on failed runs and on "data older than X hours" goes to admins as a `delivery` report; business reports show the date of the last successful sync.
- Source API limits: a connector declares a request limit per time window (for example 60 per minute), and the module waits before each request, independent of the per-source concurrency cap (job `concurrency`, **exists**). A 429 with `Retry-After` delays the run by that time and does not count as a failed attempt.

### 4.4 When a source has no API

Fallback paths, in order (proposed):

1. A CSV/XLSX export uploaded by hand through `uploads` with a saved column mapping: several related sheets in one import, a dry run, the same validation as forms, deduplication on a key that may be an encrypted field (matched by its blind index, together with the `encryption` module, see 5.6).
2. An automatic export from the source to SFTP or an S3 drop, picked up by a scheduled connector.
3. A read-only connection to the source's database (a replica, a view), if the data owner allows it.
4. Mail with an attachment to an inbound mailbox (least reliable, last).

Every path ends in the same stream and upsert, so the canonical model does not know where the data came from.

## 5. Security and privacy

GatoJS is international: the modules in section 3 assume no country and no single market's law. A project picks its region and legal requirements in its deployment, and the modules provide the same tools everywhere (audit, retention, masking, provider regions).

### 5.1 Tenant isolation

- Between customers (proposed): a separate deployment and a separate database per customer, as GatoJS projects are built today.
- Inside a deployment (**exists**): GatoJS organizations and the tenant-scope guard. The new `data-sync`, `metrics` and `delivery` tables have `organizationId`, so the guard covers them automatically.
- Raw SQL aggregates are outside the guard (**exists**: ADR-75 blocks raw SQL in organization jobs); an architecture test must check that every metric query filters on `organization_id` (D3).
- Defense in depth (proposed, optional): Postgres RLS on analytics tables, with `organization_id` set in the session. **Missing** today; medium cost, worth considering with MCP.

### 5.2 Row-level scopes

- Many projects need scopes below the organization: a person sees their own records, a team lead sees the team, some roles see everything in aggregates. GatoJS has no scopes below the organization today (**missing**), so projects repeat the filter by hand in every query, archive view and export.
- (proposed) `defineDataScope({ model, resolve: (ctx) => where })`: a function returns an extra Prisma filter for the role (for example `ownerId = ctx.userId` or `teamId in ctx.teamIds`). Metrics, reports, exports, archive views and MCP tools always apply it; an architecture test checks that queries on a scoped model use it.
- The scope must support three shapes: record owner (`ownerId = ctx.userId`), team (`teamId in ctx.teamIds`) and transitive visibility through related records (a customer is visible because a record the user owns belongs to it).
- Scopes are on by default: access wider than the scope needs an explicit grant. Teams as a new model or a membership field: D6.

### 5.3 AI access logs

- Every MCP tool call: user, organization, OAuth client, tool name, redacted parameters (or their hash), number of returned rows, time, result.
- A view for organization admins: "what the AI read and on whose behalf".
- Log retention separate from business data, configured per project (D9).

### 5.4 Region as deployment configuration

- App and database: the hosting provider's region, chosen per deployment (GatoJS has no region notes today).
- LLM and transcription: a provider with processing in the required region (for example a cloud provider with an EU region), a direct contract with a data processing agreement, or a local model. GatoJS ships only the `defineAiProvider` interface with declared `regions` (D8).

### 5.5 Personal data

- Minimization: connectors copy only what metrics need. Orders usually carry buyer personal data; the analytics model keeps the order id, date, lines, amounts and, if needed, a pseudonym for repeat-customer analysis.
- Recordings, transcripts and notes about people need a processing agreement, a record of processing, retention, an access log and encryption (the `encryption` module **exists** as a library). Send no more to an LLM than the task needs.
- MCP: tool responses go to an AI assistant outside the application; the data owner approves the data exposed by tools, and personal fields are masked when needed.
- Right to erasure: organization deletion cascades (**exists**); data from connectors needs a path to delete a person's records by their external id (**missing**).

### 5.6 Blind index for sensitive identifiers

Sensitive identifiers (national personal ids, for example) are stored encrypted with `encryption`, plus a blind index for search and deduplication: `HMAC-SHA256(indexKey, organizationId + type + normalizedValue)`. A plain hash is not enough, because such ids have low entropy and can be brute-forced. `indexKey` is a secret separate from the encryption master key (its own environment variable, rotatable with a re-index job). The helper `blindIndex(organizationId, type, value)` belongs in the `encryption` module, which today offers only the AES-GCM envelope (proposed). Details: [business records spec](../specs/2026-12-16-business-records.md), section 3.

## 6. Phase plan

Estimates in person-days for one person, tests included under GatoJS rules (tests before code, mutations in strict mode). **J**: suitable for a junior developer with review; **S**: needs a senior. Only the shared GatoJS modules are estimated; domain work belongs to each project.

| Phase                      | Scope                                                                                                                                                                       | Estimate                               | Who                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1. `data-sync`             | connector contract, tables, cursors, runs, run-finished event, admin view of runs                                                                                           | 10 to 13                               | S (core 8 to 10), J (runs view, example connector tests 2 to 3)                                                                         |
| 1b. CSV connector          | upload, column mapping, validation, rejected-rows report, related sheets, dry run, snapshot or batch per upload, dedupe on an encrypted field's blind index; can ship first | 6 to 9                                 | J (mapping UI, tests 4 to 5), S (related sheets, dedupe, review 2 to 4)                                                                 |
| 2. `delivery`              | contract, `mail` adapter, Slack (webhook), Teams (Workflows), delivery table, idempotency                                                                                   | 6 to 9                                 | J (mail adapter and webhook adapters 3 to 5), S (contract, idempotency 3 to 4)                                                          |
| 3. `metrics` and `reports` | metric registry, aggregates, reports with thresholds, schedule, dashboard with charts, row scopes in core (if D6 says so)                                                   | 13 to 17 (11 to 14 without row scopes) | S (registry, aggregates, isolation, row scopes, per-recipient reports 8 to 10), J (charts, dashboard sections, report templates 5 to 7) |
| 4. `mcp` read-only         | resume the spec: principal, OAuth, consent, `/api/mcp`, tools from the metric registry, rate limits, audit of reads                                                         | 14 to 18                               | S (12 to 15), J (connected apps page, tool documentation 2 to 3)                                                                        |

Total for the shared GatoJS modules: 49 to 66 person-days (47 to 63 if row scopes stay out of core). The first project that needs them carries this cost unless the modules exist already.

Order (proposed): phases 1 and 2, then 3, then 4. Domain work in a project starts when phases 1 and 3 have a first version; phase 4 can run in parallel with it. Task breakdown: [plan](../plans/2026-12-16-data-reports-mcp.md).

## 7. Framework decisions

Decided by the owner on 2026-12-19 (DEV-1037). The specs and the plan follow these answers.

1. **D1. Where the generic parts live.** `data-sync`, `delivery` and `mcp` are GatoJS modules from the first project. `metrics` and `reports` start in the first project and move to GatoJS after it, once a second use confirms the shape.
2. **D2. Domain models.** `projectModules` first. A domain model moves to a shared GatoJS module only when a second project needs the same one.
3. **D3. Aggregates.** Prisma `groupBy` wherever it can express the query, with no guard change. A query it cannot express is an approved SQL query that goes through one helper that injects the `organization_id` filter, and an architecture test checks every such query (metrics spec M3). Materialized views only when a measurement shows the need. The load test with about one million records (ClickUp "rebuild part of a real business app and load-test lists") supplies that measurement.
4. **D4. Warehouse.** Analytics tables live in the same Postgres database at first. A separate database or analytics engine waits for a measured need.
5. **D5. Charting library.** Recharts, the library the shadcn chart components build on, so dashboards match the existing UI. The plan's spike task confirms bundle size, server rendering and accessibility, and proposes an alternative only if Recharts fails one of them.
6. **D6. Scopes below the organization.** `defineDataScope` in core, because document-centric and sales-type projects both need teams and record owners. Every metric, report and MCP tool applies it.
7. **D7. MCP credentials.** MCP v1 accepts OAuth only, as in the MCP spec: every call acts as one user in one organization, through `getOrgContext`, `can` and the tenant-scope guard. Organization API keys from the `api-keys` module are excluded from MCP v1, because a key identifies no user, so a call made with it would have no defined role, permissions or row scope (D6). The identity of a key-based call (a service principal with its own granted permissions, an explicit row scope and the key as the audit actor) is designed when the MCP lane resumes, before keys are accepted. Personal API keys as MCP credentials stay out.
8. **D8. LLM provider.** No default provider ships. GatoJS ships only the `defineAiProvider` interface with declared `regions`; each project picks the provider and the region.
9. **D9. Retention defaults.** Every value is a project setting; these are the defaults:
   - synchronized data: kept while the source is connected, deleted 30 days after it is disconnected;
   - snapshots: 13 months, so a year-on-year comparison works;
   - AI access logs: 90 days;
   - recordings: 30 days.
10. **D10. First interactive channel.** Slack first, with interactive approval cards. Teams follows as a second adapter on the same delivery contract.

## 8. Out of scope: shared building blocks for apps built around business documents

Apps built around business documents need building blocks unrelated to data and reports: document statuses with allowed transitions and history, document numbering with a counter reset monthly or yearly, company and person identifiers with register lookups (a country-neutral core with country packs, so a project in any country works the same way), archive instead of delete (soft delete) and, least often, document generation from Word templates to PDF. A separate spec describes them: [`docs/specs/2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md).

Archive exists in core (`src/shared/lib/archive/`, [ADR-123](../adrs/123-archived-rows-are-hidden-by-a-filter-that-the-client-fills-in-and-a-delete-must-say-whether-it-means-them.md)). Reports and MCP tools that read through `prisma` leave archived records out by default. The effects are a text that the project gives to the button, not a calculated preview.
