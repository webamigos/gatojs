# Jobs Task 2: envelope, origins, job ids, enqueue port, memory runtime

Task 2 of [the jobs plan](2026-11-28-jobs-module.md), spec [§7.5, §7.6, §8.1, §9.1, §11.4, §14.1](../specs/2026-11-28-jobs-module.md).
Branch `feat/jobs-seam-enqueue`. Core only: no `bullmq`, no generator, no generated files.

## Decisions taken with the coordinator (2026-11-28)

- `moduleJobs` and `jobRuntimes` come from T3's server registry, which is not on `main` yet. T2 ships the logic as a
  factory, `createJobEnqueuer({ registry, runtimes })`; the app binding (one line, `export const enqueueJob =
createJobEnqueuer({ registry: () => …moduleJobs…, runtimes: () => jobRuntimes })`) lands in T3.
- The active span is read through a new `activeTraceContext()` in `@gatojs/observability` (core-owned, already depends on
  `@opentelemetry/api`); `src/` does not import `@opentelemetry/api` itself.
- The `jobs.failed` delivery flag (T13 sets it in the event bus) is an `AsyncLocalStorage` on `globalThis` under a
  `Symbol.for` key, like the tenant-scope stores, with a two-module-copies test.

## Files and signatures

`packages/observability/src/active-trace-context.ts` (exported from `index.ts`):

```ts
export interface TraceCarrier {
  traceparent: string;
  tracestate?: string;
}
export function activeTraceContext(): TraceCarrier | null;
```

`null` without an active span or with an invalid span context. `traceparent` is
`00-<32 hex traceId>-<16 hex spanId>-<2 hex traceFlags>`; `tracestate` only when the span's trace state serializes to a
non-empty string. Independent of the registered propagator.

`src/shared/lib/jobs/runtime.ts`:

```ts
export interface JobOrigin { organizationId: string | null; actorUserId: string | null; serviceMode: boolean; reason?: string }
export interface JobOutboxEntry {
  job: string; organizationId: string | null; envelope: JobEnvelope;
  keyHash: string | null; coalesceKey: string | null; traceparent: string | null; delayMs: number;
}
export interface JobRuntime { enqueue(entry: JobOutboxEntry, options: { tx?: unknown }): Promise<JobEnqueueResult> }
export class JobsUnavailableError extends Error   // name "JobsUnavailableError", message "jobs module is not installed or disabled"
export class JobPayloadError extends Error        // name "JobPayloadError"
export class JobOptionsError extends Error        // name "JobOptionsError"
export class JobFailure extends Error             // name "JobFailure"; constructor(message, { retryable }); readonly retryable: boolean
export class JobTimeoutError extends Error        // name "JobTimeoutError"
```

`src/shared/lib/jobs/origin.ts`:

```ts
export function jobOrigin(source: OrgContext | DomainEvent): JobOrigin; // type-only imports, no next/* at run time
export function systemOrigin(reason: string, actorUserId?: string): JobOrigin;
```

`OrgContext` → `{ organizationId, actorUserId: userId, serviceMode }`; `DomainEvent` →
`{ organizationId, actorUserId, serviceMode }` (exactly those keys, nothing else copied). `systemOrigin("x")` →
`{ organizationId: null, actorUserId: null, serviceMode: false, reason: "x" }`.

`src/shared/lib/jobs/envelope.ts`:

```ts
export const envelopeSchema; // strict z.object, §7.6
export type JobEnvelope = z.infer<typeof envelopeSchema>;
export function buildEnvelope(origin: JobOrigin, payload: Record<string, unknown>,
  meta: { trace: TraceCarrier | null; cause: "jobs.failed" | null }): JobEnvelope;
export function parseEnvelope(job: { name: string; definition: { scope: JobScope; payload: JobPayloadSchema } },
  data: unknown): { envelope: JobEnvelope; payload: Record<string, unknown> };
export class JobPayloadMismatchError extends Error // name "JobPayloadMismatchError", message "payload does not match <job> v1"
```

Envelope: `{ v: 1, organizationId: string | null, actorUserId: string | null, serviceMode: boolean,
cause: "jobs.failed" | null, trace: { traceparent: string, tracestate?: string } (strict) | null,
failedReportedAt: string | null, payload: object }`, strict (an unknown top-level key fails). `buildEnvelope` sets
`failedReportedAt: null` and never copies `reason`. `parseEnvelope` throws `JobPayloadMismatchError` when the envelope
fails the schema, when the payload fails the job's schema, when an `organization` job has `organizationId: null`, or a
`system` job has a string `organizationId`. The error message never contains payload values.

`src/shared/lib/jobs/job-id.ts`:

```ts
export function jobKeyHash(
  job: string,
  organizationId: string | null,
  key: string,
): string;
```

`<job>-` + the first 40 hex characters of `sha256(JSON.stringify([job, organizationId, key]))` (UTF-8, lowercase hex).

`src/shared/lib/jobs/cause.ts`:

```ts
export type JobCause = "jobs.failed";
export function runAsJobsFailedDelivery<T>(fn: () => T): T;
export function currentJobCause(): JobCause | null;
```

Store on `globalThis[Symbol.for("gatojs.jobs-cause")]`.

`src/shared/lib/jobs/enqueue.ts`:

```ts
export interface JobEnqueuerSource {
  registry: () => JobRegistry;
  runtimes: () => readonly JobRuntime[];
}
export type EnqueueJob = (
  origin: JobOrigin,
  name: string,
  payload: unknown,
  options?: JobEnqueueOptions,
) => Promise<JobEnqueueResult>;
export function createJobEnqueuer(source: JobEnqueuerSource): EnqueueJob;
```

Order inside the returned function, each step before any later one:

1. options: `coalesceKey` together with `delayMs` → `JobOptionsError`; `delayMs` not a non-negative integer →
   `JobOptionsError`; `jobKey` or `coalesceKey` an empty string → `JobOptionsError`;
2. `registry().job(name)` undefined → `JobPayloadError("unknown job <name>")`;
3. scope against origin: `organization` job with `organizationId: null` → `JobPayloadError("<name> is an organization
job and needs an organization origin")`; `system` job with a string `organizationId` → `JobPayloadError("<name> is a
system job and needs a system origin")`;
4. payload parsed with the job's schema (strip: unknown keys, `organizationId` included, dropped); failure →
   `JobPayloadError("payload does not match <name>")` (no values in the message);
5. `runtimes()` empty → `JobsUnavailableError`;
6. envelope from the origin, the parsed payload, `trace: activeTraceContext()`, `cause: currentJobCause()`;
7. `runtimes()[0].enqueue(entry, { tx: options.tx })` with `keyHash = jobKey ? jobKeyHash(name, org, jobKey) : null`,
   `coalesceKey = coalesceKey ? jobKeyHash(name, org, coalesceKey) : null`, `traceparent = envelope.trace?.traceparent
?? null`, `delayMs = options.delayMs ?? 0`; its result is returned unchanged.

`src/shared/lib/jobs/testing.ts`:

```ts
export interface MemoryJobRun {
  job: string;
  jobId: string;
  status: "completed" | "failed";
  attempts: number;
  error: unknown;
}
export interface MemoryJobRuntime extends JobRuntime {
  readonly entries: readonly JobOutboxEntry[];
  drain(): Promise<readonly MemoryJobRun[]>;
}
export function createMemoryJobRuntime(options: {
  registry: JobRegistry;
  timezone?: string;
}): MemoryJobRuntime;
export function createTestJobContext(options?: {
  organizationId?: string;
  actorUserId?: string | null;
  serviceMode?: boolean;
  timezone?: string;
}): JobContext<JobScope> & {
  readonly enqueued: readonly {
    name: string;
    payload: unknown;
    options: JobEnqueueOptions | undefined;
  }[];
  readonly stages: readonly string[];
};
```

Memory runtime:

- `enqueue` records the entry and returns `{ outboxId: <uuid>, duplicate: false }`; a second entry with the same non-null
  `keyHash` is not recorded and returns the first entry's `outboxId` with `duplicate: true`.
- `drain()` runs every pending entry in enqueue order, including entries enqueued while draining, until none is left:
  `parseEnvelope` on a JSON round trip of the envelope, the registry's handler, a frozen context, and for an
  `organization` job the handler inside `runInOrganizationScope(organizationId, …)`. Attempts:
  `definition.attempts ?? 3`; a thrown error is retried until attempts run out; `JobFailure` with `retryable: false`
  stops at once. A `JobPayloadMismatchError` fails the job without running the handler. A drained entry is not run again
  by a later `drain()`.
- Context: `organizationId` from the envelope (key absent for `system` jobs), `actorUserId`, `serviceMode` from the
  envelope, `timezone` from the option (default `"UTC"`), `jobId` = `keyHash ?? outboxId`, `attempt` 1-based,
  `maxAttempts`, a live `signal`, `log` = the app logger, `progress` resolves, `enqueue(name, payload, options)` enqueues
  into the same runtime with the running job's origin.

`createTestJobContext`: frozen; `enqueue` records `{ name, payload, options }` and resolves `{ outboxId:
"test-outbox-<n>", duplicate: false }` (n from 1); `progress(stage)` records the stage. Defaults: `actorUserId: null`,
`serviceMode: false`, `timezone: "UTC"`, `jobId: "test-job"`, `attempt: 1`, `maxAttempts: 1`. Without `organizationId`
the context has no `organizationId` key.

`src/shared/lib/jobs/index.ts` exports all of the above except `testing.ts` (imported by path, so production bundles do
not pull it). `kit/modules/core.json`: minor bump.

## Behaviours

- `jobOrigin({ userId: "u1", organizationId: "org-a", orgRole: "owner", userRole: "user", serviceMode: false })` →
  `{ organizationId: "org-a", actorUserId: "u1", serviceMode: false }` (toEqual, exact).
- `jobOrigin({ name: "uploads.deleted", organizationId: "org-a", actorUserId: "u2", serviceMode: true, payload: {} })`
  → `{ organizationId: "org-a", actorUserId: "u2", serviceMode: true }`.
- `systemOrigin("nightly")` → `{ organizationId: null, actorUserId: null, serviceMode: false, reason: "nightly" }`;
  `systemOrigin("x", "admin-1")` → `actorUserId: "admin-1"`.
- registry with `invoices.render-pdf` (`organization`, payload `z.object({ invoiceId: z.string() })`):
  `enqueueJob(jobOrigin(ctxA), "invoices.render-pdf", { invoiceId: "i1", organizationId: "org-b" })` with the memory
  runtime, `drain()` → handler payload `{ invoiceId: "i1" }`, `ctx.organizationId === "org-a"`, and the recorded
  entry's `envelope.payload` is `{ invoiceId: "i1" }`, `entry.organizationId === "org-a"`.
- an `organization` job with `systemOrigin("x")` → `JobPayloadError` whose message contains `organization`; a `system`
  job with an organization origin → `JobPayloadError` whose message contains `system`; runtime not called in both.
- `jobKeyHash("x.y", "org-a", "k1")` → the literal computed by hand from the formula above (pinned in the test); no `:`;
  `"org-b"` → a different literal; `jobKeyHash("x.y", null, "1")` → a literal that is not all digits; length
  `"x.y-".length + 40`.
- `enqueueJob(…, { jobKey: "k1" })` → `entry.keyHash === jobKeyHash literal for (job, org, "k1")`; the same key from
  another organization → a different `keyHash`; `coalesceKey: "c"` → `entry.coalesceKey` is the hash literal, not `"c"`.
- empty `runtimes` → `JobsUnavailableError` with message `jobs module is not installed or disabled`.
- `parseEnvelope` of a valid envelope with `v: 2` → `JobPayloadMismatchError` with message
  `payload does not match x.y v1`; an extra top-level key → same; a payload with a key the job's schema strips →
  `payload` without that key; a payload failing the schema → `JobPayloadMismatchError`, message contains no payload
  value; an organization job's envelope with `organizationId: null` → mismatch.
- with an active span (an in-memory exporter on a `BasicTracerProvider` with an `AsyncLocalStorageContextManager`) the
  entry's `envelope.trace.traceparent` equals `00-<traceId>-<spanId>-01` of that span, `entry.traceparent` the same, and
  `envelope.payload` has no `trace` key; without a span `envelope.trace === null` and `entry.traceparent === null`.
- `activeTraceContext()` without a span → `null`; inside a span with trace state `a=1` → `tracestate: "a=1"`; without
  trace state → no `tracestate` key.
- `{ coalesceKey: "c", delayMs: 1000 }` → `JobOptionsError`, runtime not called; `{ coalesceKey: "c" }` and
  `{ delayMs: 1000 }` each accepted (`entry.delayMs === 1000`, default `0`); `delayMs: -1` and `1.5` → `JobOptionsError`.
- payload failing its schema → `JobPayloadError`, runtime not called.
- `options.tx` is passed to the runtime as `{ tx }`; the runtime's `{ outboxId, duplicate }` is returned as is.
- inside `runAsJobsFailedDelivery(() => enqueueJob(…))` the envelope has `cause: "jobs.failed"`; outside, `null`;
  after the callback returns, `currentJobCause()` is `null` again; two module copies (`vi.resetModules`) share the flag.
- memory runtime: a handler throwing twice with `attempts: 3` runs three times, status `completed`, `attempts: 3`;
  `JobFailure("x", { retryable: false })` runs once, status `failed`; a handler always throwing with default attempts
  runs 3 times; `ctx.attempt` is 1, 2, 3 across the retries.
- memory runtime: same `keyHash` enqueued twice → one entry, second result `duplicate: true` with the first `outboxId`.
- memory runtime: an organization job's handler runs inside the organization scope (`currentOrganizationScope()` is
  `"org-a"`); a system job's does not (`undefined`) and its ctx has no `organizationId` key.
- memory runtime: `ctx.enqueue` from a running organization job enqueues with the job's organization and the child runs
  in the same `drain()`.
- `createTestJobContext({ organizationId: "org-a" })` → `ctx.organizationId === "org-a"`, `Object.isFrozen(ctx)`;
  `ctx.enqueue("a.b", { x: 1 })` → resolves `{ outboxId: "test-outbox-1", duplicate: false }` and `ctx.enqueued`
  has the call.

## Mutations to kill

organization taken from the payload; strip replaced by passthrough; organization left out of the key hash; scope check
inverted; trace written into the payload; coalesce/delay check removed; payload parsed after the runtime call; cause
ignored; strict envelope made loose; `v` check removed; retry loop stopping one attempt early; non-retryable failure
retried; organization scope not set around the handler.

## Gates

Test-writer red run plus `npx tsc --noEmit -p tsconfig.json`; `npm run test:mutation:task -- <changed production
files>` and `npm run test:mutation:gate`; `wa kit sync`, `wa generate`, `git diff --exit-code`; one `npm run verify`.
