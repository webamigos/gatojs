// @vitest-environment node
import { EventEmitter } from "node:events";
import { format } from "node:util";
import type { Worker } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/lib/logger";
import type { FailedJob } from "../failed-report";
import { attachWorkerListeners } from "../worker-client";

const FRAME = "    at syncInvoices (/app/src/features/billing/sync.ts:12:3)";

const NAME_ONLY = {
  job: "billing.sync",
  jobId: "42",
  attempt: 1,
  final: false,
  organizationId: "org-a",
  error: "TypeError",
};

function failedJob(overrides: Partial<FailedJob> = {}): FailedJob {
  return {
    id: "42",
    name: "billing.sync",
    attemptsMade: 1,
    failedReason: "card 4242 declined",
    updateData: async () => undefined,
    data: {
      v: 1,
      organizationId: "org-a",
      actorUserId: null,
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: { note: "payload-secret-77" },
    },
    ...overrides,
  };
}

// WHY: the stack does not repeat the message, so a log with only one of them shows.
function declined(message = "card 4242 declined"): TypeError {
  const error = new TypeError(message);
  error.stack = `TypeError\n${FRAME}`;
  return error;
}

function runsIn(targetEnv: string | undefined, nodeEnv?: string): void {
  vi.stubEnv("TARGET_ENV", targetEnv);
  if (nodeEnv !== undefined) {
    vi.stubEnv("NODE_ENV", nodeEnv);
  }
}

function failAttempt(job: FailedJob | undefined, error: Error) {
  const emitter = new EventEmitter();
  const lines: Record<string, unknown>[] = [];
  const attributes: unknown[] = [];
  const reported: FailedJob[] = [];
  const log = {
    ...logger,
    warn: vi.fn((message: string, given?: Record<string, unknown>) => {
      attributes.push(given);
      logger.warn(message, given);
    }),
    error: vi.fn((message: string, given?: Record<string, unknown>) => {
      attributes.push(given);
      logger.error(message, given);
    }),
  };
  const stdout = vi
    .spyOn(process.stdout, "write")
    .mockImplementation((chunk) => {
      lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
      return true;
    });
  try {
    attachWorkerListeners(emitter as unknown as Worker, {
      job: "billing.sync",
      log,
      reporter: {
        report: async (failed) => {
          reported.push(failed);
          return true;
        },
      },
    });
    emitter.emit("failed", job, error);
  } finally {
    stdout.mockRestore();
  }
  return { lines, attributes, reported };
}

beforeEach(() => {
  vi.stubEnv("LOG_LEVEL", "info");
  vi.stubEnv("LOG_FORMAT", "json");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a failed attempt where the developer works", () => {
  it.each([
    ["TARGET_ENV=local", "local", undefined],
    ["TARGET_ENV=local on a built worker", "local", "production"],
    ["TARGET_ENV unset in development", undefined, "development"],
  ])(
    "is logged with the message and the stack for %s",
    (_name, targetEnv, nodeEnv) => {
      runsIn(targetEnv, nodeEnv);

      const { lines } = failAttempt(failedJob(), declined());

      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        ...NAME_ONLY,
        level: "warn",
        msg: "job attempt failed",
      });
      expect(Object.values(lines[0]!)).toContain("card 4242 declined");
      expect(Object.values(lines[0]!)).toContain(`TypeError\n${FRAME}`);
    },
  );

  it("is logged with the message and the stack at error on the last attempt, and reported", () => {
    runsIn("local");
    const job = failedJob({ attemptsMade: 3, finishedOn: 1_765_800_000_000 });

    const { lines, reported } = failAttempt(job, declined());

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ...NAME_ONLY,
      attempt: 3,
      final: true,
      level: "error",
    });
    expect(Object.values(lines[0]!)).toContain("card 4242 declined");
    expect(Object.values(lines[0]!)).toContain(`TypeError\n${FRAME}`);
    expect(reported).toStrictEqual([job]);
  });

  it("is logged with the message and the stack when BullMQ gives no job", () => {
    runsIn("local");

    const { lines } = failAttempt(undefined, declined());

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      job: "billing.sync",
      error: "TypeError",
      level: "warn",
    });
    expect(Object.values(lines[0]!)).toContain("card 4242 declined");
    expect(Object.values(lines[0]!)).toContain(`TypeError\n${FRAME}`);
  });

  it("shows the message and the stack in the pretty output of the terminal", () => {
    runsIn("local");
    vi.stubEnv("LOG_FORMAT", "pretty");
    const printed: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => {
      printed.push(format(...parts));
    });
    const error = new TypeError("card 4242 declined");
    error.stack = `TypeError: card 4242 declined\n${FRAME}`;

    failAttempt(failedJob(), error);

    expect(printed).toHaveLength(1);
    expect(printed[0]).toContain("card 4242 declined");
    expect(printed[0]).toContain(
      "at syncInvoices (/app/src/features/billing/sync.ts:12:3)",
    );
  });

  it("never holds the payload of the job", () => {
    runsIn("local");

    const { lines, attributes } = failAttempt(failedJob(), declined());

    expect(JSON.stringify([lines, attributes])).not.toContain(
      "payload-secret-77",
    );
  });

  it("masks an email address in the message", () => {
    runsIn("local");

    const { lines } = failAttempt(
      failedJob(),
      declined("no mailbox for ada@example.com"),
    );

    expect(JSON.stringify(lines)).toContain("no mailbox for");
    expect(JSON.stringify(lines)).not.toContain("ada@example.com");
  });

  it("holds no arguments of a query Prisma refused", () => {
    runsIn("local");
    const error = new Error(
      '\nInvalid `prisma.user.create()` invocation:\n\n{\n  data: {\n    note: "query-secret-88"\n  }\n}\n\nArgument `email` is missing.',
    );
    error.name = "PrismaClientValidationError";
    error.stack = `PrismaClientValidationError: ${error.message}\n${FRAME}`;

    const { lines } = failAttempt(failedJob(), error);

    expect(JSON.stringify(lines)).toContain("Argument `email` is missing.");
    expect(JSON.stringify(lines)).not.toContain("query-secret-88");
  });
});

describe("a failed attempt anywhere else", () => {
  it.each([
    ["TARGET_ENV=production", "production", undefined],
    ["TARGET_ENV=staging", "staging", undefined],
    ["TARGET_ENV=ci", "ci", undefined],
    ["TARGET_ENV=e2e", "e2e", undefined],
    ["TARGET_ENV=test", "test", undefined],
    ["TARGET_ENV=staging in development", "staging", "development"],
    ["TARGET_ENV unset on a built worker", undefined, "production"],
  ])(
    "is logged with the error name only for %s",
    (_name, targetEnv, nodeEnv) => {
      runsIn(targetEnv, nodeEnv);

      const { lines, attributes } = failAttempt(failedJob(), declined());

      expect(attributes).toStrictEqual([NAME_ONLY]);
      expect(lines).toHaveLength(1);
      expect(JSON.stringify(lines)).not.toContain("4242");
      expect(JSON.stringify(lines)).not.toContain("syncInvoices");
    },
  );

  it("is logged with the error name only when BullMQ gives no job", () => {
    runsIn("production");

    const { attributes } = failAttempt(undefined, declined());

    expect(attributes).toStrictEqual([
      { job: "billing.sync", error: "TypeError" },
    ]);
  });
});
