import dns from "node:dns/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runInJobScope } from "@/shared/lib/jobs";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  closedPortUrl,
  endingOf,
  endWorld,
  freezeTime,
  header,
  passWait,
  reportsAt,
  SECRET_A,
  startService,
  verifyArrival,
} from "./service-world";

const HASH_OF_BODY =
  "d18cf48fd28c7dd4929d91f1d76220d95bf206baf427783184a80eba6ee821f3";
const FOUND = { status: 200, body: '{"id":"r-1"}' };
const DOWN = { status: 503 };
const RESPONSE = z.object({ id: z.string() });
const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: RESPONSE,
} as const;
const CREATE = {
  method: "POST",
  path: "/v1/reports",
  body: { title: "one" },
  idempotencyKey: "create-report-1",
  response: RESPONSE,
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

describe("a GET that fails for a moment", () => {
  it("is sent again after 200 ms and 1,000 ms", async () => {
    const server = await startService(DOWN, DOWN, FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(200);
    await passWait(1000);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 1200 });
    expect(server.arrivals.map(({ atMs }) => atMs)).toEqual([0, 200, 1200]);
  });

  it("has a new id, timestamp and signature on every attempt", async () => {
    vi.setSystemTime(new Date("2026-12-22T09:00:00.900Z"));
    const server = await startService(DOWN, DOWN, FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(200);
    await passWait(1000);
    await ending;

    const sent = (name: string) =>
      server.arrivals.map((arrival) => header(arrival, name));
    expect(sent("webhook-timestamp")).toEqual([
      "1797930000",
      "1797930001",
      "1797930002",
    ]);
    expect(new Set(sent("webhook-id")).size).toBe(3);
    expect(new Set(sent("webhook-signature")).size).toBe(3);
  });

  it("spreads the waits by a random tenth", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const server = await startService(DOWN, FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(180);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 180 });
  });

  it("gives up after three requests", async () => {
    const server = await startService(DOWN);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(200);
    await passWait(1000);

    expect(await ending).toMatchObject({
      error: {
        code: "core.external-unavailable",
        retryable: true,
        status: 503,
      },
      atMs: 1200,
    });
    expect(server.arrivals).toHaveLength(3);
  });

  it.each([429, 502, 503, 504])("is repeated after %i", async (status) => {
    const server = await startService({ status }, FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(200);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
    expect(server.arrivals).toHaveLength(2);
  });

  it("is repeated after a lost connection", async () => {
    const server = await startService("reset", FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(200);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
  });

  it("is repeated after a 503 with a code that the module knows", async () => {
    const server = await startService(
      { status: 503, body: '{"error":{"code":"restarting"}}' },
      FOUND,
    );

    const ending = endingOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        errors: { restarting: "reports.restarting" },
      }),
    );
    await passWait(200);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
  });

  it.each([302, 400, 401, 404, 409, 422, 500, 501])(
    "is not repeated after %i",
    async (status) => {
      const server = await startService({ status }, FOUND);

      const ending = await endingOf(reportsAt(server.url).call(CALLER, LIST));

      expect(ending).toMatchObject({ error: { status }, atMs: 0 });
      expect(server.arrivals).toHaveLength(1);
    },
  );

  it("is not repeated after a response that does not match", async () => {
    const server = await startService({ status: 200, body: "[]" }, FOUND);

    const ending = await endingOf(reportsAt(server.url).call(CALLER, LIST));

    expect(ending).toMatchObject({
      error: { code: "core.external-bad-response" },
      atMs: 0,
    });
    expect(server.arrivals).toHaveLength(1);
  });

  it("is not repeated for a blocked address", async () => {
    const lookup = vi
      .spyOn(dns, "lookup")
      .mockResolvedValue([{ address: "169.254.169.254", family: 4 }] as never);

    const ending = await endingOf(
      reportsAt("http://reports:8000").call(CALLER, LIST),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable" },
      atMs: 0,
    });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("is not repeated for a host that does not resolve", async () => {
    const lookup = vi
      .spyOn(dns, "lookup")
      .mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));

    const ending = await endingOf(
      reportsAt("http://reports:8000").call(CALLER, LIST),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable" },
      atMs: 0,
    });
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});

describe("a write", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "%s with a key is repeated with the same key and body, each time signed",
    async (method) => {
      const server = await startService(DOWN, DOWN, FOUND);
      const body = { title: "one" };

      const ending = endingOf(
        reportsAt(server.url).call(CALLER, { ...CREATE, method, body }),
      );
      await server.arrived(1);
      body.title = "changed while waiting";
      await passWait(200);
      await passWait(1000);

      expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 1200 });
      expect(server.arrivals.map((arrival) => arrival.body)).toEqual([
        '{"title":"one"}',
        '{"title":"one"}',
        '{"title":"one"}',
      ]);
      expect(
        server.arrivals.map((arrival) => header(arrival, "idempotency-key")),
      ).toEqual(["create-report-1", "create-report-1", "create-report-1"]);
      expect(
        server.arrivals.map((arrival) =>
          verifyArrival(arrival, SECRET_A, {
            idempotencyKey: "create-report-1",
            bodyHash: HASH_OF_BODY,
          }),
        ),
      ).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    },
  );

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "%s without a key is sent once",
    async (method) => {
      const server = await startService(DOWN, FOUND);

      const ending = await endingOf(
        reportsAt(server.url).call(CALLER, {
          ...CREATE,
          method,
          idempotencyKey: null,
        }),
      );

      expect(ending).toMatchObject({ error: { status: 503 }, atMs: 0 });
      expect(server.arrivals).toHaveLength(1);
    },
  );

  it.each(["POST", "DELETE"] as const)(
    "%s without a key is tried once also after a refused connection",
    async (method) => {
      const ending = await endingOf(
        reportsAt(await closedPortUrl()).call(CALLER, {
          ...CREATE,
          method,
          idempotencyKey: null,
        }),
      );

      expect(ending).toMatchObject({
        error: { code: "core.external-unavailable" },
        atMs: 0,
      });
      expect(
        logs.records.map(({ attributes }) => attributes?.attempts),
      ).toEqual([1]);
    },
  );

  it("with a key is tried three times after refused connections", async () => {
    const ending = endingOf(
      reportsAt(await closedPortUrl()).call(CALLER, CREATE),
    );
    await passWait(200);
    await passWait(1000);

    expect(await ending).toMatchObject({
      error: { code: "core.external-unavailable" },
      atMs: 1200,
    });
    expect(logs.records.map(({ attributes }) => attributes?.attempts)).toEqual([
      3,
    ]);
  });

  it("with a key is not repeated after 500", async () => {
    const server = await startService({ status: 500 }, FOUND);

    await endingOf(reportsAt(server.url).call(CALLER, CREATE));

    expect(server.arrivals).toHaveLength(1);
  });
});

describe("Retry-After", () => {
  const busy = (value: string) => ({
    status: 429,
    headers: { "retry-after": value },
  });

  it.each([
    ["seconds", "2"],
    ["a date", "Tue, 22 Dec 2026 09:00:02 GMT"],
  ])("in %s moves the next request to 2,000 ms", async (_label, value) => {
    const server = await startService(busy(value), FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await passWait(2000);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 2000 });
    expect(server.arrivals.map(({ atMs }) => atMs)).toEqual([0, 2000]);
  });

  it.each(["0", "soon", "Tue, 22 Dec 2026 08:00:00 GMT"])(
    "of %j leaves the usual 200 ms",
    async (value) => {
      const server = await startService(busy(value), FOUND);

      const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
      await passWait(200);

      expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
    },
  );

  it("longer than the time left fails at once", async () => {
    const server = await startService(busy("60"), FOUND);

    const ending = await endingOf(reportsAt(server.url).call(CALLER, LIST));

    expect(ending).toMatchObject({
      error: { code: "core.external-busy", retryable: true, status: 429 },
      atMs: 0,
    });
    expect(server.arrivals).toHaveLength(1);
  });

  it("that would use up all the time left fails at once", async () => {
    const server = await startService(busy("2"), FOUND);

    const ending = await endingOf(
      reportsAt(server.url, { timeoutMs: 2000 }).call(CALLER, LIST),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-busy" },
      atMs: 0,
    });
  });

  it("is compared with the time left, not with the whole limit", async () => {
    const server = await startService(DOWN, busy("2"), FOUND);

    const ending = endingOf(
      reportsAt(server.url, { timeoutMs: 2100 }).call(CALLER, LIST),
    );
    await passWait(200);

    expect(await ending).toMatchObject({
      error: { code: "core.external-busy" },
      atMs: 200,
    });
    expect(server.arrivals).toHaveLength(2);
  });
});

describe("a call inside a job", () => {
  it("leaves the retries to the job", async () => {
    const server = await startService(DOWN, FOUND);

    const ending = await runInJobScope(() =>
      endingOf(reportsAt(server.url).call(CALLER, LIST)),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
      atMs: 0,
    });
    expect(server.arrivals).toHaveLength(1);
  });

  it("sends a write with a key once as well", async () => {
    const server = await startService(DOWN, FOUND);

    await runInJobScope(() =>
      endingOf(reportsAt(server.url).call(CALLER, CREATE)),
    );

    expect(server.arrivals).toHaveLength(1);
  });
});
