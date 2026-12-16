# delivery module: mail, Slack and Teams channels for reports and alerts

Status: **draft** (research only, no code). Date: 2026-12-16, against `main` at `d0bf0921` (GatoJS 0.113.1).
Architecture: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md) (Polish), section 3.5.
Clients are named only "Klient A" (e-commerce) and "Klient B" (sales department and call center).

## Goals

- One contract for sending finished content to a channel: `defineDeliveryChannel({ id, send })`.
- The contract names no vendor. The first adapters are `mail` (wraps the existing `sendEmail`), `slack` and `teams`; other channels (Google Chat, a generic webhook, regional messengers) register through the same contract from a project or module.
- Recipients by role, user or channel address, configured per organization. Content is rendered per recipient by `reports` (metrics spec, M10); `delivery` never widens it. A channel address (Slack or Teams channel) may receive only content rendered for an unscoped audience.
- Idempotent sends (`reportKey:period:recipient:channel`) with retries and a `Delivery` record per send.
- Stage 2: interactive cards (approve, edit, reject with a reason) for Klient B.

## Non-goals

- Chat bots that answer questions (that is MCP or a later `ai` module).
- In-app notifications (a separate topic).

## Current state (verified)

- Mail in core: SMTP, Resend, console; `defineEmail`, `sendEmail`, queued delivery, `idempotencyKey` (`src/shared/lib/mail/`, ADR-18, ADR-64).
- Queued queue work through `jobs` with retries.
- No Slack, Teams or outbound webhook code.
- The queued task "Mail 1" (mail transport extension point) designs a similar pattern for mail providers; the two should share naming.

## Channel options

| Channel | Send only | Interactive (buttons) | Setup at the client |
| --- | --- | --- | --- |
| Slack | incoming webhook per channel | Slack app with a bot token and an interactivity endpoint (signed requests) | install the app in the workspace |
| Teams | webhook through Workflows (Power Automate) | Teams app with a bot (Azure Bot Service), adaptive cards with actions | tenant admin consent, Azure registration |

## Decisions

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| C1 | First version | webhooks only; apps from the start | webhooks only (stage 1), apps in stage 2 when Klient B confirms the channel |
| C2 | Where secrets live | env; per organization encrypted | per organization, encrypted with `encryption` |
| C3 | Relation to Mail 1 | separate contracts; shared transport contract | shared naming and registry shape; mail keeps its own API |
| C4 | Approval results | written straight to domain data; stored as proposals | stored as proposals (`accepted`, `rejected` with reason), applied by a domain command |

## Open questions

1. Slack or Teams first (decided per client; Klient B unknown)?
2. Do we need per-user direct messages, or channel messages are enough?
3. Message language: organization locale or recipient locale?
