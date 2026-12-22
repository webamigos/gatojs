# ADR-41: Sensitive data is redacted before an audit entry is written; the module has no retention

**Status:** Accepted (amended 2026-12-22: the title is out of date; the module now has a retention schedule, off by default, see the amendment under Decision)
**Date:** 2026-10-29 (redaction widened 2026-10-29 and 2026-10-30)
**Decided by:** Jakub (plan 3 spec, §5, "Settled": sensitive fields recursively replaced with `"[REDACTED]"`; §2: retention out of scope); the author of the plan 3 spec (the list of sensitive keys); widening the match and `toJSON` handling: fixes from the review of PR #6 (commits `012fe4d` and `3746be8`)

## Context

An audit entry stores the state before and after a change (`oldData`, `newData`). Code that calls `trackAudit` may pass an object with a password, token or API key, and the audit log is read by the organization's owner and admin. The log grows without end while there is no background-job mechanism.

## Decision

- The `audit-logs` sink (`writeAuditLog` in `src/features/audit-logs/services/write-audit-log.ts`) passes `oldData` and `newData` through `redactSensitive` (`src/features/audit-logs/services/redact.ts`) before writing.
- A key is sensitive when, after lowercasing and removing `-` and `_`, it contains one of the fragments: `password`, `secret`, `token`, `apikey`, `authorization`, `cookie`, `privatekey`, `hashedkey`. Its value is replaced with `"[REDACTED]"`.
- Redaction descends recursively through objects and arrays. An object with a `toJSON` method is redacted on the result of that method, that is on what `JSON.stringify` would write.
- The module does not delete old entries. Retention (cleaning entries older than 60 days) is a non-goal in the plan 3 spec and was to come with the `worker` module.
  **Amendment (2026-12-22):** retention now exists as the schedule `audit-logs.prune-daily`, which deletes organization and account rows older than 365 days by default. It needs the `jobs` module and is off by default, so while the schedule is off the tables still grow without bound. The statements about retention under Consequences and Enforcement are corrected to match.

## Rejected alternatives

An exact key list compared case-insensitively (the first version in plan 3 spec, §5), replaced by fragment matching in review. The reason is not recorded; the effect is that keys such as `userPassword` or `x-api-key` are redacted too.

## Consequences

- Redaction by key name will not catch a secret under a neutral name (for example `value`) or in a bare string. Do not pass such data to `trackAudit`.
- Keys that merely contain a fragment (for example `tokenCount`) are redacted too.
- The `audit_logs` table grows without bound unless the `audit-logs.prune-daily` schedule is on (amended 2026-12-22). Deleting an organization deletes its entries (`onDelete: Cascade`), and deleting a user leaves entries with an empty `userId` (`SetNull`).

## Enforcement

- `src/features/audit-logs/services/__tests__/redact.test.ts` and `write-audit-log.integration.test.ts`.
- Mutation gate: `src/features/audit-logs/services/` on the `critical` list ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- Retention (amended 2026-12-22): `src/features/audit-logs/__tests__/jobs.test.ts` (the schedule, off by default) and the `prune-*` and `dispatch-audit-log-pruning` tests in `src/features/audit-logs/services/__tests__/`.

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §2 and §5; [plan 3](../plans/2026-10-29-wa-kit-plan-3-modules.md), "Review Focus" item 4; commits `012fe4d` and `3746be8`.
