// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { logger } from "@/shared/lib/logger";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import type { JobContext, JobMap, JobScope } from "../define-jobs";
import { createJobEnqueuer } from "../enqueue";
import { JobPayloadMismatchError, type JobEnvelope } from "../envelope";
import { jobOrigin, systemOrigin } from "../origin";
import { createJobRegistry } from "../registry";
import { JobFailure, type JobOrigin, type JobOutboxEntry } from "../runtime";
import { createMemoryJobRuntime, createTestJobContext } from "../testing";

type Handler = (payload: unknown, ctx: JobContext<JobScope>) => unknown;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORG_A: JobOrigin = {
  organizationId: "org-a",
  actorUserId: "u1",
  serviceMode: false,
};

function organizationJob(run: Handler, extra: Record<string, unknown> = {}) {
  return {
    scope: "organization",
    payload: z.object({ invoiceId: z.string() }),
    run,
    ...extra,
  };
}

function systemJob(run: Handler, extra: Record<string, unknown> = {}) {
  return {
    scope: "system",
    payload: z.object({ olderThanDays: z.number() }),
    run,
    ...extra,
  };
}

function harness(
  invoices: Record<string, unknown>,
  maintenance: Record<string, unknown> = {},
  timezone?: string,
) {
  const registry = createJobRegistry({
    jobs: [
      { module: "invoices", value: invoices as unknown as JobMap },
      { module: "maintenance", value: maintenance as unknown as JobMap },
    ],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime(
    timezone === undefined ? { registry } : { registry, timezone },
  );
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  return { runtime, enqueueJob };
}

function recordingHandler() {
  const contexts: JobContext<JobScope>[] = [];
  const payloads: unknown[] = [];
  const scopes: (string | undefined)[] = [];
  const handler = vi.fn(async (payload: unknown, ctx: JobContext<JobScope>) => {
    payloads.push(payload);
    contexts.push(ctx);
    scopes.push(currentOrganizationScope());
  });
  return { handler, contexts, payloads, scopes };
}

function rawEntry(
  job: string,
  envelope: Record<string, unknown>,
  organizationId: string | null = "org-a",
): JobOutboxEntry {
  return {
    job,
    organizationId,
    envelope: envelope as unknown as JobEnvelope,
    keyHash: null,
    coalesceKey: null,
    traceparent: null,
    delayMs: 0,
  };
}

function envelopeFor(overrides: Record<string, unknown> = {}) {
  return {
    v: 1,
    organizationId: "org-a",
    actorUserId: "u1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { invoiceId: "i1" },
    ...overrides,
  };
}

describe("createMemoryJobRuntime: enqueue", () => {
  it("zapisuje wpis i zwraca outboxId w formacie uuid z duplicate false", async () => {
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(async () => undefined),
    });

    const result = await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
    });

    expect(result.duplicate).toBe(false);
    expect(result.outboxId).toMatch(UUID);
    expect(runtime.entries).toHaveLength(1);
    expect(runtime.entries[0].job).toBe("invoices.render-pdf");
    expect(runtime.entries[0].organizationId).toBe("org-a");
  });

  it("ten sam keyHash drugi raz nie jest zapisany i zwraca pierwszy outboxId z duplicate true", async () => {
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(async () => undefined),
    });

    const first = await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );
    const second = await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i2" },
      { jobKey: "k1" },
    );

    expect(runtime.entries).toHaveLength(1);
    expect(second).toStrictEqual({ outboxId: first.outboxId, duplicate: true });
    expect(first.duplicate).toBe(false);
  });

  it("ten sam jobKey w innej organizacji jest osobnym wpisem", async () => {
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(async () => undefined),
    });

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );
    const other = await enqueueJob(
      { organizationId: "org-b", actorUserId: "u7", serviceMode: false },
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );

    expect(other.duplicate).toBe(false);
    expect(runtime.entries).toHaveLength(2);
  });

  it("wpisy bez klucza nie są deduplikowane i mają różne outboxId", async () => {
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(async () => undefined),
    });

    const first = await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
    });
    const second = await enqueueJob(ORG_A, "invoices.render-pdf", {
      invoiceId: "i1",
    });

    expect(runtime.entries).toHaveLength(2);
    expect(second.duplicate).toBe(false);
    expect(second.outboxId).not.toBe(first.outboxId);
  });
});

describe("createMemoryJobRuntime: drain", () => {
  it("handler dostaje payload bez organizationId, a kontekst organizację z pochodzenia", async () => {
    const { handler, payloads, contexts } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await enqueueJob(
      jobOrigin({
        userId: "u1",
        organizationId: "org-a",
        orgRole: "owner",
        memberRole: "owner",
        userRole: "user",
        serviceMode: false,
        timezone: "UTC",
        impersonatedBy: null,
      }),
      "invoices.render-pdf",
      { invoiceId: "i1", organizationId: "org-b" },
    );
    await runtime.drain();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(payloads).toStrictEqual([{ invoiceId: "i1" }]);
    expect(contexts[0].organizationId).toBe("org-a");
    expect(runtime.entries[0].envelope.payload).toStrictEqual({
      invoiceId: "i1",
    });
    expect(runtime.entries[0].organizationId).toBe("org-a");
  });

  it("handler joba organizacji działa w zakresie organizacji org-a", async () => {
    const { handler, scopes } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    await runtime.drain();

    expect(scopes).toStrictEqual(["org-a"]);
    expect(currentOrganizationScope()).toBeUndefined();
  });

  it("handler joba systemowego działa bez zakresu organizacji i bez klucza organizationId w kontekście", async () => {
    const { handler, scopes, contexts, payloads } = recordingHandler();
    const { runtime, enqueueJob } = harness(
      {},
      { "maintenance.prune": systemJob(handler) },
    );

    await enqueueJob(systemOrigin("nightly", "admin-1"), "maintenance.prune", {
      olderThanDays: 30,
    });
    await runtime.drain();

    expect(payloads).toStrictEqual([{ olderThanDays: 30 }]);
    expect(scopes).toStrictEqual([undefined]);
    expect("organizationId" in contexts[0]).toBe(false);
    expect(contexts[0].actorUserId).toBe("admin-1");
  });

  it("kontekst jest zamrożony i ma pola z koperty, strefę UTC i próbę 1 z 3", async () => {
    const { handler, contexts } = recordingHandler();
    const signals: { aborted: boolean; isSignal: boolean }[] = [];
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(async (payload, ctx) => {
        signals.push({
          aborted: ctx.signal.aborted,
          isSignal: ctx.signal instanceof AbortSignal,
        });
        await expect(ctx.progress("render")).resolves.toBeUndefined();
        await handler(payload, ctx);
      }),
    });

    const { outboxId } = await enqueueJob(
      { organizationId: "org-a", actorUserId: "sa-1", serviceMode: true },
      "invoices.render-pdf",
      { invoiceId: "i1" },
    );
    await runtime.drain();

    const ctx = contexts[0];
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(ctx.organizationId).toBe("org-a");
    expect(ctx.actorUserId).toBe("sa-1");
    expect(ctx.serviceMode).toBe(true);
    expect(ctx.timezone).toBe("UTC");
    expect(ctx.jobId).toBe(outboxId);
    expect(ctx.attempt).toBe(1);
    expect(ctx.maxAttempts).toBe(3);
    expect(ctx.log).toBe(logger);
    expect(signals).toStrictEqual([{ aborted: false, isSignal: true }]);
  });

  it("strefa czasowa z opcji runtime'u trafia do kontekstu", async () => {
    const { handler, contexts } = recordingHandler();
    const { runtime, enqueueJob } = harness(
      { "invoices.render-pdf": organizationJob(handler) },
      {},
      "Europe/Warsaw",
    );

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    await runtime.drain();

    expect(contexts[0].timezone).toBe("Europe/Warsaw");
  });

  it("jobId to keyHash, gdy podano jobKey", async () => {
    const { handler, contexts } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await enqueueJob(
      ORG_A,
      "invoices.render-pdf",
      { invoiceId: "i1" },
      { jobKey: "k1" },
    );
    const runs = await runtime.drain();

    expect(contexts[0].jobId).toBe(
      "invoices.render-pdf-9e66dc466cf1387de5f44d395be6d6739cbfad26",
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      job: "invoices.render-pdf",
      jobId: "invoices.render-pdf-9e66dc466cf1387de5f44d395be6d6739cbfad26",
      status: "completed",
      attempts: 1,
    });
  });

  it("maxAttempts w kontekście równa się attempts z definicji", async () => {
    const { handler, contexts } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler, { attempts: 5 }),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    await runtime.drain();

    expect(contexts[0].maxAttempts).toBe(5);
  });

  it("wpisy wykonują się w kolejności dodania", async () => {
    const { handler, payloads } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "a" });
    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "b" });
    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "c" });
    const runs = await runtime.drain();

    expect(payloads).toStrictEqual([
      { invoiceId: "a" },
      { invoiceId: "b" },
      { invoiceId: "c" },
    ]);
    expect(runs.map((run) => run.status)).toStrictEqual([
      "completed",
      "completed",
      "completed",
    ]);
  });

  it("wykonany wpis nie wykonuje się ponownie przy kolejnym drain", async () => {
    const { handler } = recordingHandler();
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    await runtime.drain();
    const second = await runtime.drain();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(second).toStrictEqual([]);
  });

  it("koperta przechodzi przez JSON przed parsowaniem", async () => {
    const received: unknown[] = [];
    const { runtime } = harness({
      "invoices.stamp": {
        scope: "organization",
        payload: z.object({ at: z.string() }),
        run: async (payload: unknown) => {
          received.push(payload);
        },
      },
    });

    await runtime.enqueue(
      rawEntry(
        "invoices.stamp",
        envelopeFor({ payload: { at: new Date("2026-11-28T10:00:00.000Z") } }),
      ),
      {},
    );
    const runs = await runtime.drain();

    expect(received).toStrictEqual([{ at: "2026-11-28T10:00:00.000Z" }]);
    expect(runs[0].status).toBe("completed");
  });
});

describe("createMemoryJobRuntime: ponowienia", () => {
  it("handler rzucający dwa razy przy attempts 3 wykonuje się trzy razy i kończy completed", async () => {
    const attempts: number[] = [];
    const run = vi.fn(async (_payload: unknown, ctx: JobContext<JobScope>) => {
      attempts.push(ctx.attempt);
      if (ctx.attempt < 3) {
        throw new Error(`transient ${ctx.attempt}`);
      }
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run, { attempts: 3 }),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(3);
    expect(attempts).toStrictEqual([1, 2, 3]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "completed", attempts: 3 });
  });

  it("handler zawsze rzucający przy domyślnych attempts wykonuje się 3 razy i kończy failed z ostatnim błędem", async () => {
    const errors: Error[] = [];
    const run = vi.fn(async (_payload: unknown, ctx: JobContext<JobScope>) => {
      const error = new Error(`fail ${ctx.attempt}`);
      errors.push(error);
      throw error;
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(3);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect(runs[0].error).toBe(errors[2]);
  });

  it("attempts 1 kończy failed po jednym wykonaniu", async () => {
    const run = vi.fn(async () => {
      throw new Error("boom");
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run, { attempts: 1 }),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("JobFailure z retryable false wykonuje się raz i kończy failed", async () => {
    const failure = new JobFailure("x", { retryable: false });
    const run = vi.fn(async () => {
      throw failure;
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run, { attempts: 3 }),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(runs[0].error).toBe(failure);
  });

  it("JobFailure z retryable true jest ponawiany do wyczerpania prób", async () => {
    const run = vi.fn(async () => {
      throw new JobFailure("again", { retryable: true });
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run, { attempts: 2 }),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(2);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 2 });
  });

  it("błąd synchroniczny handlera też jest ponawiany", async () => {
    const run = vi.fn((_payload: unknown, ctx: JobContext<JobScope>) => {
      if (ctx.attempt === 1) {
        throw new Error("sync");
      }
    });
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(run),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    const runs = await runtime.drain();

    expect(run).toHaveBeenCalledTimes(2);
    expect(runs[0]).toMatchObject({ status: "completed", attempts: 2 });
  });
});

describe("createMemoryJobRuntime: niezgodna koperta", () => {
  it("koperta v 2 kończy job jako failed z JobPayloadMismatchError bez uruchomienia handlera", async () => {
    const { handler } = recordingHandler();
    const { runtime } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await runtime.enqueue(
      rawEntry("invoices.render-pdf", envelopeFor({ v: 2 })),
      {},
    );
    const runs = await runtime.drain();

    expect(handler).not.toHaveBeenCalled();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("failed");
    expect(runs[0].error).toBeInstanceOf(JobPayloadMismatchError);
  });

  it("koperta joba organizacji z organizationId null nie uruchamia handlera", async () => {
    const { handler } = recordingHandler();
    const { runtime } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await runtime.enqueue(
      rawEntry(
        "invoices.render-pdf",
        envelopeFor({ organizationId: null }),
        null,
      ),
      {},
    );
    const runs = await runtime.drain();

    expect(handler).not.toHaveBeenCalled();
    expect(runs[0].status).toBe("failed");
    expect(runs[0].error).toBeInstanceOf(JobPayloadMismatchError);
  });

  it("payload niezgodny ze schematem nie uruchamia handlera", async () => {
    const { handler } = recordingHandler();
    const { runtime } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await runtime.enqueue(
      rawEntry(
        "invoices.render-pdf",
        envelopeFor({ payload: { invoiceId: 7 } }),
      ),
      {},
    );
    const runs = await runtime.drain();

    expect(handler).not.toHaveBeenCalled();
    expect(runs[0].status).toBe("failed");
    expect(runs[0].error).toBeInstanceOf(JobPayloadMismatchError);
  });

  it("organizacja w kontekście pochodzi z koperty, nie z pola wpisu", async () => {
    const { handler, contexts, scopes } = recordingHandler();
    const { runtime } = harness({
      "invoices.render-pdf": organizationJob(handler),
    });

    await runtime.enqueue(
      rawEntry(
        "invoices.render-pdf",
        envelopeFor({ organizationId: "org-a" }),
        "org-b",
      ),
      {},
    );
    await runtime.drain();

    expect(contexts[0].organizationId).toBe("org-a");
    expect(scopes).toStrictEqual(["org-a"]);
  });
});

describe("createMemoryJobRuntime: ctx.enqueue", () => {
  it("job organizacji dodaje dziecko z tą samą organizacją i dziecko wykonuje się w tym samym drain", async () => {
    const child = recordingHandler();
    const parent = vi.fn(
      async (payload: unknown, ctx: JobContext<JobScope>) => {
        const { invoiceId } = payload as { invoiceId: string };
        await ctx.enqueue("invoices.send", { invoiceId: `${invoiceId}-mail` });
      },
    );
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(parent),
      "invoices.send": organizationJob(child.handler),
    });

    await enqueueJob(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: true },
      "invoices.render-pdf",
      { invoiceId: "i1" },
    );
    const runs = await runtime.drain();

    expect(parent).toHaveBeenCalledTimes(1);
    expect(child.handler).toHaveBeenCalledTimes(1);
    expect(child.payloads).toStrictEqual([{ invoiceId: "i1-mail" }]);
    expect(child.contexts[0].organizationId).toBe("org-a");
    expect(child.contexts[0].actorUserId).toBe("u1");
    expect(child.contexts[0].serviceMode).toBe(true);
    expect(child.scopes).toStrictEqual(["org-a"]);
    expect(runtime.entries).toHaveLength(2);
    expect(runtime.entries[1].organizationId).toBe("org-a");
    expect(runtime.entries[1].envelope.organizationId).toBe("org-a");
    expect(runs.map((run) => [run.job, run.status])).toStrictEqual([
      ["invoices.render-pdf", "completed"],
      ["invoices.send", "completed"],
    ]);
  });

  it("ctx.enqueue zwraca wynik runtime'u z outboxId uuid", async () => {
    const results: unknown[] = [];
    const { runtime, enqueueJob } = harness({
      "invoices.render-pdf": organizationJob(
        async (_payload: unknown, ctx: JobContext<JobScope>) => {
          results.push(await ctx.enqueue("invoices.send", { invoiceId: "x" }));
        },
      ),
      "invoices.send": organizationJob(async () => undefined),
    });

    await enqueueJob(ORG_A, "invoices.render-pdf", { invoiceId: "i1" });
    await runtime.drain();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ duplicate: false });
    expect((results[0] as { outboxId: string }).outboxId).toMatch(UUID);
  });
});

describe("createTestJobContext", () => {
  it("z organizationId org-a ma tę organizację i jest zamrożony", () => {
    const ctx = createTestJobContext({ organizationId: "org-a" });

    expect(ctx.organizationId).toBe("org-a");
    expect(Object.isFrozen(ctx)).toBe(true);
  });

  it("enqueue rozwiązuje test-outbox-1, potem test-outbox-2 i zapisuje wywołania", async () => {
    const ctx = createTestJobContext({ organizationId: "org-a" });

    await expect(ctx.enqueue("a.b", { x: 1 })).resolves.toStrictEqual({
      outboxId: "test-outbox-1",
      duplicate: false,
    });
    await expect(
      ctx.enqueue("a.c", { y: 2 }, { jobKey: "k1" }),
    ).resolves.toStrictEqual({ outboxId: "test-outbox-2", duplicate: false });

    expect(ctx.enqueued).toEqual([
      { name: "a.b", payload: { x: 1 }, options: undefined },
      { name: "a.c", payload: { y: 2 }, options: { jobKey: "k1" } },
    ]);
  });

  it("licznik outboxId jest osobny dla każdego kontekstu", async () => {
    await createTestJobContext().enqueue("a.b", {});
    const fresh = createTestJobContext();

    await expect(fresh.enqueue("a.b", {})).resolves.toStrictEqual({
      outboxId: "test-outbox-1",
      duplicate: false,
    });
  });

  it("progress zapisuje etapy w kolejności", async () => {
    const ctx = createTestJobContext();

    await expect(ctx.progress("render")).resolves.toBeUndefined();
    await ctx.progress("upload");

    expect(ctx.stages).toStrictEqual(["render", "upload"]);
  });

  it("domyślne wartości: brak organizationId, actorUserId null, UTC, test-job, próba 1 z 1", () => {
    const ctx = createTestJobContext();

    expect("organizationId" in ctx).toBe(false);
    expect(ctx.actorUserId).toBeNull();
    expect(ctx.serviceMode).toBe(false);
    expect(ctx.timezone).toBe("UTC");
    expect(ctx.jobId).toBe("test-job");
    expect(ctx.attempt).toBe(1);
    expect(ctx.maxAttempts).toBe(1);
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
    expect(ctx.signal.aborted).toBe(false);
    expect(ctx.log).toBe(logger);
    expect(ctx.enqueued).toStrictEqual([]);
    expect(ctx.stages).toStrictEqual([]);
  });

  it("opcje nadpisują aktora, tryb serwisowy i strefę", () => {
    const ctx = createTestJobContext({
      organizationId: "org-a",
      actorUserId: "u1",
      serviceMode: true,
      timezone: "Europe/Warsaw",
    });

    expect(ctx.actorUserId).toBe("u1");
    expect(ctx.serviceMode).toBe(true);
    expect(ctx.timezone).toBe("Europe/Warsaw");
  });

  it("zamrożonego kontekstu nie da się nadpisać", () => {
    const ctx = createTestJobContext({ organizationId: "org-a" });

    expect(Reflect.set(ctx, "organizationId", "org-b")).toBe(false);
    expect(ctx.organizationId).toBe("org-a");
  });
});
