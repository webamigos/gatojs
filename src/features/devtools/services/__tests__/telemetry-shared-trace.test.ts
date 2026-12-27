// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { pageOfRequest } from "../request-pages";
import {
  UNKNOWN_REMOTE_PARENT,
  clearSharedDevtoolsState,
  endHandleRequest,
  endProxy,
  requestEntries,
  runProxy,
  runSpan,
  setupTelemetry,
  startHandleRequest,
  startProxy,
  startRender,
} from "./next-spans";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const USERS = "/en/users";
const USERS_RENDER = {
  route: "/[locale]/users",
  status: 307,
  from: 60,
  to: 100,
};

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  clearSharedDevtoolsState();
});

describe("requests that send the same traceparent header", () => {
  it("are three entries, each with its own facts, when the first waits for a render", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const idleTimers = vi.getTimerCount();

    runProxy(tracer, {
      target: "/pl/sign-in",
      from: 0,
      to: 5,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    const health = startHandleRequest(tracer, {
      target: "/api/health",
      at: 20,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    const atStartOfSecond = await requestEntries(sessionId);
    endHandleRequest(tracer, health, {
      route: "/api/health",
      status: 503,
      from: 20,
      to: 30,
      renders: false,
    });
    const users = runProxy(tracer, {
      target: USERS,
      from: 50,
      to: 56,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    const render = startRender(tracer, users, { target: USERS, at: 60 });
    endHandleRequest(tracer, render, USERS_RENDER);
    const timersAtEnd = vi.getTimerCount();
    await vi.advanceTimersByTimeAsync(60_000);

    const entries = await requestEntries(sessionId);
    expect(atStartOfSecond).toHaveLength(1);
    expect(timersAtEnd).toBe(idleTimers);
    expect(
      entries.map(({ page, durationMs, data }) => ({ page, durationMs, data })),
    ).toEqual([
      {
        page: "/pl/sign-in",
        durationMs: 5,
        data: {
          method: "GET",
          path: "/pl/sign-in",
          route: null,
          status: null,
          type: "other",
          actionId: null,
        },
      },
      {
        page: "/api/health",
        durationMs: 10,
        data: {
          method: "GET",
          path: "/api/health",
          route: "/api/health",
          status: 503,
          type: "route-handler",
          actionId: null,
        },
      },
      {
        page: "/en/users",
        durationMs: 50,
        data: {
          method: "GET",
          path: "/en/users",
          route: "/[locale]/users",
          status: 307,
          type: "page",
          actionId: null,
        },
      },
    ]);
  });

  it("each wait on their own when the proxy answers both", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runProxy(tracer, {
      target: "/pl/sign-in",
      from: 0,
      to: 5,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    await vi.advanceTimersByTimeAsync(9_000);
    const second = runProxy(tracer, {
      target: "/pl/users",
      from: 9_005,
      to: 9_012,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    await vi.advanceTimersByTimeAsync(9_999);
    const pathsWhileWaiting = await requestEntries(sessionId);
    const page = pageOfRequest(second.spanContext().traceId);
    await vi.advanceTimersByTimeAsync(1);

    expect(pathsWhileWaiting.map((entry) => entry.data)).toMatchObject([
      { path: "/pl/sign-in", status: null },
    ]);
    expect(page).toBe("/pl/users");
    expect(await requestEntries(sessionId)).toMatchObject([
      { durationMs: 5, data: { path: "/pl/sign-in", status: null } },
      { durationMs: 7, data: { path: "/pl/users", status: null } },
    ]);
  });
});

describe("two renders under one proxy span", () => {
  it.each([
    ["first", [0, 1]],
    ["last", [1, 0]],
  ] as const)(
    "are one entry with the facts of the one that starts first, when that one ends %s",
    async (_label, order) => {
      const { sessionId, tracer } = setupTelemetry();
      const proxy = runProxy(tracer, { target: USERS, from: 0, to: 6 });
      const renders = [
        startRender(tracer, proxy, { target: USERS, at: 60 }),
        startRender(tracer, proxy, { target: USERS, at: 61 }),
      ];
      const answers = [
        { ...USERS_RENDER, renders: false },
        { route: "/late", status: 200, from: 61, to: 90, renders: false },
      ];

      for (const index of order) {
        endHandleRequest(tracer, renders[index], answers[index]);
      }
      await vi.advanceTimersByTimeAsync(60_000);

      expect(await requestEntries(sessionId)).toMatchObject([
        {
          durationMs: 100,
          data: { path: "/en/users", route: "/[locale]/users", status: 307 },
        },
      ]);
    },
  );

  it("are one entry when the second starts after the end of the first", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const proxy = runProxy(tracer, { target: USERS, from: 0, to: 6 });
    const first = startRender(tracer, proxy, { target: USERS, at: 60 });
    endHandleRequest(tracer, first, USERS_RENDER);

    const second = startRender(tracer, proxy, { target: USERS, at: 110 });
    endHandleRequest(tracer, second, {
      route: "/late",
      status: 200,
      from: 110,
      to: 150,
    });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ route: "/[locale]/users", status: 307 }]);
  });
});

describe("a span that is not a browser request", () => {
  it.each(["Instrumentation.loadModule", "Instrumentation.register"])(
    "of type %s without a parent makes no entry",
    async (type) => {
      const { sessionId, tracer } = setupTelemetry();

      expect(() =>
        runSpan(tracer, {
          name: "register instrumentation",
          type,
          from: 0,
          to: 9,
        }),
      ).not.toThrow();

      expect(await requestEntries(sessionId)).toEqual([]);
    },
  );

  it("makes no entry for a request span with a local parent nobody saw", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runSpan(tracer, {
      name: "GET",
      type: "BaseServer.handleRequest",
      from: 0,
      to: 9,
      parent: { ...UNKNOWN_REMOTE_PARENT, isRemote: false },
    });

    expect(await requestEntries(sessionId)).toEqual([]);
  });

  it("makes no entry for another type of span with a remote parent", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runSpan(tracer, {
      name: "GET /en/users",
      type: "AppRender.fetch",
      from: 0,
      to: 9,
      parent: UNKNOWN_REMOTE_PARENT,
    });

    expect(await requestEntries(sessionId)).toEqual([]);
  });
});

describe("a route handler that fetches a page of the same app", () => {
  it("is recorded at its end at once with its own status", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const report = startHandleRequest(tracer, { target: "/api/report", at: 0 });
    const outgoing = runSpan(tracer, {
      name: "fetch GET http://localhost:3000/en/users",
      type: "AppRender.fetch",
      from: 2,
      to: 110,
      parent: report.spanContext(),
    });
    const proxy = runProxy(tracer, {
      target: USERS,
      from: 50,
      to: 56,
      remoteParent: outgoing.spanContext(),
    });
    const render = startRender(tracer, proxy, { target: USERS, at: 60 });
    endHandleRequest(tracer, render, { ...USERS_RENDER, renders: false });

    endHandleRequest(tracer, report, {
      route: "/api/report",
      status: 201,
      from: 0,
      to: 120,
      renders: false,
    });

    const entries = await requestEntries(sessionId);
    expect(
      entries.filter(
        (entry) => (entry.data as { path: string }).path === "/api/report",
      ),
    ).toMatchObject([
      {
        page: "/api/report",
        durationMs: 120,
        data: { route: "/api/report", status: 201, type: "route-handler" },
      },
    ]);
  });
});

describe("a render that starts before the proxy span ends", () => {
  it.each([
    ["after", ["proxy", "render"]],
    ["before", ["render", "proxy"]],
  ] as const)(
    "gives exactly one entry when it ends %s the proxy span",
    async (_label, order) => {
      const { sessionId, tracer } = setupTelemetry();
      const proxy = startProxy(tracer, { target: USERS, from: 0, to: 6 });
      const render = startRender(tracer, proxy, { target: USERS, at: 60 });

      for (const step of order) {
        if (step === "proxy") {
          endProxy(proxy, { to: 101 });
        } else {
          endHandleRequest(tracer, render, USERS_RENDER);
        }
      }
      const atEnd = await requestEntries(sessionId);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(atEnd).toMatchObject([
        {
          durationMs: 100,
          data: { path: "/en/users", route: "/[locale]/users", status: 307 },
        },
      ]);
      expect(await requestEntries(sessionId)).toHaveLength(1);
    },
  );
});

describe("a flush of the span processor", () => {
  it("during a render leaves the one entry at the end of the render", async () => {
    const { sessionId, processor, tracer } = setupTelemetry();
    const proxy = runProxy(tracer, { target: USERS, from: 0, to: 6 });
    const render = startRender(tracer, proxy, { target: USERS, at: 60 });

    await processor.forceFlush();
    const afterFlush = await requestEntries(sessionId);
    endHandleRequest(tracer, render, USERS_RENDER);

    expect(afterFlush).toEqual([]);
    expect(await requestEntries(sessionId)).toMatchObject([
      {
        page: "/en/users",
        durationMs: 100,
        data: { path: "/en/users", status: 307 },
      },
    ]);
  });

  it("before a render makes the render count from its own start", async () => {
    const { sessionId, processor, tracer } = setupTelemetry();
    const proxy = runProxy(tracer, { target: USERS, from: 0, to: 6 });

    await processor.forceFlush();
    const render = startRender(tracer, proxy, { target: USERS, at: 60 });
    endHandleRequest(tracer, render, USERS_RENDER);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await requestEntries(sessionId)).toMatchObject([
      {
        page: "/en/users",
        durationMs: 40,
        data: { path: "/en/users", status: 307 },
      },
    ]);
  });

  it("forgets the page of a request that waits for its render", async () => {
    const { processor, tracer } = setupTelemetry();
    const proxy = runProxy(tracer, { target: USERS, from: 0, to: 6 });
    const { traceId } = proxy.spanContext();
    const whileWaiting = pageOfRequest(traceId);

    await processor.forceFlush();

    expect(whileWaiting).toBe("/en/users");
    expect(pageOfRequest(traceId)).toBeNull();
  });
});

describe("an address the proxy rewrites", () => {
  it("is in the entry as the browser asked for it, in the path and the page", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const proxy = runProxy(tracer, { target: "/users", from: 0, to: 6 });
    const render = startRender(tracer, proxy, { target: USERS, at: 60 });
    endHandleRequest(tracer, render, USERS_RENDER);

    expect(await requestEntries(sessionId)).toMatchObject([
      {
        page: "/users",
        data: { path: "/users", route: "/[locale]/users", status: 307 },
      },
    ]);
  });
});
