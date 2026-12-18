# metrics and reports modules: one definition per metric, scheduled reports, dashboards

Status: draft (research only, no code). Date: 2026-12-16, against `main` at `e5f966a7` (GatoJS 0.114.0, core 0.71.0).
Architecture: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md), sections 3.3, 3.4 and 5.2.
Plan: [`docs/plans/2026-12-16-data-reports-mcp.md`](../plans/2026-12-16-data-reports-mcp.md), phase 3.

## Goals

- A module declares metrics in `src/features/<x>/metrics.ts` (`defineMetrics`); reports, dashboards and MCP tools read only from that registry.
- A metric has a key, label, unit, allowed dimensions, period handling, a permission and a query.
- A report (`defineReport`) bundles metrics, filters, thresholds, a schedule, an audience by role and delivery channels.
- An "attention list" report type returns rows that break a threshold rule, each with a reason.
- Dashboard sections render metrics in the existing `dashboard.sections` slot.

## Non-goals

- A general BI tool or ad hoc query builder for end users.
- A separate analytics engine in the first version (see M2).
- Domain metrics themselves (they live in the domain or project modules).

## Current state (verified)

- The `dashboard.sections` slot exists (`src/features/dashboard/`, `src/app/[locale]/(app)/dashboard/page.tsx`).
- `defineSchedules` with per-organization timezone and settings exists (ADR-76).
- `can(ctx, key)` and module `permissions` exist (`src/shared/lib/auth/permissions.ts`).
- Raw SQL is blocked inside organization jobs (ADR-75); nested relation queries are not checked by the tenant-scope guard.
- No metrics, reports, charts or charting library exist.

## Illustrative examples

| Domain                     | Metric or list                                        | Notes                                                                             |
| -------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| Online shop                | gross margin by product, brand, category              | uses the latest effective purchase price                                          |
| Online shop                | stock rotation, non-moving products, stock-out risk   | needs daily stock snapshots                                                       |
| Sales team                 | deals without a next step, plan attainment per person | scoped: a person sees their own, a team lead the team                             |
| Sales team                 | "needs attention": below plan and a falling trend     | an attention-list rule with a reason per row                                      |
| Back office with documents | monthly revenue and probability-weighted future value | forward-looking: computed from dated future amounts and weights, not only history |

## Decisions

| #   | Question                               | Options                                                                                                       | Recommendation                                                                                                                                                                                                                                                                                                   |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Query mode                             | live only; materialized only; both per metric                                                                 | both: `mode: "live" \| "snapshot"`; snapshots refresh on `data-sync.run-finished`                                                                                                                                                                                                                                |
| M2  | Storage                                | same Postgres; separate analytics database                                                                    | same Postgres at first                                                                                                                                                                                                                                                                                           |
| M3  | Aggregation and the tenant-scope guard | Prisma `groupBy`; approved SQL with an architecture test for the `organization_id` filter; materialized views | approved SQL through one helper that injects the organization filter, plus an architecture test (architecture D3)                                                                                                                                                                                                |
| M4  | Row scopes below the organization      | none; `defineDataScope` in core; per domain module                                                            | `defineDataScope` in core (architecture D6), applied by every metric, report and MCP tool; a snapshot of a scoped metric keeps the scope columns (for example `ownerId`, `teamId`), otherwise the metric reads live                                                                                              |
| M5  | Charting library                       | to compare (bundle size, server rendering, accessibility)                                                     | Recharts (architecture D5, decided 2026-12-19); the plan's spike task confirms bundle size, server rendering and accessibility                                                                                                                                                                                                                                                                |
| M6  | Report output                          | HTML email only; channel-specific renderers                                                                   | one report model, renderers per channel (email HTML, Slack blocks, Teams adaptive card)                                                                                                                                                                                                                          |
| M7  | Forward-looking metrics                | historical aggregates only; also projections from dated future amounts                                        | both: a metric may read future-dated rows (for example payment schedules) with a weight column                                                                                                                                                                                                                   |
| M8  | Currency                               | single currency; amounts with a currency code and an organization base currency                               | currency code on every amount, base currency per organization, conversion through an exchange-rate adapter (`defineExchangeRateProvider`, architecture 3.8) at the transaction date                                                                                                                              |
| M9  | Calendar                               | calendar days only; business days through a calendar adapter; fiscal year setting                             | business days through `defineBusinessCalendar` (holidays per country as adapters), `fiscalYearStart` per organization for yearly periods                                                                                                                                                                         |
| M10 | Principal of a scheduled report        | one render for all recipients; a render per recipient                                                         | a render per recipient, under that recipient's context (organization, role, row scope); recipients may share one render only with an identical row scope and identical effective permissions on every metric in the report; a shared channel receives a report only when every member would get that same render |

## Open questions

1. Do reports need PDF or XLSX attachments (for example monthly reports)?
2. Is a metric's history (value over time) stored, or recomputed from source tables?
3. Who can create or edit thresholds: developers in code only, or organization admins in settings?
