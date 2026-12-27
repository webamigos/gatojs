// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { setRequestIdResolver } from "../attribution";
import { ensureSinkInstalled } from "../instance";
import { pageOfRequest } from "../request-pages";
import { PROXY_ONLY_GRACE_MS } from "../telemetry";
import {
  UNKNOWN_REMOTE_PARENT,
  clearSharedDevtoolsState,
  endHandleRequest,
  recordedEntries,
  requestEntries,
  runProxy,
  setupTelemetry,
  startHandleRequest,
  startRender,
} from "./next-spans";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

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

describe("a page request that passes the proxy", () => {
  it("is one entry with the 404 and the route of the render of an unknown page", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/en/nope", from: 856, to: 862 });
    const render = startRender(tracer, proxy, { target: "/en/nope", at: 866 });
    endHandleRequest(tracer, render, {
      route: "/_not-found",
      status: 404,
      from: 866,
      to: 1340,
    });
    await vi.advanceTimersByTimeAsync(60_000);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      requestId: proxy.spanContext().traceId,
      page: "/en/nope",
      durationMs: 484,
    });
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/en/nope",
      route: "/_not-found",
      status: 404,
      type: "page",
      actionId: null,
    });
  });

  it("is one entry with the 307 of a page that redirects a signed-out visitor", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, {
      target: "/en/users",
      from: 1356,
      to: 1362,
    });
    const render = startRender(tracer, proxy, {
      target: "/en/users",
      at: 2604,
    });
    endHandleRequest(tracer, render, {
      route: "/[locale]/users",
      status: 307,
      from: 2604,
      to: 3805,
    });

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].durationMs).toBe(2449);
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/en/users",
      route: "/[locale]/users",
      status: 307,
      type: "page",
      actionId: null,
    });
  });

  it("lasts from the start of the proxy to the end of the render, the wait for the compiler included", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, {
      target: "/en/sign-in",
      from: 618,
      to: 883,
    });
    const render = startRender(tracer, proxy, {
      target: "/en/sign-in",
      at: 5256,
    });
    endHandleRequest(tracer, render, {
      route: "/[locale]/sign-in",
      status: 200,
      from: 5256,
      to: 6843,
    });

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.durationMs),
    ).toEqual([6225]);
  });

  it("is one entry of type rsc with the status of the render for a client navigation", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, {
      target: "/en/sign-in",
      from: 28,
      to: 41,
      rsc: true,
    });
    const render = startRender(tracer, proxy, {
      target: "/en/sign-in",
      at: 327,
    });
    endHandleRequest(tracer, render, {
      route: "/[locale]/sign-in",
      status: 307,
      from: 327,
      to: 346,
      rsc: true,
      renders: false,
    });
    await vi.advanceTimersByTimeAsync(60_000);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].durationMs).toBe(318);
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/en/sign-in",
      route: "/[locale]/sign-in",
      status: 307,
      type: "rsc",
      actionId: null,
    });
  });

  it("is not recorded between the end of the proxy and the end of the render", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    const afterProxy = await requestEntries(sessionId);
    startRender(tracer, proxy, { target: "/en/users", at: 10 });
    const duringRender = await requestEntries(sessionId);

    expect(afterProxy).toEqual([]);
    expect(duringRender).toEqual([]);
  });
});

describe("a request the proxy answers itself", () => {
  it("waits ten seconds for a render", () => {
    expect(PROXY_ONLY_GRACE_MS).toBe(10_000);
  });

  it("is one entry without a status and a route once the wait is over", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, {
      target: "/pl/sign-in",
      from: 920,
      to: 925,
    });
    await vi.advanceTimersByTimeAsync(9_999);
    const justBefore = await requestEntries(sessionId);
    await vi.advanceTimersByTimeAsync(1);
    const entries = await requestEntries(sessionId);

    expect(justBefore).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      requestId: proxy.spanContext().traceId,
      page: "/pl/sign-in",
      durationMs: 5,
    });
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/pl/sign-in",
      route: null,
      status: null,
      type: "other",
      actionId: null,
    });
  });

  it("is recorded only once however long the server runs on", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runProxy(tracer, { target: "/pl/sign-in", from: 920, to: 925 });
    await vi.advanceTimersByTimeAsync(120_000);

    expect(await requestEntries(sessionId)).toHaveLength(1);
  });

  it("does not keep the process alive while it waits", async () => {
    vi.useRealTimers();
    const activeTimeouts = () =>
      process
        .getActiveResourcesInfo()
        .filter((resource) => resource === "Timeout").length;
    const { sessionId, processor, tracer } = setupTelemetry();
    const before = activeTimeouts();

    runProxy(tracer, { target: "/pl/sign-in", from: 920, to: 925 });
    const during = activeTimeouts();
    const entries = await requestEntries(sessionId);
    await processor.shutdown();

    expect(during).toBe(before);
    expect(entries).toEqual([]);
  });

  it.each(["forceFlush", "shutdown"] as const)(
    "leaves no timer after %s",
    async (method) => {
      const { processor, tracer } = setupTelemetry();
      const idleTimers = vi.getTimerCount();
      runProxy(tracer, { target: "/pl/sign-in", from: 0, to: 5 });
      runProxy(tracer, { target: "/pl/users", from: 10, to: 15 });
      expect(vi.getTimerCount()).toBeGreaterThan(idleTimers);

      await expect(processor[method]()).resolves.toBeUndefined();

      expect(vi.getTimerCount()).toBe(idleTimers);
    },
  );
});

describe("a render that starts near the end of the wait", () => {
  it("cancels the wait at its start and gives the only entry at its end", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    await vi.advanceTimersByTimeAsync(9_000);
    const render = startRender(tracer, proxy, {
      target: "/en/users",
      at: 9_006,
    });
    await vi.advanceTimersByTimeAsync(6_000);
    const duringRender = await requestEntries(sessionId);
    endHandleRequest(tracer, render, {
      route: "/[locale]/users",
      status: 200,
      from: 9_006,
      to: 15_006,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    const entries = await requestEntries(sessionId);

    expect(duringRender).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0].durationMs).toBe(15_006);
    expect(entries[0].data).toMatchObject({
      status: 200,
      route: "/[locale]/users",
      type: "page",
    });
  });
});

describe("a request the proxy does not handle", () => {
  it("is recorded at its end at once", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const span = startHandleRequest(tracer, { target: "/api/health", at: 817 });
    endHandleRequest(tracer, span, {
      route: "/_not-found",
      status: 404,
      from: 817,
      to: 909,
    });

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ page: "/api/health", durationMs: 92 });
    expect(entries[0].data).toMatchObject({
      path: "/api/health",
      route: "/_not-found",
      status: 404,
    });
  });
});

describe("a request with an incoming traceparent header", () => {
  it("is one entry with the facts of the render when it passes the proxy", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const proxy = runProxy(tracer, {
      target: "/en/sign-in",
      from: 381,
      to: 391,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    const render = startRender(tracer, proxy, {
      target: "/en/sign-in",
      at: 397,
    });
    endHandleRequest(tracer, render, {
      route: "/[locale]/sign-in",
      status: 200,
      from: 397,
      to: 544,
    });
    await vi.advanceTimersByTimeAsync(60_000);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      requestId: "11111111111111111111111111111111",
      page: "/en/sign-in",
      durationMs: 163,
    });
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/en/sign-in",
      route: "/[locale]/sign-in",
      status: 200,
      type: "page",
      actionId: null,
    });
  });

  it("is one entry after the wait when the proxy answers it", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runProxy(tracer, {
      target: "/pl/sign-in",
      from: 0,
      to: 5,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([{ path: "/pl/sign-in", status: null, type: "other" }]);
  });

  it("is one entry when the proxy does not handle it", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const span = startHandleRequest(tracer, {
      target: "/api/health",
      at: 0,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    endHandleRequest(tracer, span, {
      route: "/api/health",
      status: 200,
      from: 0,
      to: 7,
      renders: false,
    });

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ page: "/api/health", durationMs: 7 });
    expect(entries[0].data).toMatchObject({
      path: "/api/health",
      route: "/api/health",
      status: 200,
    });
  });

  it("is one entry each for two requests that send the same header one after the other", async () => {
    const { sessionId, tracer } = setupTelemetry();

    for (const [target, route, status] of [
      ["/en/users", "/[locale]/users", 200],
      ["/en/nope", "/_not-found", 404],
    ] as const) {
      const proxy = runProxy(tracer, {
        target,
        from: 0,
        to: 6,
        remoteParent: UNKNOWN_REMOTE_PARENT,
      });
      const render = startRender(tracer, proxy, { target, at: 10 });
      endHandleRequest(tracer, render, { route, status, from: 10, to: 40 });
    }

    expect(
      (await requestEntries(sessionId)).map((entry) => entry.data),
    ).toMatchObject([
      { path: "/en/users", route: "/[locale]/users", status: 200 },
      { path: "/en/nope", route: "/_not-found", status: 404 },
    ]);
  });

  it("is not recorded when it is the console's own request", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const span = startHandleRequest(tracer, {
      target: "/api/gato/devtools/entries?since=0",
      at: 0,
      remoteParent: UNKNOWN_REMOTE_PARENT,
    });
    endHandleRequest(tracer, span, {
      route: "/api/gato/devtools/[...path]",
      status: 200,
      from: 0,
      to: 7,
      renders: false,
    });

    expect(await requestEntries(sessionId)).toEqual([]);
  });
});

describe("requests in flight at the same time", () => {
  it("keep their own path, page, status, route and duration", async () => {
    const { sessionId, tracer } = setupTelemetry();

    const users = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    const nope = runProxy(tracer, { target: "/en/nope", from: 3, to: 9 });
    const nopeRender = startRender(tracer, nope, {
      target: "/en/nope",
      at: 20,
    });
    const usersRender = startRender(tracer, users, {
      target: "/en/users",
      at: 30,
    });
    endHandleRequest(tracer, usersRender, {
      route: "/[locale]/users",
      status: 307,
      from: 30,
      to: 100,
    });
    endHandleRequest(tracer, nopeRender, {
      route: "/_not-found",
      status: 404,
      from: 20,
      to: 203,
    });

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      requestId: users.spanContext().traceId,
      page: "/en/users",
      durationMs: 100,
      data: { path: "/en/users", route: "/[locale]/users", status: 307 },
    });
    expect(entries[1]).toMatchObject({
      requestId: nope.spanContext().traceId,
      page: "/en/nope",
      durationMs: 200,
      data: { path: "/en/nope", route: "/_not-found", status: 404 },
    });
  });

  it("wait 200 at most: the 201st takes the place of the oldest", async () => {
    const { sessionId, tracer } = setupTelemetry();

    for (let index = 0; index <= 200; index += 1) {
      runProxy(tracer, { target: `/p${index}`, from: index, to: index + 5 });
    }
    await vi.advanceTimersByTimeAsync(10_000);

    const paths = (await requestEntries(sessionId)).map(
      (entry) => (entry.data as { path: string }).path,
    );
    expect(paths).toHaveLength(200);
    expect(paths).not.toContain("/p0");
    expect(paths).toContain("/p1");
    expect(paths).toContain("/p200");
  });

  it("all get an entry while 200 of them wait", async () => {
    const { sessionId, tracer } = setupTelemetry();

    for (let index = 0; index < 200; index += 1) {
      runProxy(tracer, { target: `/p${index}`, from: index, to: index + 5 });
    }
    const whileWaiting = await requestEntries(sessionId);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(whileWaiting).toEqual([]);
    expect(await requestEntries(sessionId)).toHaveLength(200);
  });
});

describe("the page of a proxied request", () => {
  it("is known from the start of the proxy to the end of the render", () => {
    const { tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    const { traceId } = proxy.spanContext();
    const afterProxy = pageOfRequest(traceId);
    const render = startRender(tracer, proxy, { target: "/en/users", at: 10 });
    const duringRender = pageOfRequest(traceId);
    endHandleRequest(tracer, render, {
      route: "/[locale]/users",
      status: 200,
      from: 10,
      to: 50,
    });

    expect(afterProxy).toBe("/en/users");
    expect(duringRender).toBe("/en/users");
    expect(pageOfRequest(traceId)).toBeNull();
  });

  it("stays the address the browser asked for when the render gets a rewritten one", () => {
    const { tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/users", from: 0, to: 6 });
    startRender(tracer, proxy, { target: "/en/users", at: 10 });

    expect(pageOfRequest(proxy.spanContext().traceId)).toBe("/users");
  });

  it("is forgotten once the entry of a request the proxy answered is recorded", async () => {
    const { tracer } = setupTelemetry();

    const proxy = runProxy(tracer, { target: "/pl/sign-in", from: 0, to: 5 });
    const { traceId } = proxy.spanContext();
    await vi.advanceTimersByTimeAsync(9_999);
    const whileWaiting = pageOfRequest(traceId);
    await vi.advanceTimersByTimeAsync(1);

    expect(whileWaiting).toBe("/pl/sign-in");
    expect(pageOfRequest(traceId)).toBeNull();
  });

  it("is on a query recorded during the render", async () => {
    const { collector, sessionId, tracer } = setupTelemetry();
    ensureSinkInstalled();
    const proxy = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    const { traceId } = proxy.spanContext();
    startRender(tracer, proxy, { target: "/en/users", at: 10 });
    setRequestIdResolver(() => traceId);
    collector.bindRequest(traceId, sessionId);

    devtoolsProbe.record("query", () => ({
      sql: "select 1",
      durationMs: 3,
      target: null,
    }));

    expect(await recordedEntries(sessionId, false)).toMatchObject([
      { kind: "query", page: "/en/users", requestId: traceId },
    ]);
  });
});

describe("the browser session of a proxied request", () => {
  it("is the one bound during the render, and no other session sees the entry", async () => {
    const { collector, sessionId, tracer } = setupTelemetry();
    const otherSessionId = collector.openSession();

    const proxy = runProxy(tracer, { target: "/en/users", from: 0, to: 6 });
    const render = startRender(tracer, proxy, { target: "/en/users", at: 10 });
    collector.bindRequest(proxy.spanContext().traceId, sessionId);
    endHandleRequest(tracer, render, {
      route: "/[locale]/users",
      status: 200,
      from: 10,
      to: 50,
    });

    const entries = await requestEntries(sessionId, false);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      session: sessionId,
      page: "/en/users",
      data: { status: 200 },
    });
    expect(await requestEntries(otherSessionId, false)).toEqual([]);
  });
});
