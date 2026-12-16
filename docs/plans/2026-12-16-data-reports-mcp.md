# Data, reports and MCP: initial plan

Status: **initial** (before the specs are decided). Behaviors and mutations per task are written when each spec is accepted, as `gato-plan` requires; this file fixes the phases, order, estimates and who can do what.
Architecture: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md) (Polish). Specs: [data-sync](../specs/2026-12-16-data-sync.md), [metrics and reports](../specs/2026-12-16-metrics-and-reports.md), [delivery channels](../specs/2026-12-16-delivery-channels.md), [MCP](../specs/2026-11-28-mcp-module.md).
Clients are named only "Klient A" (e-commerce), "Klient B" (sales department and call center) and "Klient C" (advisory back-office, rewrite on GatoJS around May 2027).

Estimates are person-days for one person, tests included. **J**: suitable for a junior developer (intern) with review; **S**: needs a senior.

## Phase 0. Discovery before an offer (4 to 6 days, S)

- P0.1 Klient A: API access to the shop platform (orders, lines, discounts, promotions), ERP read access for stock and sales, history depth, currencies.
- P0.2 Klient B: call-center export format (recordings, metadata, record status), API or SFTP, status dictionary and client key; whether Slack/Teams, CRM data and a director view are in the first version; transcription vendor and volume.
- P0.3 Both: hosting region, LLM provider and region, data protection officer requirements, retention.
- Exit: answers to architecture sections 7 and 8; specs updated.

## Phase 1. data-sync (16 to 22 days)

| Task | Days | Who |
| --- | --- | --- |
| T1.1 Models `SyncSource`, `SyncCursor`, `SyncRun`; registry `defineConnectors` in `gato generate` | 3 to 4 | S |
| T1.2 Run engine on `jobs`: cursor, overlap, page transaction, `jobKey` per window | 3 to 4 | S |
| T1.3 Errors: permanent vs transient, `needs-attention`, rejected rows | 2 | S |
| T1.4 Admin view of sources and runs | 2 to 3 | J |
| T1.5 Example connector and its tests (fixture HTTP source) | 1 to 2 | J |
| T1.6 CSV/XLSX connector: upload, column mapping UI, row validation, related sheets, dry run, dedupe by an encrypted field's hash; can ship first, right after T1.1 and T1.2, because Klient C needs only this | 5 to 7 | J with S review |

## Phase 2. delivery (5 to 8 days)

| Task | Days | Who |
| --- | --- | --- |
| T2.1 Contract `defineDeliveryChannel`, `Delivery` model, idempotency key | 3 to 4 | S |
| T2.2 Slack incoming webhook channel | 1 to 2 | J |
| T2.3 Teams Workflows webhook channel | 1 to 2 | J |

## Phase 3. metrics and reports (13 to 17 days; 11 to 14 without T3.3)

| Task | Days | Who |
| --- | --- | --- |
| T3.1 Registry `defineMetrics`, live mode, permission check | 3 | S |
| T3.2 Snapshot mode, refresh on `data-sync.run-finished`, organization-filter SQL helper and architecture test | 3 to 4 | S |
| T3.3 `defineDataScope` (row scopes) if decision D8 puts it in core | 2 to 3 | S |
| T3.4 `defineReport`, thresholds, attention lists, schedule, delivery | 2 to 3 | S with J |
| T3.5 Charting spike and dashboard sections | 3 to 4 | J |

## Phase 4. MCP read-only (14 to 18 days)

Resume [the MCP spec](../specs/2026-11-28-mcp-module.md) with the changes in architecture section 3.6.

| Task | Days | Who |
| --- | --- | --- |
| T4.1 Spec refresh (Redis rate limit, read-only first, generated metric tools, audit of reads) | 1 | S |
| T4.2 Request principal (redo T0.1 on `main`), `authPlugins[]` (redo T0.2) | 2 to 3 | S |
| T4.3 OAuth provider, organization picker, consent, `.well-known` routes | 4 to 5 | S |
| T4.4 `/api/mcp`, tool registry, serializer, pagination in the database | 3 to 4 | S |
| T4.5 Generated tools from metrics and reports, audit channel `MCP`, rate limit | 2 to 3 | S |
| T4.6 Connected apps page, tool documentation | 2 | J |

## Phase 5. Klient A pack (22 to 32 days) and Phase 7. ordering recommendations (15 to 25 days)

Project modules in Klient A's project. Connectors: shop platform, ERP, delivery system (purchase prices). Canonical model; margin, rotation, non-moving, overstock, stock-out risk, frozen capital, promotion metrics; daily, weekly and monthly reports. Senior: connectors, margin rules, model (15 to 20). Junior: reports, dashboards, metric tests on sample data (7 to 12). Phase 7 (senior) needs at least a season of sales history and supplier lead times.

## Phase 6. Klient B pack (25 to 40 days)

Project modules in Klient B's project, scoped by the mockups: call-center and transcription connectors, calls and scorecards model, manager-configured scorecard, `ai` module (score with a quote and timestamp checked against the transcript, note, next contact, email draft), manager approval and corrections, 1:1 preparation, manager dashboard, callback list, row scopes. Senior: `ai`, quote verification, row scopes, data protection (18 to 28). Junior: dashboard widgets, callback list, list views (7 to 12). Slack/Teams cards, CRM data and a director view come in a second version (decision D4).

## Order and dependencies

```
P0 (both clients) -> P1 -> P2 -> P3 -> P4
                      P1 + P3 first version -> P5 or P6
                      P4 can run in parallel with P5/P6
```

Shared part (P1 to P4): 48 to 65 days (46 to 62 if row scopes stay out of core, decision D8).

If D8 keeps row scopes out of core, each project builds them in its domain module instead of T3.3: Klient B and Klient C each about 3 to 4 days (S), counted in their project, outside the shared total.

Klient C (rewrite around May 2027) needs from this plan: T1.1, T1.2 and T1.6 (import), T3.1 to T3.4 (row scopes and forward-looking metrics), mail delivery. Its other needs are in [business records](../specs/2026-12-16-business-records.md). GatoJS versions are planned per phase when the specs are accepted.
