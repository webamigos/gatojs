# ADR-18: Mail is sent through SMTP, then Resend, then only a log line

**Status:** Partly superseded by [ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md): `MAIL_PROVIDER` (`smtp`, `resend`, `console`) now chooses the provider explicitly, SMTP can be set through `SMTP_HOST` and related variables, and the note that production requires `RESEND_API_KEY` no longer holds. The detection order with an empty `MAIL_PROVIDER` (SMTP, then Resend, then a log) stays.
**Date:** 2026-10-26
**Decided by:** the author of plan 1 (the mailer and infrastructure tasks); the design doc left the choice of a local mail server to the executor (§10)

## Context

In production, mail is sent by Resend. Locally and in e2e tests the app must work without a Resend account, and e2e tests must read the mail content (the invitation link, password reset).

## Decision

`sendTransactionalEmail` in `src/shared/lib/mailer.ts` chooses the way to send in this order:

1. `SMTP_URL` is set: send through SMTP (nodemailer). Locally and in e2e this is mailpit from `docker-compose.yml`, a local mail server that collects mails and shows them in the browser.
2. Only `RESEND_API_KEY` is set: send through Resend.
3. Neither: the mail is not sent, and `logger.info` records the recipient and the subject.

A send failure does not throw: the function logs the error (with the address masked) and returns `{ error }`.

## Rejected alternatives

None recorded. The design doc §3 names only Resend; SMTP and the log were added by plan 1 "so it works locally and in e2e without Resend".

## Consequences

- With both set, `SMTP_URL` wins over `RESEND_API_KEY` also in production ([ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md) makes production stricter).
- A failed welcome mail does not undo an invitation: `inviteUserCommand` returns success with a `mail-failed` warning.

## Enforcement

- `src/shared/lib/__tests__/mailer.test.ts` (SMTP takes precedence over Resend, a log without keys, errors returned instead of thrown) and `packages/env/src/__tests__/mail.test.ts`.
- E2E reads mail from mailpit (`e2e/helpers.ts`); `.github/workflows/e2e.yml` starts mailpit as a service and sets `SMTP_URL`.

## Sources

- [Plan 1](../plans/2026-10-26-wa-kit-plan-1-core.md) (the `mailer.ts` task and the infrastructure task); `AGENTS.md`, "Mail"; commits `376a80f` and `4219061`.
