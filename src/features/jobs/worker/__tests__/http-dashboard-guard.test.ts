// @vitest-environment node
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => ({ names: [] as string[] }));

vi.mock("express", () => {
  loaded.names.push("express");
  return { default: () => () => undefined };
});
vi.mock("@bull-board/api", () => {
  loaded.names.push("@bull-board/api");
  return {};
});
vi.mock("@bull-board/express", () => {
  loaded.names.push("@bull-board/express");
  return {};
});

import { startWorkerHttp, type WorkerHttpServer } from "../http";
import type { WorkerDashboardOptions } from "../dashboard/options";

const PASSWORD = "correct-horse-battery-staple";
const GOOD = `Basic ${Buffer.from(`admin:${PASSWORD}`).toString("base64")}`;
const WRONG = `Basic ${Buffer.from("admin:wrong-password-entirely").toString("base64")}`;
const hasIpv6Loopback = Object.values(os.networkInterfaces())
  .flat()
  .some((entry) => entry?.address === "::1");

const dashboard: WorkerDashboardOptions = {
  user: "admin",
  password: PASSWORD,
  readOnly: true,
  queues: () => [],
};

let server: WorkerHttpServer | undefined;

async function start(
  options: Partial<{ dashboard: WorkerDashboardOptions; host: string }> = {},
): Promise<WorkerHttpServer> {
  server = await startWorkerHttp({
    port: 0,
    host: options.host ?? "127.0.0.1",
    dashboard: options.dashboard,
  });
  return server;
}

function get(
  target: WorkerHttpServer,
  path: string,
  authorization?: string,
  host = "127.0.0.1",
): Promise<Response> {
  const origin = host.includes(":") ? `[${host}]` : host;
  return fetch(`http://${origin}:${target.port}${path}`, {
    headers: authorization === undefined ? {} : { authorization },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T10:00:00.000Z"));
});

afterEach(async () => {
  vi.useRealTimers();
  await server?.close();
  server = undefined;
});

describe("worker HTTP server without a dashboard", () => {
  it("answers 404 not found for /admin/queues", async () => {
    const target = await start();

    const response = await get(target, "/admin/queues");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("not found");
  });

  it("answers 404 for a path under /admin/queues even with credentials", async () => {
    const target = await start();

    const response = await get(target, "/admin/queues/anything", GOOD);

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("not found");
  });

  it("answers GET /health with 200 ok", async () => {
    const target = await start();

    const response = await get(target, "/health");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("loads neither express nor bull-board", async () => {
    const target = await start();

    await get(target, "/admin/queues");
    await get(target, "/admin/queues/api/queues", GOOD);
    await get(target, "/health");

    expect(loaded.names).toStrictEqual([]);
  });
});

describe("worker HTTP server with a dashboard: guard", () => {
  it("answers 401 with the jobs realm challenge and an unauthorized body without credentials", async () => {
    const target = await start({ dashboard });

    const response = await get(target, "/admin/queues");

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe('Basic realm="jobs"');
    expect(await response.text()).toBe("unauthorized");
  });

  it("answers 401 with the challenge for wrong credentials under the prefix", async () => {
    const target = await start({ dashboard });

    const response = await get(target, "/admin/queues/api/queues", WRONG);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe('Basic realm="jobs"');
    expect(await response.text()).toBe("unauthorized");
  });

  it("guards the prefix with a trailing slash and with a query string", async () => {
    const target = await start({ dashboard });

    const trailing = await get(target, "/admin/queues/");
    const query = await get(target, "/admin/queues?tab=failed");

    expect(trailing.status).toBe(401);
    expect(query.status).toBe(401);
  });

  it("does not load express or bull-board before an authorized request", async () => {
    const target = await start({ dashboard });

    await get(target, "/admin/queues");
    await get(target, "/admin/queues", WRONG);
    await get(target, "/health");

    expect(loaded.names).toStrictEqual([]);
  });

  it("answers 404 for a path that only starts with the prefix text and never reaches the guard", async () => {
    const target = await start({ dashboard });

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const response = await get(target, "/admin/queuesX");
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("not found");
    }
    const guarded = await get(target, "/admin/queues");

    expect(guarded.status).toBe(401);
  });

  it("answers GET /health 200 ok without credentials while the dashboard is enabled", async () => {
    const target = await start({ dashboard });

    const response = await get(target, "/health");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("answers 503 on /health after markUnhealthy() without asking for credentials", async () => {
    const target = await start({ dashboard });
    target.markUnhealthy();

    const response = await get(target, "/health");

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("unhealthy");
  });
});

describe("worker HTTP server with a dashboard: lockout", () => {
  it("answers ten wrong requests with 401 and the eleventh with 429 and Retry-After 60", async () => {
    const target = await start({ dashboard });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await get(target, "/admin/queues", WRONG);
      expect(response.status).toBe(401);
    }
    const locked = await get(target, "/admin/queues", WRONG);

    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBe("60");
    expect(locked.headers.get("www-authenticate")).toBeNull();
    expect(await locked.text()).toBe("too many failed attempts");
  });

  it("keeps answering 429 for the correct credentials from the locked address", async () => {
    const target = await start({ dashboard });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await get(target, "/admin/queues");
    }

    const response = await get(target, "/admin/queues", GOOD);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(await response.text()).toBe("too many failed attempts");
    expect(loaded.names).toStrictEqual([]);
  });

  it("counts requests without credentials as failures", async () => {
    const target = await start({ dashboard });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await get(target, "/admin/queues");
      expect(response.status).toBe(401);
    }

    const response = await get(target, "/admin/queues");

    expect(response.status).toBe(429);
  });

  it("reports the remaining seconds in Retry-After as time passes", async () => {
    const target = await start({ dashboard });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await get(target, "/admin/queues", WRONG);
    }
    vi.setSystemTime(new Date("2026-12-04T10:00:20.000Z"));

    const response = await get(target, "/admin/queues", WRONG);

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("40");
  });

  it("still answers /health 200 ok after the address is locked out", async () => {
    const target = await start({ dashboard });
    for (let attempt = 0; attempt < 11; attempt += 1) {
      await get(target, "/admin/queues", WRONG);
    }

    const response = await get(target, "/health");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("does not count 404 responses toward the lockout", async () => {
    const target = await start({ dashboard });
    for (let attempt = 0; attempt < 15; attempt += 1) {
      await get(target, "/somewhere-else");
    }

    const response = await get(target, "/admin/queues");

    expect(response.status).toBe(401);
  });

  it.skipIf(!hasIpv6Loopback)(
    "tracks failures per client address",
    async () => {
      const target = await start({ dashboard, host: "::" });
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await get(target, "/admin/queues", WRONG, "127.0.0.1");
      }

      const lockedV4 = await get(target, "/admin/queues", WRONG, "127.0.0.1");
      const otherClient = await get(target, "/admin/queues", WRONG, "::1");

      expect(lockedV4.status).toBe(429);
      expect(otherClient.status).toBe(401);
    },
  );
});
