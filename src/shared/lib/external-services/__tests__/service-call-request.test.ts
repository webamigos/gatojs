import { context, trace, TraceFlags } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ServiceRequestError } from "@/shared/lib/external-services";
import { runInJobScope } from "@/shared/lib/jobs";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { captureLogs } from "@/test/logs";
import {
  CALLER,
  endWorld,
  freezeTime,
  header,
  ORG_1,
  ORG_2,
  reportsAt,
  SECRET_A,
  SECRET_B,
  sentContext,
  startService,
  USER_1,
  verifyArrival,
} from "./service-world";

const REPORT = z.object({ id: z.string() });
const FOUND = { status: 200, body: '{"id":"r-1","extra":true}' };
const HASH_OF_NOTHING =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const HASH_OF_REPORT =
  "31e7f383bc35ff51f371a3ed0cee9b0083d59b16b6f4e13333a0ca5cbef5c858";
const GET_REPORT = {
  method: "GET",
  path: "/v1/reports/{reportId}",
  params: { reportId: "r-1" },
  response: REPORT,
} as const;
const CREATE_REPORT = {
  method: "POST",
  path: "/v1/reports",
  body: { title: "Zażółć", year: 2026 },
  idempotencyKey: "create-report-1",
  response: REPORT,
} as const;

beforeEach(() => freezeTime());
afterEach(endWorld);

describe("a GET call", () => {
  it("returns the parsed response, without the fields that the schema does not know", async () => {
    const server = await startService(FOUND);

    const report = await reportsAt(server.url).call(CALLER, GET_REPORT);

    expect(report).toStrictEqual({ id: "r-1" });
    expect(server.arrivals).toHaveLength(1);
    expect(server.arrivals[0]).toMatchObject({
      method: "GET",
      url: "/v1/reports/r-1",
      body: "",
      headers: { accept: "application/json" },
    });
    expect(server.arrivals[0]?.headers).not.toHaveProperty("content-type");
    expect(server.arrivals[0]?.headers).not.toHaveProperty("idempotency-key");
  });

  it("returns the output of the schema, not its input", async () => {
    const server = await startService(FOUND);

    const length = await reportsAt(server.url).call(CALLER, {
      ...GET_REPORT,
      response: REPORT.transform(({ id }) => id.length),
    });

    expect(length).toBe(3);
  });

  it("is signed for the path, the query and the context that arrived", async () => {
    const server = await startService(FOUND);

    await reportsAt(`${server.url}/api`).call(CALLER, {
      ...GET_REPORT,
      params: { reportId: "łódź 1" },
      query: { tag: ["x y", "z"], page: undefined },
    });

    const [arrival] = server.arrivals;
    expect(arrival?.url).toBe(
      "/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z",
    );
    expect(header(arrival, "webhook-timestamp")).toBe("1797930000");
    expect(
      verifyArrival(arrival, SECRET_A, {
        idempotencyKey: "",
        bodyHash: HASH_OF_NOTHING,
      }),
    ).toEqual({ ok: true });
    expect(sentContext(arrival)).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: ORG_1,
      actor: { type: "user", userId: USER_1 },
      serviceMode: false,
      impersonatedBy: null,
    });
  });

  it("refuses a parameter that would change the path and sends nothing", async () => {
    const server = await startService(FOUND);

    await expect(
      reportsAt(server.url).call(CALLER, {
        ...GET_REPORT,
        params: { reportId: ".." },
      }),
    ).rejects.toBeInstanceOf(ServiceRequestError);

    expect(server.arrivals).toHaveLength(0);
  });
});

describe("a call with a body", () => {
  it("sends JSON and the idempotency key, both under the signature", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(CALLER, CREATE_REPORT);

    const [arrival] = server.arrivals;
    expect(arrival).toMatchObject({
      method: "POST",
      url: "/v1/reports",
      body: '{"title":"Zażółć","year":2026}',
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "idempotency-key": "create-report-1",
      },
    });
    expect(
      verifyArrival(arrival, SECRET_A, {
        idempotencyKey: "create-report-1",
        bodyHash: HASH_OF_REPORT,
      }),
    ).toEqual({ ok: true });
  });

  it("sends no idempotency key for null, and signs that there is none", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(CALLER, {
      ...CREATE_REPORT,
      idempotencyKey: null,
    });

    const [arrival] = server.arrivals;
    expect(arrival?.headers).not.toHaveProperty("idempotency-key");
    expect(
      verifyArrival(arrival, SECRET_A, {
        idempotencyKey: "",
        bodyHash: HASH_OF_REPORT,
      }),
    ).toEqual({ ok: true });
  });

  it("sends no content type when there is no body", async () => {
    const server = await startService({ status: 204 });

    await reportsAt(server.url).call(CALLER, {
      method: "DELETE",
      path: "/v1/reports",
      idempotencyKey: null,
      response: null,
    });

    expect(server.arrivals[0]).toMatchObject({ method: "DELETE", body: "" });
    expect(server.arrivals[0]?.headers).not.toHaveProperty("content-type");
  });

  it("refuses an invalid idempotency key and sends nothing", async () => {
    const server = await startService(FOUND);

    await expect(
      reportsAt(server.url).call(CALLER, {
        ...CREATE_REPORT,
        idempotencyKey: "a b",
      }),
    ).rejects.toBeInstanceOf(ServiceRequestError);

    expect(server.arrivals).toHaveLength(0);
  });
});

describe("key rotation", () => {
  it("signs with the current secret first and the previous one second", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url, { previousSecret: SECRET_B }).call(
      CALLER,
      GET_REPORT,
    );

    const [arrival] = server.arrivals;
    const signatures = header(arrival, "webhook-signature").split(" ");
    expect(signatures).toHaveLength(2);
    const signedBy = (signature: string | undefined, secret: string) =>
      verifyArrival(
        arrival && {
          ...arrival,
          headers: { ...arrival.headers, "webhook-signature": signature },
        },
        secret,
        { idempotencyKey: "", bodyHash: HASH_OF_NOTHING },
      );
    expect(signedBy(signatures[0], SECRET_A)).toEqual({ ok: true });
    expect(signedBy(signatures[1], SECRET_B)).toEqual({ ok: true });
  });

  it("sends one signature without a previous secret", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(CALLER, GET_REPORT);

    expect(
      header(server.arrivals[0], "webhook-signature").split(" "),
    ).toHaveLength(1);
  });
});

describe("the organization of a call", () => {
  it.each([
    ["a session", { ...CALLER, organizationId: ORG_2 }],
    [
      "a job origin",
      { organizationId: ORG_2, actorUserId: null, serviceMode: false },
    ],
  ])(
    "inside an organization job, %s of another organization is refused and nothing is sent",
    async (_label, caller) => {
      const server = await startService(FOUND);

      await expect(
        runInOrganizationScope(ORG_1, () =>
          reportsAt(server.url).call(caller, GET_REPORT),
        ),
      ).rejects.toThrow(
        new ServiceRequestError(
          "caller belongs to another organization than the running job",
        ),
      );

      expect(server.arrivals).toHaveLength(0);
    },
  );

  it("inside an organization job, a caller of the same organization is sent", async () => {
    const server = await startService(FOUND);

    await runInOrganizationScope(ORG_1, () =>
      reportsAt(server.url).call(CALLER, GET_REPORT),
    );

    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_1,
    });
  });

  it("a system job can name the organization in an origin", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(
      { organizationId: ORG_1, actorUserId: null, serviceMode: false },
      GET_REPORT,
    );

    expect(sentContext(server.arrivals[0])).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: ORG_1,
      actor: { type: "system" },
      serviceMode: false,
    });
  });

  it("two calls one after the other carry their own organizations", async () => {
    const server = await startService(FOUND);
    const reports = reportsAt(server.url);

    await reports.call(CALLER, GET_REPORT);
    await reports.call({ ...CALLER, organizationId: ORG_2 }, GET_REPORT);

    expect(server.arrivals).toHaveLength(2);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_1,
    });
    expect(sentContext(server.arrivals[1])).toMatchObject({
      organizationId: ORG_2,
    });
  });
});

describe("a caller without a usable identity", () => {
  it.each([
    ["organization", { ...CALLER, organizationId: "  " }],
    ["user", { ...CALLER, userId: "  " }],
    [
      "user of a job",
      { organizationId: ORG_1, actorUserId: "", serviceMode: false },
    ],
  ])("because of a blank %s sends nothing", async (_label, caller) => {
    const server = await startService(FOUND);

    await expect(
      reportsAt(server.url).call(caller, GET_REPORT),
    ).rejects.toBeInstanceOf(ServiceRequestError);

    expect(server.arrivals).toHaveLength(0);
  });
});

describe("a system call", () => {
  it("names no organization and gives its reason", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).callAsSystem("nightly cleanup", GET_REPORT);

    expect(sentContext(server.arrivals[0])).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: null,
      reason: "nightly cleanup",
      actor: { type: "system" },
      serviceMode: false,
    });
  });

  it.each(["", "  "])("refuses the reason %j", async (reason) => {
    const server = await startService(FOUND);

    await expect(
      reportsAt(server.url).callAsSystem(reason, GET_REPORT),
    ).rejects.toBeInstanceOf(ServiceRequestError);

    expect(server.arrivals).toHaveLength(0);
  });
});

describe("a system call inside a job", () => {
  it("is refused in a job of an organization, without a request or a log", async () => {
    const server = await startService(FOUND);
    const logs = captureLogs();

    try {
      await expect(
        runInOrganizationScope(ORG_1, () =>
          reportsAt(server.url).callAsSystem("nightly cleanup", GET_REPORT),
        ),
      ).rejects.toThrow(
        new ServiceRequestError(
          "a job of an organization cannot call a service as the system",
        ),
      );
    } finally {
      logs.restore();
    }

    expect(server.arrivals).toHaveLength(0);
    expect(logs.records).toEqual([]);
  });

  it("is sent in a system job", async () => {
    const server = await startService(FOUND);

    await runInJobScope(() =>
      reportsAt(server.url).callAsSystem("nightly cleanup", GET_REPORT),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: null,
      reason: "nightly cleanup",
    });
  });
});

describe("the trace of a call", () => {
  beforeEach(() => {
    context.setGlobalContextManager(
      new AsyncLocalStorageContextManager().enable(),
    );
  });
  afterEach(() => context.disable());

  it("is sent as traceparent when a trace is active", async () => {
    const server = await startService(FOUND);
    const active = trace.setSpanContext(context.active(), {
      traceId: "0af7651916cd43dd8448eb211c80319c",
      spanId: "b7ad6b7169203331",
      traceFlags: TraceFlags.SAMPLED,
    });

    await context.with(active, () =>
      reportsAt(server.url).call(CALLER, GET_REPORT),
    );

    expect(header(server.arrivals[0], "traceparent")).toBe(
      "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    );
  });

  it("is left out when no trace is active", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(CALLER, GET_REPORT);

    expect(server.arrivals[0]?.headers).not.toHaveProperty("traceparent");
  });
});
