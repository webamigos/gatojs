import dns from "node:dns/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runInJobScope } from "@/shared/lib/jobs";
import { captureLogs } from "@/test/logs";
import {
  CALLER,
  closedPortUrl,
  endingOf,
  endWorld,
  freezeTime,
  pass,
  reportsAt,
  startService,
} from "./service-world";

const RESPONSE = z.object({ id: z.string() });
const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: RESPONSE,
} as const;
const WITH_KEY = {
  method: "POST",
  path: "/v1/reports",
  idempotencyKey: "create-report-1",
  response: RESPONSE,
} as const;
const WITHOUT_KEY = { ...WITH_KEY, idempotencyKey: null } as const;

const FAILING_STATUSES = [
  [429, "core.external-busy"],
  [500, "core.external-unavailable"],
  [502, "core.external-unavailable"],
  [503, "core.external-unavailable"],
  [504, "core.external-timeout"],
] as const;

async function unresolvedUrl(): Promise<string> {
  vi.spyOn(dns, "lookup").mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));
  return "http://reports:8000";
}

async function metadataUrl(): Promise<string> {
  vi.spyOn(dns, "lookup").mockResolvedValue([
    { address: "169.254.169.254", family: 4 },
  ] as never);
  return "http://reports:8000";
}

async function withoutTlsUrl(): Promise<string> {
  const { url } = await startService({ status: 200 });
  return url.replace("http:", "https:");
}

const NOTHING_SENT: [string, string, () => Promise<string>][] = [
  ["a failed lookup", "dns", unresolvedUrl],
  ["a blocked address", "blocked-address", metadataUrl],
  ["a failed TLS handshake", "tls", withoutTlsUrl],
];

beforeEach(() => freezeTime());
afterEach(endWorld);

describe("a write without a key tells a job not to send it again", () => {
  it.each(FAILING_STATUSES)(
    "after %i, with the code %s",
    async (status, code) => {
      const server = await startService({ status });

      const ending = await runInJobScope(() =>
        endingOf(reportsAt(server.url).call(CALLER, WITHOUT_KEY)),
      );

      expect(ending).toMatchObject({
        error: { code, status, retryable: false },
      });
    },
  );

  it.each(["PUT", "PATCH", "DELETE"] as const)(
    "also when it is a %s",
    async (method) => {
      const server = await startService({ status: 503 });

      const ending = await endingOf(
        reportsAt(server.url).call(CALLER, { ...WITHOUT_KEY, method }),
      );

      expect(ending).toMatchObject({ error: { retryable: false } });
    },
  );

  it("after a 503 with a code that the module knows", async () => {
    const server = await startService({
      status: 503,
      body: '{"error":{"code":"restarting"}}',
    });

    const ending = await endingOf(
      reportsAt(server.url).call(CALLER, {
        ...WITHOUT_KEY,
        errors: { restarting: "reports.restarting" },
      }),
    );

    expect(ending).toMatchObject({
      error: { code: "reports.restarting", retryable: false },
    });
  });

  it("also when the caller sets a key on the same request while it is sent", async () => {
    const server = await startService({ status: 503 });
    const request = { ...WITHOUT_KEY, idempotencyKey: null as string | null };

    const ending = endingOf(reportsAt(server.url).call(CALLER, request));
    request.idempotencyKey = "create-report-1";

    expect(await ending).toMatchObject({
      error: { status: 503, retryable: false },
    });
    expect(server.arrivals).toHaveLength(1);
    expect(server.arrivals[0]?.headers).not.toHaveProperty("idempotency-key");
  });

  it("after a refused connection", async () => {
    const ending = await endingOf(
      reportsAt(await closedPortUrl()).call(CALLER, WITHOUT_KEY),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: false },
    });
  });

  it.each(NOTHING_SENT)("after %s (%s)", async (_label, problem, urlOf) => {
    const url = await urlOf();
    const logs = captureLogs();

    const ending = await runInJobScope(() =>
      endingOf(reportsAt(url).call(CALLER, WITHOUT_KEY)),
    );
    logs.restore();

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: false },
    });
    expect(logs.records[0]?.attributes?.problem).toBe(problem);
  });

  it("after a connection lost when the request had arrived", async () => {
    const server = await startService("reset");

    const ending = await endingOf(
      reportsAt(server.url).call(CALLER, WITHOUT_KEY),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: false },
    });
  });

  it("after a timeout", async () => {
    const server = await startService("never");

    const ending = endingOf(reportsAt(server.url).call(CALLER, WITHOUT_KEY));
    await server.arrived(1);
    await pass(10_000);

    expect(await ending).toMatchObject({
      error: { code: "core.external-timeout", retryable: false },
    });
  });
});

describe.each([
  ["a GET", LIST],
  ["a write with a key", WITH_KEY],
])("%s lets a job send it again", (_label, request) => {
  it.each(FAILING_STATUSES)(
    "after %i, with the code %s",
    async (status, code) => {
      const server = await startService({ status });

      const ending = await runInJobScope(() =>
        endingOf(reportsAt(server.url).call(CALLER, request)),
      );

      expect(ending).toMatchObject({
        error: { code, status, retryable: true },
      });
    },
  );

  it("after a refused connection", async () => {
    const url = await closedPortUrl();

    const ending = await runInJobScope(() =>
      endingOf(reportsAt(url).call(CALLER, request)),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
    });
  });

  it.each(NOTHING_SENT)("after %s (%s)", async (_label, problem, urlOf) => {
    const url = await urlOf();
    const logs = captureLogs();

    const ending = await runInJobScope(() =>
      endingOf(reportsAt(url).call(CALLER, request)),
    );
    logs.restore();

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
    });
    expect(logs.records[0]?.attributes?.problem).toBe(problem);
  });

  it("after a timeout", async () => {
    const server = await startService("never");

    const ending = runInJobScope(() =>
      endingOf(reportsAt(server.url).call(CALLER, request)),
    );
    await server.arrived(1);
    await pass(10_000);

    expect(await ending).toMatchObject({
      error: { code: "core.external-timeout", retryable: true },
    });
  });
});
