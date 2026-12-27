// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import {
  attribute,
  bindRequestToSession,
  setRequestIdResolver,
} from "../attribution";
import {
  UNKNOWN_REMOTE_PARENT,
  clearSharedDevtoolsState,
  endHandleRequest,
  requestEntries,
  runProxy,
  setupTelemetry,
  startHandleRequest,
  startRender,
} from "./next-spans";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const ACTION_ID = "407f3a9c0e5b1d2c4f60a8e7d9b3c5f1a2e4d6b8c0";

const RENDER_END = {
  route: "/[locale]/users",
  status: 200,
  from: 10,
  to: 50,
  method: "POST",
};

function actAsRequest(traceId: string | null, requestHeaders: HeadersInit) {
  setRequestIdResolver(() => traceId);
  headersMock.mockResolvedValue(new Headers(requestHeaders));
}

function startAction(tracer: ReturnType<typeof setupTelemetry>["tracer"]) {
  const proxy = runProxy(tracer, {
    target: "/en/users",
    from: 0,
    to: 6,
    method: "POST",
  });
  const render = startRender(tracer, proxy, {
    target: "/en/users",
    at: 10,
    method: "POST",
  });
  return { render, traceId: proxy.spanContext().traceId };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  headersMock.mockReset();
  headersMock.mockRejectedValue(new Error("outside a request scope"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  clearSharedDevtoolsState();
});

describe("the action id of a request entry", () => {
  it.each([
    ["attribute", attribute],
    ["bindRequestToSession", bindRequestToSession],
  ])("comes from the next-action header read by %s", async (_name, read) => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { "next-action": ACTION_ID });

    await read();
    endHandleRequest(tracer, render, RENDER_END);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].data).toEqual({
      method: "POST",
      path: "/en/users",
      route: "/[locale]/users",
      status: 200,
      type: "action",
      actionId: "407f3a9c0e5b1d2c4f60a8e7d9b3c5f1a2e4d6b8c0",
    });
  });

  it("is there together with the session of the same headers", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, {
      "next-action": ACTION_ID,
      cookie: `gato_devtools=${sessionId}`,
    });

    await bindRequestToSession();
    endHandleRequest(tracer, render, RENDER_END);

    expect(await requestEntries(sessionId, false)).toMatchObject([
      { session: sessionId, data: { type: "action", actionId: ACTION_ID } },
    ]);
  });

  it("makes the type action when Next names the span RSC POST", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { "next-action": ACTION_ID });

    await attribute();
    endHandleRequest(tracer, render, { ...RENDER_END, rsc: true });

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ method: "POST", type: "action", actionId: ACTION_ID }]);
  });

  it("is on a request the proxy does not handle", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const span = startHandleRequest(tracer, {
      target: "/users",
      at: 0,
      method: "POST",
    });
    actAsRequest(span.spanContext().traceId, { "next-action": ACTION_ID });

    await attribute();
    endHandleRequest(tracer, span, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "action", actionId: ACTION_ID }]);
  });

  it("stays after a later read of the same request without the header", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { "next-action": ACTION_ID });
    await attribute();
    actAsRequest(traceId, {});

    await attribute();
    endHandleRequest(tracer, render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "action", actionId: ACTION_ID }]);
  });

  it("is null and the type is page when the request has no next-action header", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { accept: "text/html" });

    await attribute();
    await bindRequestToSession();
    endHandleRequest(tracer, render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "page", actionId: null }]);
  });

  it.each([
    ["one character", "a"],
    ["both letter cases and digits", "Zz09"],
    ["128 characters", "a".repeat(128)],
  ])("accepts %s", async (_label, actionId) => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { "next-action": actionId });

    await attribute();
    endHandleRequest(tracer, render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "action", actionId }]);
  });

  it.each([
    ["129 characters", "a".repeat(129)],
    ["nothing", ""],
    ["a dash", "4003-abc"],
    ["a space", "4003 abc"],
    ["markup", "<b>4003</b>"],
    ["a slash at the end", "4003abc/"],
    ["a slash at the start", "/4003abc"],
    ["a letter outside ASCII", "4003ab\u00e9"],
  ])("ignores a header with %s", async (_label, value) => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    actAsRequest(traceId, { "next-action": value });

    await attribute();
    await bindRequestToSession();
    endHandleRequest(tracer, render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "page", actionId: null }]);
  });

  it("goes only to the request whose headers carried it", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const action = startAction(tracer);
    const other = startAction(tracer);
    actAsRequest(action.traceId, { "next-action": ACTION_ID });
    await attribute();

    endHandleRequest(tracer, other.render, RENDER_END);
    endHandleRequest(tracer, action.render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([
      { type: "page", actionId: null },
      { type: "action", actionId: ACTION_ID },
    ]);
  });

  it("goes to no request when the request id is unknown", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render } = startAction(tracer);
    actAsRequest(null, { "next-action": ACTION_ID });

    await attribute();
    await bindRequestToSession();
    endHandleRequest(tracer, render, RENDER_END);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "page", actionId: null }]);
  });

  it("is remembered for 200 requests and dropped for the oldest at 201", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const spans = Array.from({ length: 201 }, (_unused, index) =>
      startHandleRequest(tracer, {
        target: `/p${index}`,
        at: index,
        method: "POST",
      }),
    );
    for (const [index, span] of spans.entries()) {
      actAsRequest(span.spanContext().traceId, { "next-action": `a${index}` });
      await attribute();
    }

    for (const index of [0, 1, 200]) {
      endHandleRequest(tracer, spans[index], {
        ...RENDER_END,
        from: 300,
        to: 400,
      });
    }

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([
      { path: "/p0", actionId: null },
      { path: "/p1", type: "action", actionId: "a1" },
      { path: "/p200", type: "action", actionId: "a200" },
    ]);
  });
});

describe("the store of action ids", () => {
  const JSON_ANSWER = {
    route: "/api/report",
    status: 200,
    from: 0,
    to: 40,
    method: "POST",
    renders: false,
  };

  function startPost(
    tracer: ReturnType<typeof setupTelemetry>["tracer"],
    target: string,
    remoteParent?: typeof UNKNOWN_REMOTE_PARENT,
  ) {
    return startHandleRequest(tracer, {
      target,
      at: 0,
      method: "POST",
      remoteParent,
    });
  }

  it("is held on globalThis, so another copy of the module fills the same one", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const { render, traceId } = startAction(tracer);
    vi.resetModules();
    const otherCopy = await import("../attribution");
    otherCopy.setRequestIdResolver(() => traceId);
    headersMock.mockResolvedValue(new Headers({ "next-action": ACTION_ID }));

    await otherCopy.attribute();
    const store = Reflect.get(
      globalThis,
      Symbol.for("gatojs.devtools.requestActions"),
    );
    endHandleRequest(tracer, render, RENDER_END);

    expect(otherCopy.attribute).not.toBe(attribute);
    expect(store).toBeDefined();
    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ type: "action", actionId: ACTION_ID }]);
  });

  it.each([
    ["before", ACTION_ID],
    ["after", null],
  ])(
    "gives the next request of the same trace nothing that was read %s the end of this one",
    async (moment, firstActionId) => {
      const { sessionId, tracer } = setupTelemetry();
      const first = startPost(tracer, "/api/first", UNKNOWN_REMOTE_PARENT);
      actAsRequest(first.spanContext().traceId, { "next-action": ACTION_ID });
      if (moment === "before") {
        await attribute();
      }
      endHandleRequest(tracer, first, JSON_ANSWER);
      if (moment === "after") {
        await attribute();
      }

      const next = startPost(tracer, "/api/next", UNKNOWN_REMOTE_PARENT);
      endHandleRequest(tracer, next, JSON_ANSWER);

      expect(
        (await requestEntries(sessionId)).map((entry) => entry.data),
      ).toMatchObject([
        { path: "/api/first", actionId: firstActionId },
        { path: "/api/next", type: "route-handler", actionId: null },
      ]);
    },
  );

  it("keeps the id of an open request while 200 other actions finish", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const open = startPost(tracer, "/api/open");
    actAsRequest(open.spanContext().traceId, { "next-action": ACTION_ID });
    await attribute();

    for (let index = 0; index < 200; index += 1) {
      const other = startPost(tracer, `/api/p${index}`);
      actAsRequest(other.spanContext().traceId, {
        "next-action": `a${index}`,
      });
      await attribute();
      endHandleRequest(tracer, other, JSON_ANSWER);
    }
    endHandleRequest(tracer, open, JSON_ANSWER);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(201);
    expect(entries[200].data).toMatchObject({
      path: "/api/open",
      type: "action",
      actionId: ACTION_ID,
    });
  });
});
