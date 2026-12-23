import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  ServiceRequestError,
} from "@/shared/lib/external-services";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  endWorld,
  freezeTime,
  SECRET_A,
  startService,
} from "./service-world";

const loaded = vi.hoisted(() => ({ serverOnly: false }));

vi.mock("server-only", () => {
  loaded.serverOnly = true;
  return {};
});

const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: z.object({ id: z.string() }),
} as const;

let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endWorld();
});

describe("defineExternalService", () => {
  it("is refused in a client bundle through server-only", () => {
    expect(loaded.serverOnly).toBe(true);
  });

  it.each(["Reports", "", "reports/x"])("refuses the id %j", (id) => {
    expect(() => defineExternalService({ id, env: () => null })).toThrow(
      new ServiceRequestError(
        "A service id must be lowercase words joined by dashes",
      ),
    );
  });

  it.each(["reports", "tax-reports"])("accepts the id %s", (id) => {
    expect(defineExternalService({ id, env: () => null }).id).toBe(id);
  });

  it("does not read the env when it is declared, only on a call", async () => {
    const server = await startService({ status: 200, body: '{"id":"r-1"}' });
    let reads = 0;
    const reports = defineExternalService({
      id: "reports",
      env: () => {
        reads += 1;
        return { url: server.url, secret: SECRET_A };
      },
    });
    expect(reads).toBe(0);

    await expect(reports.call(CALLER, LIST)).resolves.toEqual({ id: "r-1" });

    expect(reads).toBeGreaterThan(0);
  });
});

describe("a service that is not configured", () => {
  it("fails at once, is not worth a retry and is logged as an error", async () => {
    const reports = defineExternalService({ id: "reports", env: () => null });

    await expect(reports.call(CALLER, LIST)).rejects.toMatchObject({
      name: "ServiceCallError",
      code: "core.external-unavailable",
      retryable: false,
      status: null,
    });

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "error",
      message: "[SERVICE] Call failed",
    });
    expect(logs.records[0]?.attributes).toEqual({
      service: "reports",
      method: "GET",
      path: "/v1/reports",
      code: "core.external-unavailable",
      problem: "not-configured",
      attempts: 0,
      durationMs: 0,
    });
  });

  it("fails a system call the same way", async () => {
    const reports = defineExternalService({ id: "reports", env: () => null });

    await expect(
      reports.callAsSystem("nightly cleanup", LIST),
    ).rejects.toMatchObject({
      code: "core.external-unavailable",
      retryable: false,
    });
  });
});
