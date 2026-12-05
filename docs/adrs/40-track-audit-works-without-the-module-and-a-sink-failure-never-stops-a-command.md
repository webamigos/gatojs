# ADR-40: `trackAudit` in the core works without the module; `auditSinks`; a sink failure does not stop a command

**Status:** Accepted
**Date:** 2026-10-29
**Decided by:** Jakub (plan 3 spec, §5, "Settled": a core seam, a no-op without the module, never throws, no `"use server"`); the author of the plan 3 spec (§8: implementation through an optional module file collected by the generator); the plan 3 executor (the file name `audit-sink.ts`)

## Context

Core, module and project code should record audit events unconditionally, without checking whether the project has the `audit-logs` module. In the source repository (an earlier Web Amigos project) the write function lived in a `"use server"` file, so a client could append an entry itself (an anti-goal in plan 3 spec, §2).

## Decision

- `src/shared/lib/audit.ts` (a core file, with no `"use server"`) exports `trackAudit(event)` and `auditActor(context)`. `trackAudit` calls each sink from `auditSinks` (a registry in `src/modules.generated.ts`) in turn. With no sinks it does nothing.
- A sink is the export `auditSink` of a file `src/features/<x>/audit-sink.ts`, which `wa generate` collects into `auditSinks`. In GatoJS the only sink is `audit-logs`, which writes the entry to the `audit_logs` table.
- A sink error (also a synchronous exception) is caught and logged as `trackAudit failed` with the action name; later sinks are still called, and `trackAudit` never throws.
- `auditActor(context)` builds `organizationId`, `actorUserId` and `serviceMode` from the `OrgContext`, so a superadmin's entry in service mode is marked.

## Rejected alternatives

- Writing audit in a server action reachable from the client (an anti-goal, plan 3 spec, §2).
- A conditional call depending on the presence of the module in every place of the code (a goal in the spec: call unconditionally).

## Consequences

- Code calls `trackAudit` after a successful data write. Without the `audit-logs` module the call writes nothing and reports no error.
- A failed entry write does not undo the operation and does not reach the user; it shows only in the logs ([ADR-15](15-logging-goes-through-opentelemetry-instead-of-pino.md)).
- A sink receives the event before redaction: redaction is done by the `audit-logs` sink ([ADR-41](41-audit-entries-are-redacted-before-writing-and-the-module-has-no-retention.md)). A custom sink must take care of it itself.
- Organization membership events are no longer recorded by hooks inside `audit-logs` but by subscribers to domain events ([ADR-42](42-organization-events-are-caught-by-better-auth-hooks.md), [ADR-61](61-domain-events-run-subscribers-after-success.md)).

## Enforcement

- `src/shared/lib/__tests__/audit.test.ts` (a throwing sink does not make `trackAudit` throw, the next sink is called, the error is logged; "does not contain the use server directive").
- Registry: `packages/gato-cli/src/generate/__tests__/generate-rendering.test.ts` (a module with only `audit-sink.ts` lands in `auditSinks` and not in the client), in the CLI gate.
- Mutation gate: `src/shared/lib/audit.ts` and `src/features/audit-logs/services/` are on the `critical` list in `mutation-gate.json` ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- Calling `trackAudit` after each data change: convention only.

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §2, §5 and §8; commits `c8a0ffd`, `33b4edc` and `c8b5f74`.
