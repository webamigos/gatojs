// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  JobOptionsError,
  type JobOutboxEntry,
  type JobRuntime,
} from "@/shared/lib/jobs";

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  $executeRawUnsafe: vi.fn(),
  $queryRaw: vi.fn(),
  jobOutbox: {
    create: vi.fn(),
    createMany: vi.fn(),
    createManyAndReturn: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
  },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: database }));

import { jobRuntime } from "../job-runtime";

const entry: JobOutboxEntry = {
  job: "invoices.render-pdf",
  organizationId: "org-a",
  envelope: {
    v: 1,
    organizationId: "org-a",
    actorUserId: "user-1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { invoiceId: "inv-1" },
  },
  keyHash: null,
  coalesceKey: null,
  traceparent: null,
  delayMs: 0,
};

function databaseCalls(): number {
  return [
    database.$transaction,
    database.$executeRaw,
    database.$executeRawUnsafe,
    database.$queryRaw,
    ...Object.values(database.jobOutbox),
  ].reduce((sum, spy) => sum + spy.mock.calls.length, 0);
}

describe("jobRuntime", () => {
  it("is a JobRuntime", () => {
    const runtime: JobRuntime = jobRuntime;

    expect(typeof runtime.enqueue).toBe("function");
  });

  it.each([
    ["an empty object", {}],
    ["a string", "tx"],
    ["a number", 42],
    ["an object without $executeRaw", { jobOutbox: {} }],
    [
      "an object without jobOutbox",
      { $executeRaw: (): undefined => undefined },
    ],
    [
      "a jobOutbox delegate without $executeRaw",
      { jobOutbox: { createManyAndReturn: (): undefined => undefined } },
    ],
    [
      "$executeRaw with an empty jobOutbox",
      { $executeRaw: (): undefined => undefined, jobOutbox: {} },
    ],
  ])(
    "rejects %s as tx with JobOptionsError and writes nothing",
    async (_label, tx) => {
      const result = jobRuntime.enqueue(entry, { tx });

      await expect(result).rejects.toBeInstanceOf(JobOptionsError);
      await expect(result).rejects.toThrow(
        "tx must be a Prisma transaction client",
      );
      expect(databaseCalls()).toBe(0);
    },
  );
});
