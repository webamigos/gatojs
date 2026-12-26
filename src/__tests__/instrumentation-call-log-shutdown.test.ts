// @vitest-environment node
import { EventEmitter } from "node:events";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type {
  ShutdownFlushStep,
  ShutdownFlushTarget,
} from "@/shared/lib/shutdown-flush";

const { createMany, deleteMany, events, installed } = vi.hoisted(() => ({
  createMany: vi.fn(),
  deleteMany: vi.fn(),
  events: [] as string[],
  installed: [] as { steps: readonly ShutdownFlushStep[]; timeoutMs: number }[],
}));

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { createMany, deleteMany } },
  authPrisma: {},
}));
vi.mock("@gatojs/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@gatojs/observability")>()),
  flushLogSinks: async () => {
    events.push("flushLogSinks");
  },
}));
vi.mock("@/shared/lib/shutdown-flush", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/shutdown-flush")>()),
  installShutdownFlush: (input: (typeof installed)[number]) => {
    installed.push(input);
  },
}));

import { register } from "@/instrumentation";
import { recordCall } from "@/shared/lib/call-log";
import type { CallRow } from "@/shared/lib/call-log/call-record";
import { recordOf } from "@/shared/lib/call-log/__tests__/call-log.fixture";
import { logger } from "@/shared/lib/logger";
import { clearProjectEnv } from "@/test/project-env";

function stubValidEnv() {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", undefined);
  vi.stubEnv("NEXT_MANUAL_SIG_HANDLE", undefined);
  vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:1/wa");
  vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("EMAIL_FROM", "Gato Project <noreply@example.com>");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://localhost:1");
}

async function stopProcess() {
  const { installShutdownFlush } = await vi.importActual<
    typeof import("@/shared/lib/shutdown-flush")
  >("@/shared/lib/shutdown-flush");
  const exit = vi.fn((code?: number) => {
    events.push(`exit ${code}`);
  });
  const target = Object.assign(new EventEmitter(), {
    exit,
  }) as EventEmitter & ShutdownFlushTarget;
  const [input] = installed;
  if (input === undefined) {
    throw new Error("register installed no shutdown flush");
  }
  installShutdownFlush({ ...input, target, env: {} });
  target.emit("SIGTERM");
  target.exit(0);
}

function recordSixRows() {
  Array.from({ length: 4 }).forEach(() => recordCall(recordOf()));
  Array.from({ length: 8 }).forEach(() =>
    recordCall(recordOf({ outcome: "rate_limited", refusal: true })),
  );
}

beforeEach(() => {
  clearProjectEnv();
});

beforeAll(async () => {
  await import("@gatojs/env");
  await import("@/server-registry.generated");
}, 60_000);

beforeEach(async () => {
  events.length = 0;
  installed.length = 0;
  createMany.mockReset();
  deleteMany.mockReset().mockResolvedValue({ count: 0 });
  stubValidEnv();
  await register();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the shutdown steps of register", () => {
  it("run the call log first, then the log sinks, then telemetry", () => {
    expect(installed.map(({ steps }) => steps.map(({ name }) => name))).toEqual(
      [["flushCallLog", "flushLogSinks", "flushTelemetry"]],
    );
  });

  it("write 5 waiting rows and a merged sum of 7 before the log sinks are flushed", async () => {
    createMany.mockImplementation(async ({ data }: { data: CallRow[] }) => {
      await Promise.resolve();
      events.push(...data.map(({ count }) => `row ${count}`));
      return { count: data.length };
    });
    recordSixRows();
    await stopProcess();
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toEqual([
      "row 1",
      "row 1",
      "row 1",
      "row 1",
      "row 1",
      "row 7",
      "flushLogSinks",
      "exit 0",
    ]);
  });

  it("flush the log sinks after 2,000 ms when the database hangs", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    recordCall(recordOf());
    await stopProcess();
    await vi.advanceTimersByTimeAsync(1999);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(events).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["flushLogSinks", "exit 0"]);
  });

  it("report the rows of a hanging database before the log sinks are flushed", async () => {
    vi.spyOn(logger, "warn").mockImplementation((message, attributes) => {
      events.push(`${message} ${JSON.stringify(attributes)}`);
    });
    createMany.mockReturnValue(new Promise(() => undefined));
    Reflect.deleteProperty(globalThis, Symbol.for("gatojs.call-log"));
    Array.from({ length: 3 }).forEach(() => recordCall(recordOf()));
    await stopProcess();
    await vi.advanceTimersByTimeAsync(2000);

    expect(events).toEqual([
      '[CALL LOG] Rows dropped {"count":3}',
      "flushLogSinks",
      "exit 0",
    ]);
  });
});
