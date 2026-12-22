import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import type { LogRecord } from "@gatojs/observability";
import { Redis } from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: { allowPrivateNetworks: false, records: [] as LogRecord[] },
}));

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  return {
    ...original,
    get gatoConfig() {
      return {
        ...original.gatoConfig,
        security: {
          outbound: { allowPrivateNetworks: state.allowPrivateNetworks },
        },
      };
    },
    logSinks: [
      {
        name: "capture",
        write: (record: LogRecord) => {
          state.records.push(record);
        },
      },
    ],
  };
});

const WARNING =
  "security.outbound.allowPrivateNetworks is on: outbound requests can reach private network addresses";
const redisUrl = process.env.INTEGRATION_REDIS_URL;

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function warningsOfOneRun(allowPrivateNetworks: boolean) {
  state.allowPrivateNetworks = allowPrivateNetworks;
  state.records.length = 0;
  vi.stubEnv("LOG_LEVEL", "info");
  vi.stubEnv("JOBS_WORKER_PORT", String(await freePort()));
  const exit = vi
    .spyOn(process, "exit")
    .mockImplementation(() => undefined as never);
  const stderr = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const before = new Set(process.listeners("SIGTERM"));
  const beforeInterrupt = new Set(process.listeners("SIGINT"));
  vi.resetModules();
  await import("@/features/jobs/worker/main");
  await vi.waitFor(
    () =>
      expect(state.records.map(({ message }) => message)).toContain(
        "worker http server listening",
      ),
    { timeout: 30_000, interval: 50 },
  );
  const added = process
    .listeners("SIGTERM")
    .filter((listener) => !before.has(listener));
  added.forEach((listener) => listener("SIGTERM"));
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0), {
    timeout: 30_000,
    interval: 50,
  });
  added.forEach((listener) => process.removeListener("SIGTERM", listener));
  process
    .listeners("SIGINT")
    .filter((listener) => !beforeInterrupt.has(listener))
    .forEach((listener) => process.removeListener("SIGINT", listener));
  expect(stderr.mock.calls).toEqual([]);
  return state.records.filter(
    ({ message }) =>
      message.includes("allowPrivateNetworks") ||
      !message ||
      message === "null",
  );
}

describe.skipIf(!redisUrl)("worker start and security.outbound", () => {
  const prefix = `outbound_${randomUUID().slice(0, 8)}_test`;

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    const client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    const keys = await client.keys(`${prefix}:*`);
    if (keys.length > 0) {
      await client.del(...keys);
    }
    await client.quit();
  });

  it("warns once when private networks are allowed", async () => {
    vi.stubEnv("JOBS_PREFIX", prefix);

    expect(await warningsOfOneRun(true)).toMatchObject([
      { level: "warn", message: WARNING },
    ]);
  }, 90_000);

  it("says nothing when they are not", async () => {
    vi.stubEnv("JOBS_PREFIX", prefix);

    expect(await warningsOfOneRun(false)).toEqual([]);
  }, 90_000);
});
