# delivery module: mail, Slack and Teams channels for reports and alerts

Status: draft (research only, no code). Date: 2026-12-16, against `main` at `e5f966a7` (GatoJS 0.114.0, core 0.71.0).
Architecture: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md), section 3.5.
Plan: [`docs/plans/2026-12-16-data-reports-mcp.md`](../plans/2026-12-16-data-reports-mcp.md), phase 2.

## Goals

- One contract for sending finished content to a channel: `defineDeliveryChannel({ id, send })`.
- The contract names no vendor. The first adapters are `mail` (wraps the existing `sendEmail`), `slack` and `teams`; other channels (Google Chat, a generic webhook, regional messengers) register through the same contract from a project or module.
- Recipients by role, user or channel address, configured per organization. Content is rendered per recipient by `reports` ([metrics and reports spec](2026-12-16-metrics-and-reports.md), M10); `delivery` never widens it. A channel address (Slack or Teams channel) receives a report only under the M10 rule: every member of the channel would get that same render (same row scope and same metric permissions).
- Idempotent sends (`organizationId:reportKey:period:recipient:channel`) with retries and a `Delivery` record per send that stores `organizationId`. A send recorded as `sent` is never retried; a send whose outcome is unknown (for example a Slack incoming webhook accepted the request but the response was lost, and the webhook returns no message id to reconcile) is marked `unknown`, not retried automatically, and shown to admins with a manual resend. Exactly-once is not promised for channels without a confirmation id.
- Stage 2: interactive cards (approve, edit, reject with a reason).

## Non-goals

- Chat bots that answer questions (that is MCP or a later `ai` module).
- In-app notifications (a separate topic).

## Current state (verified)

- Mail in core (exists): SMTP, Resend, console; `defineEmail`, `sendEmail`, queued delivery, `idempotencyKey` (`src/shared/lib/mail/`, ADR-18, ADR-64, ADR-93, ADR-94).
- Queued work through `jobs` with retries (exists).
- No Slack, Teams or outbound webhook code.
- A mail transport extension point (pluggable mail providers) is planned separately; the two should share naming.

## Channel options

| Channel | Send only                                  | Interactive (buttons)                                                      | Setup in the customer's workspace        |
| ------- | ------------------------------------------ | -------------------------------------------------------------------------- | ---------------------------------------- |
| Slack   | incoming webhook per channel               | Slack app with a bot token and an interactivity endpoint (signed requests) | install the app in the workspace         |
| Teams   | webhook through Workflows (Power Automate) | Teams app with a bot (Azure Bot Service), adaptive cards with actions      | tenant admin consent, Azure registration |

## Decisions

| #   | Question                                       | Options                                              | Recommendation                                                                        |
| --- | ---------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| C1  | First version                                  | webhooks only; apps from the start                   | webhooks only (stage 1), apps in stage 2 when a project needs interactive cards       |
| C2  | Where secrets live                             | env; per organization encrypted                      | per organization, encrypted with `encryption`                                         |
| C3  | Relation to the mail transport extension point | separate contracts; shared transport contract        | shared naming and registry shape; mail keeps its own API                              |
| C4  | Approval results                               | written straight to domain data; stored as proposals | stored as proposals (`accepted`, `rejected` with reason), applied by a domain command |

## Open questions

1. ~~Slack or Teams first for interactive cards (architecture D10)?~~ Decided 2026-12-19: Slack first, Teams as the second adapter.
2. Do we need per-user direct messages, or are channel messages enough?
3. Message language: organization locale or recipient locale?
