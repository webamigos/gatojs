# metrics and reports modules: one definition per metric, scheduled reports, dashboards

Status: **draft** (research only, no code). Date: 2026-12-16, against `main` at `d0bf0921` (GatoJS 0.113.1).
Architecture: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md) (Polish), sections 3.3 and 3.4.
Clients are named only "Klient A" (e-commerce), "Klient B" (sales department and call center) and "Klient C" (advisory back-office, planned rewrite on GatoJS).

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

- `dashboard.sections` server slot receives `organizationId` (`src/features/dashboard/`).
- `defineSchedules` with per-organization timezone and settings (ADR-76).
- `can(ctx, key)` and module `permissions` (`src/shared/lib/auth/permissions.ts`).
- Raw SQL is blocked inside organization jobs (ADR-75); nested relation queries are not checked by the tenant-scope guard.
- No metrics, reports, charts or charting library exist.

## Examples from client requirements

| Client | Metric or list | Notes |
| --- | --- | --- |
| A | gross margin by product, brand, category | uses the latest effective purchase price (after promotions and free goods) |
| A | rotation, non-moving products, overstock, stock-out risk | needs daily stock snapshots |
| A | frozen capital in stock | stock snapshot x current purchase price |
| A | promotion effectiveness | needs promotion periods from the shop platform |
| B | call quality score per salesperson, team and scorecard item | from AI scorecards approved or corrected by a manager |
| B | formal compliance per day against a 99% target | compliance flags from the scorecard |
| B | "needs attention": below plan and falling trend, or compliance under 99% | rule seen in the mockups |
| B | top objections and their trend, who handles which objection well | objection tags from the AI analysis |
| B | lead-list effectiveness: loaded, called, sold, conversion, top objection | call-center records per list |
| B | training effect before and after, per person | trainer view in the mockups |
| B | plan attainment per salesperson | plan per person |
| C | monthly revenue and probability-weighted value (technical fee, success fee, deposit) | forward-looking: computed from payment dates and probabilities, not only history; one definition settles "contracts or orders" |

## Decisions

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| M1 | Query mode | live only; materialized only; both per metric | both: `mode: "live" \| "snapshot"`; snapshots refresh on `data-sync.run-finished` |
| M2 | Storage | same Postgres; separate analytics database | same Postgres at first |
| M3 | Aggregation and the tenant-scope guard | Prisma `groupBy`; approved SQL with an architecture test for the `organization_id` filter; materialized views | approved SQL through one helper that injects the organization filter, plus an architecture test |
| M4 | Row scopes below the organization (Klient B) | none; `defineDataScope` in core; per domain module | `defineDataScope` in core, applied by every metric, report and MCP tool; a snapshot of a scoped metric keeps the scope columns (for example `ownerId`, `teamId`), otherwise the metric reads live |
| M5 | Charting library | to compare (bundle size, server rendering, accessibility) | decide in the plan's spike task |
| M7 | Forward-looking metrics | historical aggregates only; also projections from dated future amounts | both: a metric may read future-dated rows (for example payment schedules) with a weight column |
| M8 | Currency | single currency; amounts with a currency code and an organization base currency | currency code on every amount, base currency per organization, conversion through an exchange-rate adapter (`defineExchangeRateProvider`, architecture 3.8) at the transaction date |
| M9 | Calendar | calendar days only; business days through a calendar adapter; fiscal year setting | business days through `defineBusinessCalendar` (holidays per country as adapters), `fiscalYearStart` per organization for yearly periods |
| M10 | Principal of a scheduled report | one render for all recipients; a render per recipient | a render per recipient, under that recipient's context (organization, role, row scope); recipients with an identical scope may share one render; shared channels only for unscoped reports or channels whose members all share the scope |
| M6 | Report output | HTML email only; channel-specific renderers | one report model, renderers per channel (email HTML, Slack blocks, Teams adaptive card) |

## Open questions

1. Do reports need PDF or XLSX attachments (monthly reports for Klient A)?
2. Is a metric's history (value over time) stored, or recomputed from source tables?
3. Who can create or edit thresholds: developers in code only, or organization admins in settings?
