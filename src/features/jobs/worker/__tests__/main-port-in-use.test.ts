// @vitest-environment node
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { describeStartupError } from "../startup-error";
import { startWorkerHttp } from "../http";

const { state } = vi.hoisted(() => ({
  state: { failure: undefined as unknown },
}));

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  gatoConfig: {},
  logSinks: [],
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/features/jobs/worker/start", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  startWorker: async () => {
    throw state.failure;
  },
}));

let blocker: Server;
let port: number;

async function failureOfTheTakenPort(): Promise<unknown> {
  return startWorkerHttp({ port, host: "127.0.0.1" }).then(
    () => {
      throw new Error("the port was free");
    },
    (error: unknown) => error,
  );
}

async function runWorker(): Promise<{ written: string; codes: unknown[] }> {
  const exit = vi
    .spyOn(process, "exit")
    .mockImplementation((() => undefined) as never);
  let written = "";
  vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    written += String(text);
    return true;
  });
  vi.resetModules();
  await import("../main");
  await vi.waitFor(() => expect(exit).toHaveBeenCalled(), { timeout: 20_000 });
  return { written, codes: exit.mock.calls.map(([code]) => code) };
}

beforeAll(async () => {
  await import("@/server-registry.generated");
  blocker = createServer();
  await new Promise<void>((resolve) => {
    blocker.listen(0, "127.0.0.1", resolve);
  });
  port = (blocker.address() as AddressInfo).port;
}, 60_000);

afterAll(() => {
  blocker.close();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("a worker whose port is taken", () => {
  it("describes the real port and the variable to change", async () => {
    const error = await failureOfTheTakenPort();

    expect(describeStartupError(error)).toBe(
      `Port ${port} is in use. Set JOBS_WORKER_PORT in .env to a free port.`,
    );
  });

  it("names 3100 for the default port", () => {
    const error = Object.assign(
      new Error("listen EADDRINUSE: address already in use :::3100"),
      { code: "EADDRINUSE", syscall: "listen", address: "::", port: 3100 },
    );

    expect(describeStartupError(error)).toBe(
      "Port 3100 is in use. Set JOBS_WORKER_PORT in .env to a free port.",
    );
  });

  it("writes that one line and ends with the exit code 1", async () => {
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    state.failure = await failureOfTheTakenPort();

    const { written, codes } = await runWorker();

    expect(written).toBe(
      `Port ${port} is in use. Set JOBS_WORKER_PORT in .env to a free port.\n`,
    );
    expect(codes).toEqual([1]);
  }, 60_000);
});

describe("another network error at the start", () => {
  it("keeps its own message when the worker may not listen on the port", () => {
    const denied = Object.assign(
      new Error("listen EACCES: permission denied 0.0.0.0:80"),
      { code: "EACCES", syscall: "listen", address: "0.0.0.0", port: 80 },
    );

    expect(describeStartupError(denied)).toBe(
      "listen EACCES: permission denied 0.0.0.0:80",
    );
  });

  it.each(["connect", "bind", undefined])(
    "with a used address in the call %s is not said to be the port of the worker",
    (syscall) => {
      const used = Object.assign(
        new Error("EADDRINUSE: address already in use 10.0.0.5:6379"),
        { code: "EADDRINUSE", syscall, port: 6379 },
      );

      expect(describeStartupError(used)).toBe(
        "EADDRINUSE: address already in use 10.0.0.5:6379",
      );
    },
  );

  it("keeps its own message", () => {
    const refused = Object.assign(
      new Error("connect ECONNREFUSED 127.0.0.1:6379"),
      { code: "ECONNREFUSED", syscall: "connect", port: 6379 },
    );

    expect(describeStartupError(refused)).toBe(
      "connect ECONNREFUSED 127.0.0.1:6379",
    );
  });
});
