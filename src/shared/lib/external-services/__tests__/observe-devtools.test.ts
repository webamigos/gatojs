import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { defineExternalService } from "@/shared/lib/external-services";
import {
  reportServiceCall,
  type ServiceCallOutcome,
} from "@/shared/lib/external-services/observe";
import {
  fakeExternalService,
  type ServiceAnswer,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import { captureLogs, type LogCapture } from "@/test/logs";
import { CALLER, endWorld, freezeTime, ORG_1, ORG_2 } from "./service-world";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GET_REPORT = {
  method: "GET",
  path: "/v1/reports/{reportId}",
  params: { reportId: "r-1" },
  response: z.object({ id: z.string() }),
} as const;
const FOUND = { status: 200, json: { id: "r-1" } };

const reports = defineExternalService({ id: "reports", env: () => null });
const record = vi.fn<(kind: string, data: unknown) => void>();
const onError = vi.fn<(kind: string) => void>();

let fake: ServiceFake;
let logs: LogCapture;

function recordedServiceCalls(): unknown[] {
  return record.mock.calls
    .filter(([kind]) => kind === "devtools.service-call")
    .map(([, data]) => data);
}

beforeEach(() => {
  freezeTime();
  logs = captureLogs();
  record.mockReset();
  onError.mockReset();
  fake = fakeExternalService(reports);
});

afterEach(async () => {
  removeDevtoolsSink();
  logs.restore();
  fake.restore();
  await endWorld();
});

describe("a service call with the dev console installed", () => {
  beforeEach(() => {
    installDevtoolsSink({ record }, onError);
  });

  it("records one entry for a successful call and logs nothing", async () => {
    fake.on("GET", "/v1/reports/{reportId}", FOUND);

    await reports.call(CALLER, GET_REPORT);

    expect(recordedServiceCalls()).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: 200,
        code: null,
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: expect.stringMatching(UUID),
        organizationId: "0190a000-0000-7000-8000-000000000001",
        actorUserId: "0190a000-0000-7000-8000-000000000002",
      },
    ]);
    expect(logs.records).toEqual([]);
  });

  it("records the status and the code of a failed call and still logs it", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 429,
      headers: { "retry-after": "60" },
    });

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      code: "core.external-busy",
    });

    expect(recordedServiceCalls()).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: 429,
        code: "core.external-busy",
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: expect.stringMatching(UUID),
        organizationId: "0190a000-0000-7000-8000-000000000001",
        actorUserId: "0190a000-0000-7000-8000-000000000002",
      },
    ]);
    expect(logs.records.map(({ message }) => message)).toEqual([
      "[SERVICE] Call failed",
    ]);
  });

  it("records a system call without an organization and an actor", async () => {
    fake.on("GET", "/v1/reports/{reportId}", FOUND);

    await reports.callAsSystem("nightly cleanup", GET_REPORT);

    expect(recordedServiceCalls()).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: 200,
        code: null,
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: expect.stringMatching(UUID),
        organizationId: null,
        actorUserId: null,
      },
    ]);
  });

  it("records one entry with the number of attempts for a repeated call", async () => {
    fake.on("GET", "/v1/reports/{reportId}", { status: 503 });

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      code: "core.external-unavailable",
    });

    expect(recordedServiceCalls()).toEqual([
      expect.objectContaining({ status: 503, problem: null, attempts: 3 }),
    ]);
  });

  it.each<[string, ServiceAnswer, number | null, string]>([
    ["tls", { failure: "tls" }, null, "core.external-unavailable"],
    ["timeout", { failure: "timeout" }, null, "core.external-timeout"],
    [
      "not-json",
      { status: 200, text: "<html></html>" },
      200,
      "core.external-bad-response",
    ],
    [
      "schema-mismatch",
      { status: 200, json: { id: 1 } },
      200,
      "core.external-bad-response",
    ],
  ])(
    "records the problem %s next to the status and the code",
    async (problem, answer, status, code) => {
      fake.on("GET", "/v1/reports/{reportId}", answer);

      await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
        code,
      });

      expect(recordedServiceCalls()).toEqual([
        expect.objectContaining({ status, code, problem }),
      ]);
    },
  );

  it("records a call to a service that is not configured", async () => {
    const billing = defineExternalService({ id: "billing", env: () => null });

    await expect(billing.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      code: "core.external-unavailable",
    });

    expect(recordedServiceCalls()).toStrictEqual([
      {
        service: "billing",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: null,
        code: "core.external-unavailable",
        problem: "not-configured",
        attempts: 0,
        durationMs: 0,
        requestId: null,
        organizationId: "0190a000-0000-7000-8000-000000000001",
        actorUserId: "0190a000-0000-7000-8000-000000000002",
      },
    ]);
  });

  it("records each call with the organization of its caller, in call order", async () => {
    fake.on("GET", "/v1/reports/{reportId}", FOUND);

    await reports.call({ ...CALLER, organizationId: ORG_1 }, GET_REPORT);
    await reports.call({ ...CALLER, organizationId: ORG_2 }, GET_REPORT);

    expect(recordedServiceCalls()).toEqual([
      expect.objectContaining({
        organizationId: "0190a000-0000-7000-8000-000000000001",
      }),
      expect.objectContaining({
        organizationId: "0190a000-0000-7000-8000-000000000003",
      }),
    ]);
  });

  it.each([
    ["a successful call", 200, { id: "planted-answer" }],
    ["a rejected call", 422, { error: { code: "planted-answer" } }],
    ["a call with an unexpected answer", 200, { planted: "planted-answer" }],
  ])(
    "keeps the content of %s out of the entry",
    async (_name, status, json) => {
      fake.on("PUT", "/v1/reports/{reportId}", {
        status,
        json,
        headers: { "x-planted": "planted-header" },
      });
      const request = {
        method: "PUT",
        path: "/v1/reports/{reportId}",
        params: { reportId: "planted-param" },
        query: { q: "planted-query" },
        body: { title: "planted-body" },
        idempotencyKey: "planted-key",
        response: z.object({ id: z.string() }),
      } as const;

      await Promise.allSettled([
        reports.call(CALLER, request),
        reports.callAsSystem("planted-reason", request),
      ]);

      expect(fake.calls).toHaveLength(2);
      expect(recordedServiceCalls()).toEqual([
        expect.objectContaining({ path: "/v1/reports/{reportId}", status }),
        expect.objectContaining({ path: "/v1/reports/{reportId}", status }),
      ]);
      const recorded = JSON.stringify(record.mock.calls);
      expect(recorded).not.toContain("planted");
      expect(recorded).not.toContain("whsec_");
      expect(recorded).not.toContain("AQEBAQEB");
      expect(recorded).not.toContain("service.test");
    },
  );
});

describe("a service call and a dev console that fails", () => {
  it("still gets its answer, and the kind is reported once", async () => {
    fake.on("GET", "/v1/reports/{reportId}", FOUND);
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onError,
    );

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });
    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });

    expect(onError.mock.calls).toEqual([["devtools.service-call"]]);
  });
});

describe("a service call without the dev console", () => {
  it("works and records nothing after the console is removed", async () => {
    fake.on("GET", "/v1/reports/{reportId}", FOUND);
    installDevtoolsSink({ record }, onError);
    removeDevtoolsSink();

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });

    expect(record).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("fails with the error of the service", async () => {
    fake.on("GET", "/v1/reports/{reportId}", { status: 404 });

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      name: "ServiceCallError",
      code: "core.external-not-found",
      status: 404,
    });
  });

  it("does not build an entry for a successful call", () => {
    let reads = 0;
    const outcome: ServiceCallOutcome = {
      service: "reports",
      method: "GET",
      get path() {
        reads += 1;
        return "/v1/reports/{reportId}";
      },
      status: 200,
      code: null,
      problem: null,
      attempts: 1,
      durationMs: 0,
      requestId: null,
      organizationId: null,
      actorUserId: null,
    };

    reportServiceCall(outcome);

    expect(reads).toBe(0);
  });
});
