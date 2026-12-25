import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  defineExternalService,
  type ExternalServiceDefinition,
} from "@/shared/lib/external-services";
import {
  fakeExternalService,
  type ServiceAnswer,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import { captureLogs, type LogCapture } from "@/test/logs";
import { endingOf, endWorld, freezeTime, ORG_1, USER_1 } from "./service-world";
import { jobContext, PROCESS, settle, STEP } from "./stream-world";

const PATH = "/v1/reports/{reportId}/process";
const readEnv = vi.fn<ExternalServiceDefinition["env"]>();
const reports = defineExternalService({ id: "reports", env: readEnv });
const onEvent = vi.fn<(event: unknown) => unknown>();

let fake: ServiceFake;
let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  readEnv.mockReset().mockReturnValue(null);
  onEvent.mockReset();
  logs = captureLogs();
  fake = fakeExternalService(reports);
});

afterEach(async () => {
  logs.restore();
  fake.restore();
  await endWorld();
});

function streamed(answer: ServiceAnswer) {
  fake.on("POST", PATH, answer);
  return endingOf(
    reports.stream(
      jobContext(),
      { ...PROCESS, errors: { "too-large": "reports.too-large" } },
      { event: STEP, onEvent },
    ),
  );
}

describe("a stream answered by the fake", () => {
  it("gets the events in order and then the result, without the env", async () => {
    const ending = await streamed({
      status: 200,
      lines: [
        { event: { step: 1 } },
        { event: { step: 2 } },
        { result: { ok: true } },
      ],
    });

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }], [{ step: 2 }]]);
    expect(readEnv).not.toHaveBeenCalled();
    expect(logs.records).toEqual([]);
  });

  it("is recorded like a call", async () => {
    await streamed({ status: 200, lines: [{ result: { ok: true } }] });

    expect(fake.calls).toEqual([
      {
        method: "POST",
        path: "/v1/reports/{reportId}/process",
        params: { reportId: "r-1" },
        query: {},
        body: { title: "Zażółć" },
        idempotencyKey: "process-report-1",
        context: {
          v: 1,
          service: "reports",
          organizationId: ORG_1,
          actor: { type: "user", userId: USER_1 },
          serviceMode: false,
        },
      },
    ]);
  });

  it("gets a text line as it is, also an empty one", async () => {
    const ending = await streamed({
      status: 200,
      lines: ["", '{"event":{"step":1}}', "", { result: { ok: true } }],
    });

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
  });

  it("gets the lines of an answer function", async () => {
    fake.on("POST", PATH, ({ idempotencyKey }) => ({
      status: 200,
      lines: [{ result: { key: idempotencyKey } }],
    }));

    const result = await reports.stream(
      jobContext(),
      { ...PROCESS, response: z.object({ key: z.string() }) },
      { event: STEP, onEvent },
    );

    expect(result).toEqual({ key: "process-report-1" });
  });
});

describe("the rules of the real stream behind the fake", () => {
  it.each<[string, ServiceAnswer, object]>([
    [
      "no result",
      { status: 200, lines: [{ event: { step: 1 } }] },
      { code: "core.external-unavailable", retryable: true },
    ],
    [
      "no line",
      { status: 200, lines: [] },
      { code: "core.external-unavailable", retryable: true },
    ],
    [
      "a known error",
      { status: 200, lines: [{ error: { code: "too-large" } }] },
      { code: "reports.too-large", retryable: false, status: 200 },
    ],
    [
      "an unknown error",
      { status: 200, lines: [{ error: { code: "other" } }] },
      { code: "core.external-rejected", retryable: false, status: 200 },
    ],
    [
      "an internal error",
      { status: 200, lines: [{ error: { code: "internal" } }] },
      { code: "core.external-unavailable", retryable: true, status: 200 },
    ],
    [
      "two results",
      {
        status: 200,
        lines: [{ result: { ok: true } }, { result: { ok: true } }],
      },
      { code: "core.external-bad-response", retryable: false, status: 200 },
    ],
    [
      "a line that is not JSON",
      { status: 200, lines: ["planted-text", { result: { ok: true } }] },
      { code: "core.external-bad-response", retryable: false, status: 200 },
    ],
    [
      "a wrong result",
      { status: 200, lines: [{ result: { ok: 1 } }] },
      { code: "core.external-bad-response", retryable: false, status: 200 },
    ],
    [
      "a line over 64 KB",
      { status: 200, lines: [{ event: "a".repeat(65_536) }] },
      { code: "core.external-bad-response", retryable: false },
    ],
    [
      "a plain JSON body",
      { status: 200, json: { ok: true } },
      { code: "core.external-bad-response", retryable: false, status: 200 },
    ],
    [
      "a status",
      { status: 409 },
      { code: "core.external-conflict", retryable: false, status: 409 },
    ],
    [
      "a status with a known code",
      { status: 422, json: { error: { code: "too-large" } } },
      { code: "reports.too-large", retryable: false, status: 422 },
    ],
    [
      "a failure of the network",
      { failure: "timeout" },
      { code: "core.external-timeout", retryable: true, status: null },
    ],
  ])("apply to %s, after one call", async (_name, answer, error) => {
    const ending = await streamed(answer);

    expect(ending).toMatchObject({
      error: { name: "ServiceCallError", ...error },
      atMs: 0,
    });
    expect(fake.calls).toHaveLength(1);
    expect(logs.records).toHaveLength(1);
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });

  it("skip a wrong event and log it", async () => {
    const ending = await streamed({
      status: 200,
      lines: [
        { event: "wrong" },
        { event: { step: 2 } },
        { result: { ok: true } },
      ],
    });

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 2 }]]);
    expect(logs.records).toHaveLength(1);
  });

  it("wait for onEvent before the next event and the result", async () => {
    const steps: unknown[] = [];
    onEvent.mockImplementation(async (event) => {
      steps.push(["start", event]);
      await settle(1);
      steps.push(["end", event]);
    });

    await streamed({
      status: 200,
      lines: [
        { event: { step: 1 } },
        { event: { step: 2 } },
        { result: { ok: true } },
      ],
    });

    expect(steps).toEqual([
      ["start", { step: 1 }],
      ["end", { step: 1 }],
      ["start", { step: 2 }],
      ["end", { step: 2 }],
    ]);
  });

  it("stop at an abort during onEvent", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    onEvent.mockImplementation(() => controller.abort(reason));
    fake.on("POST", PATH, {
      status: 200,
      lines: [
        { event: { step: 1 } },
        { event: { step: 2 } },
        { result: { ok: true } },
      ],
    });

    const ending = await endingOf(
      reports.stream(jobContext({ signal: controller.signal }), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );

    expect(ending).toEqual({ error: reason, atMs: 0 });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(logs.records).toEqual([]);
  });

  it("fail the test for a stream without a registered answer", async () => {
    await expect(
      reports.stream(jobContext(), PROCESS, { event: STEP, onEvent }),
    ).rejects.toThrow(
      /^fake reports: no answer for POST \/v1\/reports\/\{reportId\}\/process$/,
    );
    expect(() => fake.restore()).toThrow(/^fake reports: no answer for POST/);
  });
});
