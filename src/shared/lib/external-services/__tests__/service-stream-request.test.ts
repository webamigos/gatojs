import dns from "node:dns/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { defineExternalService } from "@/shared/lib/external-services";
import { runInJobScope, type OrganizationJobContext } from "@/shared/lib/jobs";
import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  closedPortUrl,
  endingOf,
  endWorld,
  freezeTime,
  header,
  ORG_1,
  ORG_2,
  pass,
  reportsAt,
  SECRET_A,
  SECRET_B,
  sentContext,
  startService,
  timerDelays,
  USER_1,
  verifyArrival,
  type Answer,
} from "./service-world";
import {
  endStreams,
  jobContext,
  PROCESS,
  startStreamService,
  STEP,
} from "./stream-world";

const HASH_OF_BODY =
  "41ad6e6d3038347d140cb6f53f6d0950b1a40dca236f3ad0ee5dc442e9cb1bb5";
const DONE = { status: 200, body: '{"result":{"ok":true}}\n' };

const onEvent = vi.fn<(event: unknown) => unknown>();
const options = { event: STEP, onEvent };
let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  onEvent.mockReset();
  logs = captureLogs();
});

afterEach(async () => {
  removeDevtoolsSink();
  logs.restore();
  await endStreams();
  await endWorld();
});

describe("the request of a stream", () => {
  it("is signed over the method, the path, the context, the key and the body", async () => {
    const server = await startService(DONE);

    await reportsAt(server.url).stream(
      jobContext(),
      { ...PROCESS, query: { mode: "full" } },
      options,
    );

    expect(server.arrivals).toHaveLength(1);
    const [arrival] = server.arrivals;
    expect(arrival).toMatchObject({
      method: "POST",
      url: "/v1/reports/r-1/process?mode=full",
      body: '{"title":"Zażółć"}',
    });
    expect(header(arrival, "idempotency-key")).toBe("process-report-1");
    expect(header(arrival, "content-type")).toBe("application/json");
    expect(
      verifyArrival(arrival, SECRET_A, {
        idempotencyKey: "process-report-1",
        bodyHash: HASH_OF_BODY,
      }),
    ).toEqual({ ok: true });
  });

  it("is signed also with the previous secret", async () => {
    const server = await startService(DONE);

    await reportsAt(server.url, { previousSecret: SECRET_B }).stream(
      jobContext(),
      PROCESS,
      options,
    );

    expect(
      verifyArrival(server.arrivals[0], SECRET_B, {
        idempotencyKey: "process-report-1",
        bodyHash: HASH_OF_BODY,
      }),
    ).toEqual({ ok: true });
  });

  it("names the organization and the user of the job", async () => {
    const server = await startService(DONE);

    await reportsAt(server.url).stream(jobContext(), PROCESS, options);

    expect(sentContext(server.arrivals[0])).toEqual({
      v: 1,
      service: "reports",
      organizationId: ORG_1,
      actor: { type: "user", userId: USER_1 },
      serviceMode: false,
    });
  });

  it("names the system for a job without a user", async () => {
    const server = await startService(DONE);

    await reportsAt(server.url).stream(
      jobContext({ actorUserId: null }),
      PROCESS,
      options,
    );

    expect(sentContext(server.arrivals[0])).toMatchObject({
      actor: { type: "system" },
    });
  });
});

describe("a request that is refused before it is sent", () => {
  it.each([
    ["the context of a page or an action", CALLER],
    [
      "the origin of a job",
      { organizationId: ORG_1, actorUserId: USER_1, serviceMode: false },
    ],
    [
      "the context of a system job",
      { ...jobContext(), organizationId: undefined },
    ],
    [
      "a job without an organization id",
      { ...jobContext(), organizationId: " " },
    ],
  ])("because of %s", async (_name, context) => {
    const server = await startService(DONE);

    const ending = await runInJobScope(() =>
      endingOf(
        reportsAt(server.url).stream(
          context as unknown as OrganizationJobContext,
          PROCESS,
          options,
        ),
      ),
    );

    expect(ending).toMatchObject({ error: { name: "ServiceRequestError" } });
    expect(server.arrivals).toHaveLength(0);
    expect(logs.records).toEqual([]);
  });

  it.each([
    ["the context of a page or an action", CALLER],
    [
      "the origin of a job",
      { organizationId: ORG_1, actorUserId: USER_1, serviceMode: false },
    ],
  ])(
    "with a message that asks for the context of a job, for %s",
    async (_name, context) => {
      await expect(
        reportsAt("http://reports:8000").stream(
          context as unknown as OrganizationJobContext,
          PROCESS,
          options,
        ),
      ).rejects.toThrow(/^a stream needs the context of a job$/);
    },
  );

  it.each([null, undefined])(
    "with a message that asks for an idempotencyKey, for %s",
    async (idempotencyKey) => {
      await expect(
        reportsAt("http://reports:8000").stream(
          jobContext(),
          { ...PROCESS, idempotencyKey: idempotencyKey as unknown as string },
          options,
        ),
      ).rejects.toThrow(/^a stream needs an idempotencyKey$/);
    },
  );

  it.each([
    ["no idempotency key", null],
    ["an undefined idempotency key", undefined],
    ["an empty idempotency key", ""],
    ["an idempotency key with a line end", "key\n1"],
  ])("because of %s", async (_name, idempotencyKey) => {
    const server = await startService(DONE);

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, idempotencyKey: idempotencyKey as string },
        options,
      ),
    );

    expect(ending).toMatchObject({ error: { name: "ServiceRequestError" } });
    expect(server.arrivals).toHaveLength(0);
  });

  it("because the job of another organization is running", async () => {
    const server = await startService(DONE);

    const ending = await runInOrganizationScope(ORG_2, () =>
      endingOf(reportsAt(server.url).stream(jobContext(), PROCESS, options)),
    );

    expect(ending).toMatchObject({
      error: {
        name: "ServiceRequestError",
        message: "caller belongs to another organization than the running job",
      },
    });
    expect(server.arrivals).toHaveLength(0);
  });

  it("because the request belongs to another organization", async () => {
    const server = await startService(DONE);

    const ending = await runInRequestOrganization(
      { organizationId: ORG_2 },
      () =>
        endingOf(reportsAt(server.url).stream(jobContext(), PROCESS, options)),
    );

    expect(ending).toMatchObject({
      error: {
        name: "ServiceRequestError",
        message: "caller belongs to another organization than the request",
      },
    });
    expect(server.arrivals).toHaveLength(0);
  });
});

describe("a status that is not a success", () => {
  it.each<[number, string, boolean]>([
    [302, "core.external-bad-response", false],
    [400, "core.external-rejected", false],
    [401, "core.external-rejected", false],
    [404, "core.external-not-found", false],
    [409, "core.external-conflict", false],
    [429, "core.external-busy", true],
    [500, "core.external-unavailable", true],
    [503, "core.external-unavailable", true],
    [504, "core.external-timeout", true],
  ])(
    "%i is %s, retryable: %s, after one request",
    async (status, code, retryable) => {
      const server = await startService(
        {
          status,
          headers: { location: "/elsewhere" },
          body: '{"event":{"step":1}}\n{"result":{"ok":true}}\n',
        },
        DONE,
      );

      const ending = await endingOf(
        reportsAt(server.url).stream(jobContext(), PROCESS, options),
      );
      await pass(60_000);

      expect(ending).toMatchObject({
        error: { name: "ServiceCallError", code, retryable, status },
        atMs: 0,
      });
      expect(onEvent).not.toHaveBeenCalled();
      expect(server.arrivals).toHaveLength(1);
    },
  );

  it.each([
    [422, "reports.input-too-large"],
    [401, "core.external-rejected"],
  ])("%i with a known code in its body is %s", async (status, code) => {
    const server = await startService({
      status,
      body: '{\n  "error": {\n    "code": "input-too-large"\n  }\n}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        {
          ...PROCESS,
          errors: { "input-too-large": "reports.input-too-large" },
        },
        options,
      ),
    );

    expect(ending).toMatchObject({ error: { code, status, retryable: false } });
  });
});

describe("the client never repeats a stream", () => {
  it.each<[string, Answer]>([
    ["a lost connection", "reset"],
    ["an answer without a result", { status: 200, body: "" }],
    ["a busy service", { status: 429, headers: { "retry-after": "1" } }],
    ["an unavailable service", { status: 503 }],
  ])("also outside a job runner, after %s", async (_name, answer) => {
    const server = await startService(answer, DONE);

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, options),
    );
    await pass(120_000);

    expect(ending).toMatchObject({ error: { retryable: true }, atMs: 0 });
    expect(server.arrivals).toHaveLength(1);
    expect(timerDelays()).not.toContain(200);
  });

  it("after a refused connection", async () => {
    const url = await closedPortUrl();

    const ending = await endingOf(
      reportsAt(url).stream(jobContext(), PROCESS, options),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
      atMs: 0,
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.attempts).toBe(1);
  });
});

describe("a service that cannot be reached", () => {
  it("has a blocked address", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([
      { address: "169.254.169.254", family: 4 },
    ] as never);

    const ending = await endingOf(
      reportsAt("http://reports:8000").stream(jobContext(), PROCESS, options),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("blocked-address");
  });

  it("is not configured", async () => {
    const reports = defineExternalService({ id: "reports", env: () => null });

    const ending = await endingOf(
      reports.stream(jobContext(), PROCESS, options),
    );

    expect(ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: false },
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "error",
      attributes: { problem: "not-configured", attempts: 0 },
    });
  });
});

describe("the row of a stream in the dev console", () => {
  const record = vi.fn<(kind: string, data: unknown) => void>();
  const rows = () =>
    record.mock.calls
      .filter(([kind]) => kind === "devtools.service-call")
      .map(([, data]) => data);

  beforeEach(() => {
    record.mockReset();
    installDevtoolsSink({ record }, vi.fn());
  });

  const planted = {
    ...PROCESS,
    response: z.object({ note: z.string() }),
  };
  const plantedOptions = { event: z.object({ note: z.string() }), onEvent };

  it("is one for a stream that succeeds, with its whole duration", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), planted, plantedOptions),
    );
    const work = await server.work();
    await work.write('{"event":{"note":"planted-1"}}\n');
    await pass(1_500);
    await work.write('{"event":{"note":"planted-2"}}\n');
    expect(rows()).toEqual([]);
    work.end('{"result":{"note":"planted-3"}}\n');
    await ending;

    expect(rows()).toStrictEqual([
      {
        service: "reports",
        method: "POST",
        path: "/v1/reports/{reportId}/process",
        status: 200,
        code: null,
        problem: null,
        attempts: 1,
        durationMs: 1_500,
        requestId: header(work.arrival, "webhook-id"),
        organizationId: ORG_1,
        actorUserId: USER_1,
      },
    ]);
    expect(logs.records).toEqual([]);
  });

  it("is one for a stream that fails, without the content of the lines", async () => {
    const server = await startService({
      status: 200,
      body: '{"event":{"note":"planted-1"}}\n{"error":{"code":"planted-2","message":"planted-3"}}\n',
    });

    await endingOf(
      reportsAt(server.url).stream(jobContext(), planted, plantedOptions),
    );

    expect(rows()).toStrictEqual([
      {
        service: "reports",
        method: "POST",
        path: "/v1/reports/{reportId}/process",
        status: 200,
        code: "core.external-rejected",
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: header(server.arrivals[0], "webhook-id"),
        organizationId: ORG_1,
        actorUserId: USER_1,
      },
    ]);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "warn",
      message: "[SERVICE] Call failed",
    });
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });

  it("is missing for an aborted stream, as for an aborted call", async () => {
    const controller = new AbortController();
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(
        jobContext({ signal: controller.signal }),
        PROCESS,
        options,
      ),
    );
    await server.work();

    controller.abort(new Error("stop"));
    await ending;

    expect(rows()).toEqual([]);
  });
});
