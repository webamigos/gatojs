import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  endingOf,
  endWorld,
  freezeTime,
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

const BAD_RESPONSE = {
  name: "ServiceCallError",
  service: "reports",
  code: "core.external-bad-response",
  retryable: false,
  status: 200,
};
const LOST = {
  name: "ServiceCallError",
  service: "reports",
  code: "core.external-unavailable",
  retryable: true,
  status: null,
};

const onEvent = vi.fn<(event: unknown) => unknown>();
let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  onEvent.mockReset();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endStreams();
  await endWorld();
});

async function streamOf(body: string) {
  const server = await startService({ status: 200, body });
  return endingOf(
    reportsAt(server.url).stream(jobContext(), PROCESS, {
      event: STEP,
      onEvent,
    }),
  );
}

describe("the lines of a streamed answer", () => {
  it("give the events in order and then the result", async () => {
    const ending = await streamOf(
      '{"event":{"step":1}}\n{"event":{"step":2}}\n{"result":{"ok":true}}\n',
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }], [{ step: 2 }]]);
    expect(logs.records).toEqual([]);
  });

  it("may end with a result that has no line end", async () => {
    const ending = await streamOf(
      '{"event":{"step":1}}\n{"result":{"ok":true}}',
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
  });

  it("may end with CR LF, also the empty ones", async () => {
    const ending = await streamOf(
      '\r\n{"event":{"step":1}}\r\n\r\n{"result":{"ok":true}}\r\n\r\n',
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
  });

  it("may be empty before, between and after the others", async () => {
    const ending = await streamOf(
      '\n\n{"event":{"step":1}}\n\n{"result":{"ok":true}}\n\n',
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(logs.records).toEqual([]);
  });

  it("may be only a result", async () => {
    const ending = await streamOf('{"result":{"ok":false}}\n');

    expect(ending).toEqual({ value: { ok: false }, atMs: 0 });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("are read from any answer of success, such as 202", async () => {
    const server = await startService({
      status: 202,
      body: '{"result":{"ok":true}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
  });

  it("reach onEvent before the answer ends", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );
    const work = await server.work();

    await work.write('{"event":{"step":1}}\n');
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "the event did not arrive while the answer was open",
    );
    work.end('{"result":{"ok":true}}\n');

    expect(await ending).toEqual({ value: { ok: true }, atMs: 0 });
  });
});

describe("a line in several chunks", () => {
  const TEXT = Buffer.from(
    '{"event":{"note":"Zażółć"}}\n{"result":{"name":"gęślą 🦎"}}\n',
  );
  const request = { ...PROCESS, response: z.object({ name: z.string() }) };
  const event = z.object({ note: z.string() });

  async function streamCutAt(cuts: readonly number[]) {
    const notes: unknown[] = [];
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), request, {
        event,
        onEvent: (note) => {
          notes.push(note);
        },
      }),
    );
    const work = await server.work();
    let from = 0;
    for (const cut of cuts) {
      await work.write(TEXT.subarray(from, cut));
      from = cut;
    }
    work.end();
    return { ended: await ending, notes };
  }

  it("gives the same text when the cut is inside a two-byte character", async () => {
    expect([...TEXT.subarray(20, 22)]).toEqual([0xc5, 0xbc]);

    expect(await streamCutAt([21, TEXT.length])).toEqual({
      ended: { value: { name: "gęślą 🦎" }, atMs: 0 },
      notes: [{ note: "Zażółć" }],
    });
  });

  test.prop(
    [
      fc.uniqueArray(fc.integer({ min: 1, max: TEXT.length - 1 }), {
        minLength: 1,
        maxLength: 3,
      }),
    ],
    { numRuns: 12 },
  )("gives the same text for any cuts", async (cuts) => {
    const ordered = [...cuts].sort((left, right) => left - right);

    expect(await streamCutAt([...ordered, TEXT.length])).toEqual({
      ended: { value: { name: "gęślą 🦎" }, atMs: 0 },
      notes: [{ note: "Zażółć" }],
    });
  });
});

describe("an answer without a result", () => {
  it.each([
    ["is empty", ""],
    ["has only empty lines", "\n\n"],
    ["ends after an event", '{"event":{"step":1}}\n'],
  ])(
    "that %s is a lost service, so a job may try again",
    async (_name, body) => {
      const ending = await streamOf(body);

      expect(ending).toMatchObject({ error: LOST, atMs: 0 });
      expect(logs.records.map(({ attributes }) => attributes)).toMatchObject([
        { code: "core.external-unavailable", problem: "connect" },
      ]);
    },
  );

  it.each([
    ["after an event", '{"event":{"step":1}}\n'],
    ["in the middle of a line", '{"event":{"step":1}}\n{"result":{"ok":tr'],
  ])(
    "because the connection broke %s is a lost service",
    async (_name, text) => {
      const server = await startStreamService();
      const ending = endingOf(
        reportsAt(server.url).stream(jobContext(), PROCESS, {
          event: STEP,
          onEvent,
        }),
      );
      const work = await server.work();
      await work.write(text);

      work.cut();

      expect(await ending).toMatchObject({ error: LOST });
      expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
      expect(server.arrivals).toHaveLength(1);
    },
  );
});

describe("an answer that ends in the middle of a line", () => {
  it.each([
    ["a result", '{"event":{"step":1}}\n{"resu'],
    ["an event", '{"event":{"step":1}}\n{"event":{"step":'],
    ["an error", '{"event":{"step":1}}\n{"error":{"code":"inter'],
    ["its first character", '{"event":{"step":1}}\n{'],
  ])("of %s is a lost service", async (_name, body) => {
    const server = await startService({ status: 200, body });

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );

    expect(ending).toMatchObject({ error: LOST, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records.map(({ attributes }) => attributes)).toMatchObject([
      { code: "core.external-unavailable", problem: "connect" },
    ]);
  });

  it("is a refused answer when that line has its end", async () => {
    const ending = await streamOf('{"event":{"step":1}}\n{"resu\n');

    expect(ending).toMatchObject({ error: BAD_RESPONSE, atMs: 0 });
    expect(logs.records[0]?.attributes?.problem).toBe("not-json");
  });

  it("still gives a whole last event without a line end to onEvent", async () => {
    const ending = await streamOf('{"event":{"step":1}}\n{"event":{"step":2}}');

    expect(ending).toMatchObject({ error: LOST });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }], [{ step: 2 }]]);
  });
});

describe("a line that breaks the format", () => {
  it.each([
    ["text", "planted-text", "not-json"],
    ["half of an object", '{"event":{"step":', "not-json"],
    ["an unknown key", '{"progress":5}', "schema-mismatch"],
    ["an empty object", "{}", "schema-mismatch"],
    ["an array", "[]", "schema-mismatch"],
    ["null", "null", "schema-mismatch"],
    ["a number", "5", "schema-mismatch"],
    ["a string", '"event"', "schema-mismatch"],
    ["an error without a code", '{"error":{}}', "schema-mismatch"],
    [
      "an error with a code that is not text",
      '{"error":{"code":5}}',
      "schema-mismatch",
    ],
    [
      "an event and a result in one",
      '{"event":{"step":2},"result":{"ok":true}}',
      "schema-mismatch",
    ],
  ])("such as %s ends the call", async (_name, line, problem) => {
    const ending = await streamOf(
      `{"event":{"step":1}}\n${line}\n{"event":{"step":3}}\n{"result":{"ok":true}}\n`,
    );

    expect(ending).toMatchObject({ error: BAD_RESPONSE, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "warn",
      message: "[SERVICE] Call failed",
      attributes: {
        status: 200,
        code: "core.external-bad-response",
        problem,
      },
    });
  });

  it("such as an error with another key next to it is not taken for an error of the service", async () => {
    const ending = await streamOf(
      '{"error":{"code":"internal"},"progress":5}\n',
    );

    expect(ending).toMatchObject({ error: BAD_RESPONSE });
    expect(logs.records[0]?.attributes?.problem).toBe("schema-mismatch");
  });

  it("closes the connection while the service still works", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );
    const work = await server.work();

    await work.write("planted-text\n");

    expect(await ending).toMatchObject({ error: BAD_RESPONSE });
    expect(await work.closesWithinOneSecond()).toBe(true);
  });
});

describe("a line after the last one", () => {
  it.each([
    ["a second result", '{"result":{"ok":true}}\n{"result":{"ok":true}}\n'],
    ["an event", '{"result":{"ok":true}}\n{"event":{"step":1}}\n'],
    ["an error", '{"result":{"ok":true}}\n{"error":{"code":"late"}}\n'],
    ["text", '{"result":{"ok":true}}\nplanted-text\n'],
    ["a result after an error", '{"error":{"code":"x"}}\n{"result":{}}\n'],
    [
      "a second result without a line end",
      '{"result":{"ok":true}}\n\n{"result":{"ok":true}}',
    ],
  ])("is refused when it is %s", async (_name, body) => {
    const ending = await streamOf(body);

    expect(ending).toMatchObject({ error: BAD_RESPONSE });
    expect(onEvent).not.toHaveBeenCalled();
    expect(logs.records).toHaveLength(1);
  });

  it("is refused also when it comes later than the result", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );
    const work = await server.work();

    await work.write('{"result":{"ok":true}}\n');
    work.end('{"result":{"ok":false}}\n');

    expect(await ending).toMatchObject({ error: BAD_RESPONSE });
  });
});

describe("the size of a line", () => {
  const request = { ...PROCESS, response: z.string() };

  async function resultOf(body: string) {
    const server = await startService({ status: 200, body });
    return endingOf(
      reportsAt(server.url).stream(jobContext(), request, {
        event: STEP,
        onEvent,
      }),
    );
  }

  it("may be exactly 65,536 bytes", async () => {
    const line = `{"result":"${"a".repeat(65_523)}"}`;
    expect(Buffer.byteLength(line)).toBe(65_536);

    const ending = await resultOf(`${line}\n`);

    expect(ending).toEqual({ value: "a".repeat(65_523), atMs: 0 });
  });

  it.each([
    ["65,537 bytes", `{"result":"${"a".repeat(65_524)}"}\n`],
    ["65,537 bytes without a line end", `{"result":"${"a".repeat(65_524)}"}`],
    ["fewer characters but more bytes", `{"result":"${"ż".repeat(33_000)}"}\n`],
  ])("may not be %s", async (_name, body) => {
    const ending = await resultOf(body);

    expect(ending).toMatchObject({
      error: { code: "core.external-bad-response", retryable: false },
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("response-too-large");
  });

  it("is limited for one line, not for all of them", async () => {
    const event = `{"event":{"step":1,"note":"${"a".repeat(40_000)}"}}\n`;

    const ending = await streamOf(
      `${event}${event}${event}{"result":{"ok":true}}\n`,
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent).toHaveBeenCalledTimes(3);
  });

  it("is refused before the line ends", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
      }),
    );
    const work = await server.work();

    work.pour("a".repeat(65_537));

    expect(await ending).toMatchObject({
      error: { code: "core.external-bad-response", retryable: false },
      atMs: 0,
    });
    expect(await work.closesWithinOneSecond()).toBe(true);
  });
});

describe("the size of the whole answer", () => {
  const BODY =
    '{"event":{"step":1}}\n{"event":{"step":2}}\n{"result":{"ok":true}}\n';

  async function streamWithLimit(maxResponseBytes: number) {
    const server = await startService({ status: 200, body: BODY });
    return endingOf(
      reportsAt(server.url, { maxResponseBytes }).stream(
        jobContext(),
        PROCESS,
        { event: STEP, onEvent },
      ),
    );
  }

  it("may be exactly maxResponseBytes", async () => {
    expect(Buffer.byteLength(BODY)).toBe(65);

    expect(await streamWithLimit(65)).toEqual({ value: { ok: true }, atMs: 0 });
  });

  it("may not be one byte more", async () => {
    expect(await streamWithLimit(64)).toMatchObject({
      error: { code: "core.external-bad-response", retryable: false },
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("response-too-large");
  });

  it("counts every chunk of a long stream", async () => {
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url, { maxResponseBytes: 50 }).stream(
        jobContext(),
        PROCESS,
        { event: STEP, onEvent },
      ),
    );
    const work = await server.work();

    await work.write('{"event":{"step":1}}\n');
    await work.write('{"event":{"step":2}}\n');
    await settle();
    expect(onEvent).toHaveBeenCalledTimes(2);
    await work.write('{"event":{"step":3}}\n');

    expect(await ending).toMatchObject({
      error: { code: "core.external-bad-response", retryable: false },
    });
    expect(await work.closesWithinOneSecond()).toBe(true);
  });
});

describe("the result", () => {
  it("is refused when it does not fit the schema", async () => {
    const ending = await streamOf('{"result":{"ok":"planted-text"}}\n');

    expect(ending).toMatchObject({ error: BAD_RESPONSE });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("schema-mismatch");
    expect(JSON.stringify(logs.records)).not.toContain("planted");
  });

  it.each([
    ["null", '{"result":null}\n', null],
    ["false", '{"result":false}\n', false],
    ["0", '{"result":0}\n', 0],
    ["an empty text", '{"result":""}\n', ""],
  ])("may be %s", async (_name, body, value) => {
    const server = await startService({ status: 200, body });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, response: z.unknown() },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toEqual({ value, atMs: 0 });
  });

  it("is the output of the schema", async () => {
    const server = await startService({
      status: 200,
      body: '{"result":{"at":"2026-12-24"}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        {
          ...PROCESS,
          response: z
            .object({ at: z.string() })
            .transform(async ({ at }) => `on ${at}`),
        },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toEqual({ value: "on 2026-12-24", atMs: 0 });
  });

  it("is not read when the request expects none", async () => {
    const server = await startService({
      status: 200,
      body: '{"result":{"anything":1}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, response: null },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toEqual({ value: undefined, atMs: 0 });
  });

  it("is still needed when the request expects none", async () => {
    const server = await startService({
      status: 200,
      body: '{"event":{"step":1}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, response: null },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toMatchObject({ error: LOST });
  });
});

describe("an error line", () => {
  const errors = {
    "input-too-large": "reports.input-too-large",
  };

  async function streamError(line: string) {
    const server = await startService({
      status: 200,
      body: `{"event":{"step":1}}\n${line}`,
    });
    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, errors },
        { event: STEP, onEvent },
      ),
    );
    return { ending, server };
  }

  it.each([
    ["with a line end", '{"error":{"code":"input-too-large"}}\n'],
    ["without a line end", '{"error":{"code":"input-too-large"}}'],
    [
      "with a message next to the code",
      '{"error":{"code":"input-too-large","message":"planted-text"}}\n',
    ],
  ])(
    "with a known code %s gives the module's code and is final",
    async (_name, line) => {
      const { ending, server } = await streamError(line);

      expect(ending).toMatchObject({
        error: {
          name: "ServiceCallError",
          code: "reports.input-too-large",
          retryable: false,
          status: 200,
        },
      });
      expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
      expect(server.arrivals).toHaveLength(1);
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]?.attributes?.code).toBe("reports.input-too-large");
      expect(JSON.stringify(logs.records)).not.toContain("planted");
    },
  );

  it.each(["planted-code", "Internal", "constructor", "__proto__", ""])(
    "with the unknown code %j is a refusal without that code",
    async (code) => {
      const { ending } = await streamError(`{"error":{"code":"${code}"}}\n`);

      expect(ending).toMatchObject({
        error: {
          name: "ServiceCallError",
          code: "core.external-rejected",
          retryable: false,
          status: 200,
        },
      });
      expect(JSON.stringify(logs.records)).not.toContain("planted");
    },
  );

  it.each([
    ["other known codes", errors],
    ["no known codes", undefined],
  ])(
    "with the code internal and %s is a failed service, so a job may try again",
    async (_name, known) => {
      const server = await startService({
        status: 200,
        body: '{"error":{"code":"internal"}}\n',
      });

      const ending = await endingOf(
        reportsAt(server.url).stream(
          jobContext(),
          { ...PROCESS, errors: known },
          { event: STEP, onEvent },
        ),
      );

      expect(ending).toMatchObject({
        error: {
          name: "ServiceCallError",
          code: "core.external-unavailable",
          retryable: true,
          status: 200,
        },
        atMs: 0,
      });
      expect(server.arrivals).toHaveLength(1);
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]?.attributes?.code).toBe(
        "core.external-unavailable",
      );
    },
  );

  it("with the code internal gives the module's own code and is final when it has one", async () => {
    const server = await startService({
      status: 200,
      body: '{"error":{"code":"internal"}}\n',
    });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, errors: { internal: "reports.failed" } },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toMatchObject({
      error: { code: "reports.failed", retryable: false, status: 200 },
    });
  });
});
