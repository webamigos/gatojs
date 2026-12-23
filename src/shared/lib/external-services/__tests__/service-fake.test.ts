import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  ServiceRequestError,
  type ExternalServiceDefinition,
} from "@/shared/lib/external-services";
import {
  fakeExternalService,
  type ServiceAnswer,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import {
  CALLER,
  endWorld,
  freezeTime,
  ORG_1,
  ORG_2,
  USER_1,
} from "./service-world";

const REPORT = z.object({ id: z.string() });
const GET_REPORT = {
  method: "GET",
  path: "/v1/reports/{reportId}",
  params: { reportId: "r-1" },
  response: REPORT,
} as const;
const CREATE = {
  method: "POST",
  path: "/v1/reports",
  body: { title: "Zażółć" },
  idempotencyKey: "create-report-1",
  response: REPORT,
} as const;

const readEnv = vi.fn<ExternalServiceDefinition["env"]>();
const reports = defineExternalService({ id: "reports", env: readEnv });

let fake: ServiceFake;

beforeEach(() => {
  freezeTime();
  readEnv.mockReset().mockReturnValue(null);
  fake = fakeExternalService(reports);
});

afterEach(async () => {
  fake.restore();
  await endWorld();
});

describe("a call answered by the fake", () => {
  it("gets the answer without the env of the module", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 200,
      json: { id: "r-1" },
    });

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });
    expect(readEnv).not.toHaveBeenCalled();
  });

  it("is recorded with the path template, the parameters and the caller", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 200,
      json: { id: "r-1" },
    });

    await reports.call(CALLER, GET_REPORT);

    expect(fake.calls).toEqual([
      {
        method: "GET",
        path: "/v1/reports/{reportId}",
        params: { reportId: "r-1" },
        query: {},
        body: undefined,
        idempotencyKey: null,
        context: {
          v: 1,
          service: "reports",
          organizationId: ORG_1,
          actor: { type: "user", userId: USER_1 },
          serviceMode: false,
          impersonatedBy: null,
        },
      },
    ]);
  });

  it("is recorded with parameters and query values as text", async () => {
    fake.on("GET", "/v1/years/{year}/reports", { status: 200, json: [] });

    await reports.call(CALLER, {
      method: "GET",
      path: "/v1/years/{year}/reports",
      params: { year: 2026 },
      query: { tag: ["x y", "z"], page: 2, draft: false },
      response: z.array(REPORT),
    });

    expect(fake.calls[0]?.params).toEqual({ year: "2026" });
    expect(fake.calls[0]?.query).toEqual({
      tag: ["x y", "z"],
      page: ["2"],
      draft: ["false"],
    });
  });

  it("is recorded with the body and the idempotency key of a write", async () => {
    fake.on("POST", "/v1/reports", { status: 201, json: { id: "r-2" } });

    await reports.call(CALLER, CREATE);
    await reports.call(CALLER, { ...CREATE, idempotencyKey: null });

    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[0]).toMatchObject({
      method: "POST",
      body: { title: "Zażółć" },
      idempotencyKey: "create-report-1",
    });
    expect(fake.calls[1]?.idempotencyKey).toBeNull();
  });

  it("is recorded with the reason of a system call", async () => {
    fake.on("DELETE", "/v1/drafts", { status: 204 });

    const result = await reports.callAsSystem("nightly cleanup", {
      method: "DELETE",
      path: "/v1/drafts",
      idempotencyKey: "cleanup-1",
      response: null,
    });

    expect(result).toBeUndefined();
    expect(fake.calls[0]?.context).toEqual({
      v: 1,
      service: "reports",
      organizationId: null,
      reason: "nightly cleanup",
      actor: { type: "system" },
      serviceMode: false,
    });
  });

  it.each([[null], [0], [false], [""]])(
    "gets the JSON value %j as it was registered",
    async (json) => {
      fake.on("GET", "/v1/value", { status: 200, json });

      const value = await reports.call(CALLER, {
        method: "GET",
        path: "/v1/value",
        response: z.unknown(),
      });

      expect(value).toBe(json);
    },
  );

  it("gets a text answer parsed as the body of the response", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 200,
      text: '{"id":"Zażółć"}',
    });

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "Zażółć" });
  });
});

describe("the rules of the real client behind the fake", () => {
  it.each<[string, ServiceAnswer]>([
    ["does not match the schema", { status: 200, json: { id: 1 } }],
    ["is not JSON", { status: 200, text: "<html></html>" }],
    ["is empty", { status: 200 }],
  ])("refuse an answer that %s", async (_name, answer) => {
    fake.on("GET", "/v1/reports/{reportId}", answer);

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      name: "ServiceCallError",
      service: "reports",
      code: "core.external-bad-response",
      retryable: false,
      status: 200,
    });
  });

  it.each([
    ["timeout", "core.external-timeout", true],
    ["connect", "core.external-unavailable", true],
    ["dns", "core.external-unavailable", true],
    ["tls", "core.external-unavailable", true],
    ["blocked-address", "core.external-unavailable", true],
    ["response-too-large", "core.external-bad-response", false],
  ] as const)(
    "turn the failure %s into %s, retryable: %s",
    async (failure, code, retryable) => {
      fake.on("GET", "/v1/reports/{reportId}", { failure });

      await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
        name: "ServiceCallError",
        code,
        retryable,
        status: null,
      });
    },
  );

  it("map a status and the known error code in its body", async () => {
    fake.on("POST", "/v1/reports", {
      status: 422,
      json: { error: { code: "quota-exceeded" } },
    });
    const errors = { "quota-exceeded": "reports.quota-exceeded" };

    await expect(reports.call(CALLER, CREATE)).rejects.toMatchObject({
      code: "core.external-rejected",
      status: 422,
    });
    await expect(
      reports.call(CALLER, { ...CREATE, errors }),
    ).rejects.toMatchObject({ code: "reports.quota-exceeded", status: 422 });
  });

  it("read the headers of the answer in any letter case", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 429,
      headers: { "Retry-After": "60" },
    });

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      code: "core.external-busy",
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("refuse a request that cannot be built, before it reaches the fake", async () => {
    fake.on("GET", "/v1/reports/{reportId}", {
      status: 200,
      json: { id: "r-1" },
    });

    await expect(
      reports.call(CALLER, { ...GET_REPORT, params: { reportId: "../r-1" } }),
    ).rejects.toBeInstanceOf(ServiceRequestError);
    expect(fake.calls).toEqual([]);
  });
});

describe("an answer function", () => {
  it("tells two organizations apart", async () => {
    fake.on("GET", "/v1/reports", ({ context }) => ({
      status: 200,
      json: context.organizationId === ORG_1 ? [{ id: "r-1" }] : [],
    }));
    const listFor = (organizationId: string) =>
      reports.call(
        { ...CALLER, organizationId },
        { method: "GET", path: "/v1/reports", response: z.array(REPORT) },
      );

    expect(await listFor(ORG_1)).toEqual([{ id: "r-1" }]);
    expect(await listFor(ORG_2)).toEqual([]);
    expect(fake.calls.map(({ context }) => context.organizationId)).toEqual([
      ORG_1,
      ORG_2,
    ]);
  });

  it("sees the whole call", async () => {
    const answer = vi.fn(() => ({ status: 201, json: { id: "r-2" } }));
    fake.on("POST", "/v1/reports", answer);

    await reports.call(CALLER, { ...CREATE, query: { notify: true } });

    expect(answer.mock.calls).toEqual([
      [
        {
          method: "POST",
          path: "/v1/reports",
          params: {},
          query: { notify: ["true"] },
          body: { title: "Zażółć" },
          idempotencyKey: "create-report-1",
          context: {
            v: 1,
            service: "reports",
            organizationId: ORG_1,
            actor: { type: "user", userId: USER_1 },
            serviceMode: false,
            impersonatedBy: null,
          },
        },
      ],
    ]);
  });
});

// WHY: the time is frozen here, so a client that still waited between attempts would never answer.
describe("a repeated call", { timeout: 3_000 }, () => {
  it("succeeds after 503 without waiting and records both attempts", async () => {
    let attempts = 0;
    fake.on("GET", "/v1/reports/{reportId}", () => {
      attempts += 1;
      return attempts === 1
        ? { status: 503 }
        : { status: 200, json: { id: "r-1" } };
    });

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });
    expect(fake.calls).toHaveLength(2);
  });

  it("does not wait for the time in Retry-After", async () => {
    let attempts = 0;
    fake.on("GET", "/v1/reports/{reportId}", () => {
      attempts += 1;
      return attempts === 1
        ? { status: 429, headers: { "retry-after": "2" } }
        : { status: 200, json: { id: "r-1" } };
    });

    expect(await reports.call(CALLER, GET_REPORT)).toEqual({ id: "r-1" });
    expect(fake.calls).toHaveLength(2);
  });

  it("stops after three attempts", async () => {
    fake.on("GET", "/v1/reports/{reportId}", { status: 503 });

    await expect(reports.call(CALLER, GET_REPORT)).rejects.toMatchObject({
      code: "core.external-unavailable",
      status: 503,
    });
    expect(fake.calls).toHaveLength(3);
  });

  it("is not made for a write without a key", async () => {
    fake.on("POST", "/v1/reports", { status: 503 });

    await expect(
      reports.call(CALLER, { ...CREATE, idempotencyKey: null }),
    ).rejects.toMatchObject({ code: "core.external-unavailable" });
    expect(fake.calls).toHaveLength(1);
  });
});
