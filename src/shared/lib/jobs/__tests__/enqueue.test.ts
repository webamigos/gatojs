// @vitest-environment node
import {
  context,
  createTraceState,
  trace,
  TraceFlags,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runAsJobsFailedDelivery } from "../cause";
import type {
  JobEnqueueOptions,
  JobEnqueueResult,
  JobMap,
} from "../define-jobs";
import { createJobEnqueuer } from "../enqueue";
import { jobOrigin, systemOrigin } from "../origin";
import { createJobRegistry, type JobRegistry } from "../registry";
import {
  JobOptionsError,
  JobPayloadError,
  JobsUnavailableError,
  type JobOrigin,
  type JobOutboxEntry,
  type JobRuntime,
} from "../runtime";

const ORG_A: JobOrigin = {
  organizationId: "org-a",
  actorUserId: "u1",
  serviceMode: false,
};

const ORG_B: JobOrigin = {
  organizationId: "org-b",
  actorUserId: "u7",
  serviceMode: false,
};

const CONTEXT_A: OrgContext = {
  userId: "u1",
  organizationId: "org-a",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

const RENDER_PDF_K1_ORG_A =
  "invoices.render-pdf-9e66dc466cf1387de5f44d395be6d6739cbfad26";
const RENDER_PDF_K1_ORG_B =
  "invoices.render-pdf-8c95e004707b62fb04c7a35ee3c053c22fbf45c0";
const RENDER_PDF_C_ORG_A =
  "invoices.render-pdf-d765a584fc1dc1c9ef5f4d93011b01cff7ebc104";
const PRUNE_K1_SYSTEM =
  "maintenance.prune-0ef381fcad849d711178a5a18e8d5070d4d48604";

function buildRegistry(): JobRegistry {
  return createJobRegistry({
    jobs: [
      {
        module: "invoices",
        value: {
          "invoices.render-pdf": {
            scope: "organization",
            payload: z.object({ invoiceId: z.string() }),
            run: () => undefined,
          },
        } as unknown as JobMap,
      },
      {
        module: "maintenance",
        value: {
          "maintenance.prune": {
            scope: "system",
            payload: z.object({ olderThanDays: z.number() }),
            run: () => undefined,
          },
        } as unknown as JobMap,
      },
    ],
    schedules: [],
  });
}

interface RecordingRuntime extends JobRuntime {
  readonly calls: { entry: JobOutboxEntry; options: { tx?: unknown } }[];
}

function recordingRuntime(
  result: JobEnqueueResult = { outboxId: "outbox-1", duplicate: false },
): RecordingRuntime {
  const calls: { entry: JobOutboxEntry; options: { tx?: unknown } }[] = [];
  return {
    calls,
    enqueue: async (entry, options) => {
      calls.push({ entry, options });
      return result;
    },
  };
}

function setup(runtimes: JobRuntime[] = [recordingRuntime()]) {
  const registry = buildRegistry();
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => runtimes,
  });
  return { enqueueJob, runtimes };
}

function onlyEntry(runtime: JobRuntime): JobOutboxEntry {
  const { calls } = runtime as RecordingRuntime;
  expect(calls).toHaveLength(1);
  return calls[0].entry;
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

async function expectOptionsError(options: JobEnqueueOptions) {
  const runtime = recordingRuntime();
  const { enqueueJob } = setup([runtime]);

  const error = await rejection(
    enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }, options),
  );

  expect(error).toBeInstanceOf(JobOptionsError);
  expect(error.name).toBe("JobOptionsError");
  expect(runtime.calls).toHaveLength(0);
}

describe("createJobEnqueuer: wpis outboxu", () => {
  it("job organizacji bez opcji daje pełny wpis z kopertą v1 i zwraca wynik runtime'u", async () => {
    const runtime = recordingRuntime({
      outboxId: "outbox-7",
      duplicate: false,
    });
    const { enqueueJob } = setup([runtime]);

    const result = await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
    });

    expect(result).toStrictEqual({ outboxId: "outbox-7", duplicate: false });
    expect(onlyEntry(runtime)).toStrictEqual({
      job: "invoices.render-pdf",
      organizationId: "org-a",
      envelope: {
        v: 1,
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        cause: null,
        trace: null,
        failedReportedAt: null,
        payload: { invoiceId: "i1" },
      },
      keyHash: null,
      coalesceKey: null,
      traceparent: null,
      delayMs: 0,
    });
  });

  it("organizationId w payloadzie jest odrzucany, organizacja pochodzi z pochodzenia", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(jobOrigin(CONTEXT_A), "invoices.render-pdf", {
      invoiceId: "i1",
      organizationId: "org-b",
    });

    const entry = onlyEntry(runtime);
    expect(entry.organizationId).toBe("org-a");
    expect(entry.envelope.organizationId).toBe("org-a");
    expect(entry.envelope.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("nieznane klucze payloadu są usuwane", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
      secret: "s3cr3t",
    });

    expect(onlyEntry(runtime).envelope.payload).toStrictEqual({
      invoiceId: "i1",
    });
  });

  it("job systemowy z systemOrigin ma organizationId null i nie kopiuje reason", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(systemOrigin("nightly", "admin-1"), "maintenance.prune", {
      olderThanDays: 30,
    });

    expect(onlyEntry(runtime)).toStrictEqual({
      job: "maintenance.prune",
      organizationId: null,
      envelope: {
        v: 1,
        organizationId: null,
        actorUserId: "admin-1",
        serviceMode: false,
        cause: null,
        trace: null,
        failedReportedAt: null,
        payload: { olderThanDays: 30 },
      },
      keyHash: null,
      coalesceKey: null,
      traceparent: null,
      delayMs: 0,
    });
  });

  it("tryb serwisowy pochodzenia trafia do koperty", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      { organizationId: "org-a", actorUserId: "sa-1", serviceMode: true },
      "invoices.render-pdf",
      { invoiceId: "i1" },
    );

    expect(onlyEntry(runtime).envelope.serviceMode).toBe(true);
    expect(onlyEntry(runtime).envelope.actorUserId).toBe("sa-1");
  });

  it("tx trafia do runtime'u jako { tx }", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);
    const tx = { transaction: "t1" };

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }, { tx });

    expect(runtime.calls[0].options.tx).toBe(tx);
  });

  it("bez tx runtime dostaje tx undefined", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });

    expect(runtime.calls[0].options).toEqual({ tx: undefined });
  });

  it("wynik duplicate true z runtime'u wraca bez zmian", async () => {
    const runtime = recordingRuntime({
      outboxId: "outbox-first",
      duplicate: true,
    });
    const { enqueueJob } = setup([runtime]);

    await expect(
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }),
    ).resolves.toStrictEqual({ outboxId: "outbox-first", duplicate: true });
  });

  it("przy dwóch runtime'ach wpis dostaje tylko pierwszy", async () => {
    const first = recordingRuntime();
    const second = recordingRuntime({ outboxId: "other", duplicate: false });
    const { enqueueJob } = setup([first, second]);

    const result = await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
    });

    expect(result).toStrictEqual({ outboxId: "outbox-1", duplicate: false });
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
  });

  it("rejestr i runtime'y są czytane przy wywołaniu, nie przy tworzeniu", async () => {
    const runtimes: JobRuntime[] = [];
    const registry = buildRegistry();
    const enqueueJob = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => runtimes,
    });
    const runtime = recordingRuntime();
    runtimes.push(runtime);

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });

    expect(runtime.calls).toHaveLength(1);
  });

  it("utworzenie enqueuera nie wywołuje rejestru", () => {
    expect(() =>
      createJobEnqueuer({
        registry: () => {
          throw new Error("registry not ready");
        },
        runtimes: () => [],
      }),
    ).not.toThrow();
  });
});

describe("createJobEnqueuer: klucze", () => {
  it("jobKey k1 w org-a daje keyHash z przypiętego literału", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );

    const entry = onlyEntry(runtime);
    expect(entry.keyHash).toBe(RENDER_PDF_K1_ORG_A);
    expect(entry.coalesceKey).toBeNull();
  });

  it("ten sam jobKey z innej organizacji daje inny keyHash", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_B,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );

    expect(onlyEntry(runtime).keyHash).toBe(RENDER_PDF_K1_ORG_B);
  });

  it("jobKey joba systemowego jest haszowany z organizacją null", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      systemOrigin("nightly"),
      "maintenance.prune",
      { olderThanDays: 30 },
      { jobKey: "k1" },
    );

    expect(onlyEntry(runtime).keyHash).toBe(PRUNE_K1_SYSTEM);
  });

  it("coalesceKey c daje hash, nie surowe c, i delayMs 0", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { coalesceKey: "c" },
    );

    const entry = onlyEntry(runtime);
    expect(entry.coalesceKey).toBe(RENDER_PDF_C_ORG_A);
    expect(entry.keyHash).toBeNull();
    expect(entry.delayMs).toBe(0);
  });

  it("jobKey i coalesceKey razem dają oba hashe", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1", coalesceKey: "c" },
    );

    const entry = onlyEntry(runtime);
    expect(entry.keyHash).toBe(RENDER_PDF_K1_ORG_A);
    expect(entry.coalesceKey).toBe(RENDER_PDF_C_ORG_A);
  });
});

describe("createJobEnqueuer: opcje", () => {
  it("coalesceKey razem z delayMs daje JobOptionsError i runtime nie jest wołany", async () => {
    await expectOptionsError({ coalesceKey: "c", delayMs: 1000 });
  });

  it("delayMs 1000 bez coalesceKey jest przyjęte i trafia do wpisu", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { delayMs: 1000 },
    );

    expect(onlyEntry(runtime).delayMs).toBe(1000);
    expect(onlyEntry(runtime).coalesceKey).toBeNull();
  });

  it("delayMs 0 jest przyjęte", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { delayMs: 0 },
    );

    expect(onlyEntry(runtime).delayMs).toBe(0);
  });

  it("delayMs -1 daje JobOptionsError", async () => {
    await expectOptionsError({ delayMs: -1 });
  });

  it("delayMs 1.5 daje JobOptionsError", async () => {
    await expectOptionsError({ delayMs: 1.5 });
  });

  it("delayMs NaN i Infinity dają JobOptionsError", async () => {
    await expectOptionsError({ delayMs: Number.NaN });
    await expectOptionsError({ delayMs: Number.POSITIVE_INFINITY });
  });

  it("pusty jobKey daje JobOptionsError", async () => {
    await expectOptionsError({ jobKey: "" });
  });

  it("pusty coalesceKey daje JobOptionsError", async () => {
    await expectOptionsError({ coalesceKey: "" });
  });

  it("błąd opcji ma pierwszeństwo przed nieznanym jobem", async () => {
    const { enqueueJob } = setup([]);

    const error = await rejection(
      enqueueJob(ORG_A, "nope.x", {}, { delayMs: -1 }),
    );

    expect(error).toBeInstanceOf(JobOptionsError);
  });
});

describe("createJobEnqueuer: job, zakres i payload", () => {
  it("nieznany job daje JobPayloadError unknown job <name>", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    const error = await rejection(enqueueJob(ORG_A, "nope.x", {}));

    expect(error).toBeInstanceOf(JobPayloadError);
    expect(error.name).toBe("JobPayloadError");
    expect(error.message).toBe("unknown job nope.x");
    expect((error as JobPayloadError).code).toBe("unknown-job");
    expect(runtime.calls).toHaveLength(0);
  });

  it("job organizacji z systemOrigin daje JobPayloadError o organizacji i runtime nie jest wołany", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    const error = await rejection(
      enqueueJob(systemOrigin("x"), "invoices.render-pdf", { invoiceId: "i1" }),
    );

    expect(error).toBeInstanceOf(JobPayloadError);
    expect(error.name).toBe("JobPayloadError");
    expect(error.message).toBe(
      "invoices.render-pdf is an organization job and needs an organization origin",
    );
    expect((error as JobPayloadError).code).toBe("scope-mismatch");
    expect(runtime.calls).toHaveLength(0);
  });

  it("job systemowy z pochodzeniem organizacji daje JobPayloadError o systemie i runtime nie jest wołany", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    const error = await rejection(
      enqueueJob(jobOrigin(CONTEXT_A), "maintenance.prune", {
        olderThanDays: 30,
      }),
    );

    expect(error).toBeInstanceOf(JobPayloadError);
    expect(error.message).toBe(
      "maintenance.prune is a system job and needs a system origin",
    );
    expect((error as JobPayloadError).code).toBe("scope-mismatch");
    expect(runtime.calls).toHaveLength(0);
  });

  it("payload niezgodny ze schematem daje JobPayloadError bez wartości i runtime nie jest wołany", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    const error = await rejection(
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: 424242 }),
    );

    expect(error).toBeInstanceOf(JobPayloadError);
    expect(error.message).toBe("payload does not match invoices.render-pdf");
    expect(error.message).not.toContain("424242");
    expect(runtime.calls).toHaveLength(0);
  });

  it("payload null lub tekst daje JobPayloadError", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    const fromNull = await rejection(
      enqueueJob(ORG_A, "invoices.render-pdf", null),
    );
    const fromText = await rejection(
      enqueueJob(ORG_A, "invoices.render-pdf", "i1"),
    );

    expect(fromNull).toBeInstanceOf(JobPayloadError);
    expect(fromText).toBeInstanceOf(JobPayloadError);
    expect(runtime.calls).toHaveLength(0);
  });

  it("bez runtime'ów poprawne wywołanie daje JobsUnavailableError", async () => {
    const { enqueueJob } = setup([]);

    const error = await rejection(
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }),
    );

    expect(error).toBeInstanceOf(JobsUnavailableError);
    expect(error.name).toBe("JobsUnavailableError");
    expect(error.message).toBe("jobs module is not installed or disabled");
  });

  it("bez runtime'ów nieznany job daje najpierw JobPayloadError", async () => {
    const { enqueueJob } = setup([]);

    const error = await rejection(enqueueJob(ORG_A, "nope.x", {}));

    expect(error).toBeInstanceOf(JobPayloadError);
    expect(error.message).toBe("unknown job nope.x");
  });

  it("bez runtime'ów niezgodny zakres daje najpierw JobPayloadError", async () => {
    const { enqueueJob } = setup([]);

    const error = await rejection(
      enqueueJob(systemOrigin("x"), "invoices.render-pdf", { invoiceId: "i1" }),
    );

    expect(error).toBeInstanceOf(JobPayloadError);
  });

  it("bez runtime'ów niepoprawny payload daje najpierw JobPayloadError", async () => {
    const { enqueueJob } = setup([]);

    const error = await rejection(
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: 1 }),
    );

    expect(error).toBeInstanceOf(JobPayloadError);
  });
});

describe("createJobEnqueuer: przyczyna jobs.failed", () => {
  it("wewnątrz runAsJobsFailedDelivery koperta ma cause jobs.failed", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await runAsJobsFailedDelivery(() =>
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }),
    );

    expect(onlyEntry(runtime).envelope.cause).toBe("jobs.failed");
  });

  it("poza runAsJobsFailedDelivery koperta ma cause null", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });

    expect(onlyEntry(runtime).envelope.cause).toBeNull();
  });
});

describe("createJobEnqueuer: kontekst śledzenia", () => {
  let tracerProvider: BasicTracerProvider;

  beforeEach(() => {
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable(),
    );
    tracerProvider = new BasicTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(new InMemorySpanExporter())],
    });
    trace.setGlobalTracerProvider(tracerProvider);
  });

  afterEach(async () => {
    trace.disable();
    context.disable();
    await tracerProvider.shutdown();
  });

  it("w aktywnym spanie koperta i wpis mają traceparent tego spanu, a payload nie ma trace", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);
    const tracer = trace.getTracer("jobs-test");

    const ids = await tracer.startActiveSpan("request", async (span) => {
      await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
      span.end();
      return span.spanContext();
    });

    const entry = onlyEntry(runtime);
    const expected = `00-${ids.traceId}-${ids.spanId}-01`;
    expect(expected).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(entry.envelope.trace).toStrictEqual({ traceparent: expected });
    expect(entry.traceparent).toBe(expected);
    expect(entry.envelope.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("span z trace state daje tracestate w kopercie i dokładny traceparent we wpisie", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);
    const active = trace.setSpanContext(context.active(), {
      traceId: "0af7651916cd43dd8448eb211c80319c",
      spanId: "b7ad6b7169203331",
      traceFlags: TraceFlags.SAMPLED,
      traceState: createTraceState("a=1"),
    });

    await context.with(active, () =>
      enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" }),
    );

    const entry = onlyEntry(runtime);
    expect(entry.envelope.trace).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
      tracestate: "a=1",
    });
    expect(entry.traceparent).toBe(
      "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    );
    expect(entry.envelope.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("bez aktywnego spanu trace i traceparent to null", async () => {
    const runtime = recordingRuntime();
    const { enqueueJob } = setup([runtime]);

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });

    expect(onlyEntry(runtime).envelope.trace).toBeNull();
    expect(onlyEntry(runtime).traceparent).toBeNull();
  });
});
