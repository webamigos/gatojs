import dns from "node:dns/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  header,
  pass,
  passWait,
  reportsAt,
  startService,
} from "./service-world";

const FOUND = { status: 200, body: '{"id":"r-1"}' };
const RESPONSE = z.object({ id: z.string() });
const GET_REPORT = {
  method: "GET",
  path: "/v1/reports/{reportId}",
  params: { reportId: "planted-param" },
  query: { q: "planted-query" },
  response: RESPONSE,
} as const;
const UPDATE_REPORT = {
  ...GET_REPORT,
  method: "PUT",
  body: { title: "planted-body" },
  idempotencyKey: "planted-key",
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

describe("the log of a failed call", () => {
  it("is one warning with the template, the attempts and the last request id", async () => {
    const server = await startService({ status: 503 });
    await pass(5000);

    const ending = endingOf(reportsAt(server.url).call(CALLER, GET_REPORT));
    await passWait(200);
    await passWait(1000);
    await ending;

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "warn",
      message: "[SERVICE] Call failed",
    });
    expect(logs.records[0]?.attributes).toEqual({
      service: "reports",
      method: "GET",
      path: "/v1/reports/{reportId}",
      status: 503,
      code: "core.external-unavailable",
      attempts: 3,
      durationMs: 1200,
      requestId: header(server.arrivals[2], "webhook-id"),
    });
  });

  it("names the transport problem and has no status without an answer", async () => {
    const server = await startService("never");

    const ending = endingOf(
      reportsAt(server.url).callAsSystem("nightly cleanup", GET_REPORT),
    );
    await server.arrived(1);
    await pass(10_000);
    await ending;

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.level).toBe("warn");
    expect(logs.records[0]?.attributes).toEqual({
      service: "reports",
      method: "GET",
      path: "/v1/reports/{reportId}",
      code: "core.external-timeout",
      problem: "timeout",
      attempts: 1,
      durationMs: 10_000,
      requestId: header(server.arrivals[0], "webhook-id"),
    });
  });

  it("has the status of a response that does not match", async () => {
    const server = await startService({ status: 200, body: "planted" });

    await endingOf(reportsAt(server.url).call(CALLER, GET_REPORT));

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "warn",
      attributes: {
        status: 200,
        code: "core.external-bad-response",
        problem: "not-json",
      },
    });
  });

  it.each([
    [400, "warn"],
    [401, "error"],
    [403, "error"],
    [404, "warn"],
    [500, "warn"],
  ])("of %i has the level %s", async (status, level) => {
    const server = await startService({ status });

    await endingOf(reportsAt(server.url).call(CALLER, GET_REPORT));

    expect(logs.records.map((record) => record.level)).toEqual([level]);
  });

  it("has the module's own code for a known error", async () => {
    const server = await startService({
      status: 422,
      body: '{"error":{"code":"quota-exceeded","message":"planted"}}',
    });

    await endingOf(
      reportsAt(server.url).call(CALLER, {
        ...GET_REPORT,
        errors: { "quota-exceeded": "reports.quota-exceeded" },
      }),
    );

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.code).toBe("reports.quota-exceeded");
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });
});

describe("what a log never contains", () => {
  it.each([
    ["an error status", { status: 422, body: '{"message":"planted-text"}' }],
    ["a response that is not JSON", { status: 200, body: "planted-text" }],
    ["a wrong response", { status: 200, body: '{"id":["planted-text"]}' }],
    [
      "a redirect",
      { status: 302, headers: { location: "http://planted-location/" } },
    ],
    ["a lost connection", "reset" as const],
  ])("the data of a request or of %s", async (_label, answer) => {
    const server = await startService(answer);

    const ending = endingOf(reportsAt(server.url).call(CALLER, UPDATE_REPORT));
    if (answer === "reset") {
      await passWait(200);
      await passWait(1000);
    }
    await ending;

    const output = JSON.stringify(logs.records);
    expect(logs.records).toHaveLength(1);
    expect(output).not.toContain("planted");
    expect(output).not.toContain("127.0.0.1");
    expect(output).not.toContain("whsec_");
    expect(output).not.toContain(header(server.arrivals[0], "gato-context"));
    expect(output).not.toContain(
      header(server.arrivals[0], "webhook-signature"),
    );
  });

  it("the address that a host resolved to", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([
      { address: "169.254.169.254", family: 4 },
    ] as never);

    await endingOf(reportsAt("http://reports:8000").call(CALLER, GET_REPORT));

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("blocked-address");
    expect(JSON.stringify(logs.records)).not.toContain("169.254");
  });

  it("the cause of a failed lookup", async () => {
    vi.spyOn(dns, "lookup").mockRejectedValue(
      new Error("getaddrinfo ENOTFOUND planted"),
    );

    await endingOf(reportsAt("http://reports:8000").call(CALLER, GET_REPORT));

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("dns");
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });
});

describe("a call without a log", () => {
  it("is one that succeeds", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(CALLER, GET_REPORT);

    expect(logs.records).toEqual([]);
  });

  it("is one that succeeds after a retry", async () => {
    const server = await startService({ status: 503 }, FOUND);

    const ending = endingOf(reportsAt(server.url).call(CALLER, GET_REPORT));
    await passWait(200);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
    expect(logs.records).toEqual([]);
  });
});
