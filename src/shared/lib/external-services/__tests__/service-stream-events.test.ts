import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { isInJobScope, runInJobScope } from "@/shared/lib/jobs";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  endingOf,
  endWorld,
  freezeTime,
  ORG_1,
  pass,
  reportsAt,
  startService,
  until,
} from "./service-world";
import {
  endStreams,
  jobContext,
  PROCESS,
  settle,
  startStreamService,
  STEP,
} from "./stream-world";

const TWO_STEPS =
  '{"event":{"step":1}}\n{"event":{"step":2}}\n{"result":{"ok":true}}\n';
const BLOCK = `{"event":{"step":1,"note":"${"a".repeat(60_000)}"}}\n`;

let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endStreams();
  await endWorld();
});

describe("an event that does not fit the schema", () => {
  it("is skipped and logged once, and the work goes on", async () => {
    const onEvent = vi.fn();
    const server = await startService({
      status: 200,
      body: '{"event":{"step":1}}\n{"event":{"step":"planted-text"}}\n{"event":{"step":3}}\n{"result":{"ok":true}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }], [{ step: 3 }]]);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "warn",
      message: "[SERVICE] Event does not fit its schema, skipped",
      attributes: {
        service: "reports",
        path: "/v1/reports/{reportId}/process",
      },
    });
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });

  it("is logged once for a call, however many there are", async () => {
    const onEvent = vi.fn();
    const server = await startService({
      status: 200,
      body: '{"event":1}\n{"event":null}\n{"event":"x"}\n{"result":{"ok":true}}\n',
    });
    const reports = reportsAt(server.url);
    const stream = () =>
      reports.stream(jobContext(), PROCESS, { event: STEP, onEvent });

    expect(await stream()).toEqual({ ok: true });
    expect(logs.records).toHaveLength(1);
    expect(await stream()).toEqual({ ok: true });
    expect(logs.records).toHaveLength(2);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("is also one whose schema throws", async () => {
    const onEvent = vi.fn();
    const server = await startService({ status: 200, body: TWO_STEPS });

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP.transform(({ step }) => {
          if (step === 1) {
            throw new Error("planted-text");
          }
          return step;
        }),
        onEvent,
      }),
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[2]]);
    expect(logs.records).toHaveLength(1);
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });
});

describe("an event that fits the schema", () => {
  it("reaches onEvent as the output of the schema", async () => {
    const onEvent = vi.fn();
    const server = await startService({ status: 200, body: TWO_STEPS });

    await reportsAt(server.url).stream(jobContext(), PROCESS, {
      event: STEP.transform(async ({ step }) => `step ${step}`),
      onEvent,
    });

    expect(onEvent.mock.calls).toEqual([["step 1"], ["step 2"]]);
  });

  it("may be null", async () => {
    const onEvent = vi.fn();
    const server = await startService({
      status: 200,
      body: '{"event":null}\n{"result":{"ok":true}}\n',
    });

    await reportsAt(server.url).stream(jobContext(), PROCESS, {
      event: z.null(),
      onEvent,
    });

    expect(onEvent.mock.calls).toEqual([[null]]);
    expect(logs.records).toEqual([]);
  });

  it("reaches onEvent inside the scope of the job", async () => {
    const scopes: unknown[] = [];
    const server = await startStreamService();
    const ending = await runInJobScope(() =>
      runInOrganizationScope(ORG_1, async () => {
        const streaming = endingOf(
          reportsAt(server.url).stream(jobContext(), PROCESS, {
            event: STEP,
            onEvent: () => {
              scopes.push([isInJobScope(), currentOrganizationScope()]);
            },
          }),
        );
        const work = await server.work();
        await work.write('{"event":{"step":1}}\n');
        work.end('{"result":{"ok":true}}\n');
        return streaming;
      }),
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(scopes).toEqual([[true, ORG_1]]);
  });
});

describe("onEvent that fails", () => {
  it.each<[string, () => unknown]>([
    [
      "throws",
      () => {
        throw new Error("the stage was not saved");
      },
    ],
    ["rejects", () => Promise.reject(new Error("the stage was not saved"))],
  ])(
    "because it %s does not stop the call, and is logged once",
    async (_name, fail) => {
      const onEvent = vi.fn(fail);
      const server = await startService({
        status: 200,
        body: '{"event":"planted-1"}\n{"event":"planted-2"}\n{"result":{"ok":true}}\n',
      });

      const ending = await endingOf(
        reportsAt(server.url).stream(jobContext(), PROCESS, {
          event: z.string(),
          onEvent,
        }),
      );

      expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
      expect(onEvent.mock.calls).toEqual([["planted-1"], ["planted-2"]]);
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]).toMatchObject({
        level: "error",
        message: "[SERVICE] onEvent failed, the stream goes on",
        attributes: {
          service: "reports",
          path: "/v1/reports/{reportId}/process",
        },
      });
      const output = JSON.stringify(logs.records);
      expect(output).toContain("the stage was not saved");
      expect(output).not.toContain("planted");
    },
  );

  it("has its own log next to the one of a skipped event", async () => {
    const server = await startService({
      status: 200,
      body: '{"event":"x"}\n{"event":{"step":1}}\n{"result":{"ok":true}}\n',
    });

    await reportsAt(server.url).stream(jobContext(), PROCESS, {
      event: STEP,
      onEvent: () => {
        throw new Error("the stage was not saved");
      },
    });

    expect(logs.records.map(({ level }) => level)).toEqual(["warn", "error"]);
  });
});

describe("a slow onEvent", () => {
  it("gets one event at a time and ends before the call", async () => {
    const steps: string[] = [];
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const server = await startService({ status: 200, body: TWO_STEPS });
    const call = reportsAt(server.url)
      .stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent: async ({ step }) => {
          steps.push(`start ${step}`);
          await (step === 1 ? first : second).promise;
          steps.push(`end ${step}`);
        },
      })
      .then((result) => {
        steps.push("result");
        return result;
      });

    await until(
      () => steps.length > 0,
      () => "no event arrived",
    );
    await settle();
    expect(steps).toEqual(["start 1"]);
    first.resolve();
    await settle();
    expect(steps).toEqual(["start 1", "end 1", "start 2"]);
    second.resolve();

    expect(await call).toEqual({ ok: true });
    expect(steps).toEqual(["start 1", "end 1", "start 2", "end 2", "result"]);
  });

  it("does not count as silence of the service", async () => {
    const saved = Promise.withResolvers<void>();
    const onEvent = vi.fn(() => saved.promise);
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
        idleTimeoutMs: 2_000,
      }),
    );
    const work = await server.work();
    await work.write('{"event":{"step":1}}\n');
    work.end('{"result":{"ok":true}}\n');
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "no event arrived",
    );

    await pass(5_000);
    saved.resolve();

    expect(await ending).toEqual({ value: { ok: true }, atMs: 5_000 });
  });

  it("does not count as silence after the last byte, also for an event without a line end", async () => {
    const saved = Promise.withResolvers<void>();
    const onEvent = vi.fn(() => saved.promise);
    const server = await startService({
      status: 200,
      body: '{"event":{"step":1}}',
    });
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
        idleTimeoutMs: 2_000,
      }),
    );
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "no event arrived",
    );

    await pass(5_000);
    saved.resolve();

    expect(await ending).toMatchObject({
      error: { code: "core.external-unavailable", retryable: true },
      atMs: 5_000,
    });
  });

  it("does not outlive the time limit of the stream", async () => {
    const onEvent = vi.fn(() => new Promise(() => {}));
    const server = await startService({ status: 200, body: TWO_STEPS });
    const ending = endingOf(
      reportsAt(server.url, { streamTimeoutMs: 1_000 }).stream(
        jobContext(),
        PROCESS,
        { event: STEP, onEvent },
      ),
    );
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "no event arrived",
    );

    await pass(5_000);

    expect(await ending).toMatchObject({
      error: { code: "core.external-timeout", retryable: true },
      atMs: 1_000,
    });
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("holds back a service that sends more than the job can take", async () => {
    const saved = Promise.withResolvers<void>();
    const onEvent = vi.fn(() => saved.promise);
    const controller = new AbortController();
    const reason = new Error("stop");
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url, {
        maxResponseBytes: 500_000_000,
      }).stream(jobContext({ signal: controller.signal }), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );
    const work = await server.work();

    work.pour(BLOCK.repeat(1_000));
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "no event arrived",
    );
    await settle(400);

    expect(work.unsentBytes()).toBeGreaterThan(0);
    controller.abort(reason);
    saved.resolve();
    expect(await ending).toEqual({ error: reason, atMs: 0 });
  });
});
