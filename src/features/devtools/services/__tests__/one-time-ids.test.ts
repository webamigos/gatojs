// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { setRequestIdResolver } from "../attribution";
import { createCollector } from "../collector";
import { ensureSinkInstalled } from "../instance";
import { createSink } from "../sink";
import { createClock, createHexRandom } from "./collector-helpers";
import {
  clearSharedDevtoolsState,
  endHandleRequest,
  recordedEntries,
  requestEntries,
  runProxy,
  setupTelemetry,
  startRender,
} from "./next-spans";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const ADDRESSES = [
  ["/en/accept-invitation/abc_def", "/en/accept-invitation/[REDACTED]"],
  ["/accept-invitation/abc_def", "/accept-invitation/[REDACTED]"],
  ["/api/auth/reset-password/abc_def", "/api/auth/reset-password/[REDACTED]"],
  [
    "/api/auth/reset-password/abc_def?callbackURL=x",
    "/api/auth/reset-password/[REDACTED]",
  ],
  ["/EN/ACCEPT-INVITATION/abc_def", "/EN/ACCEPT-INVITATION/[REDACTED]"],
] as const;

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

describe("a one-time id in the address of a request entry", () => {
  it.each(ADDRESSES)(
    "%s is stored as %s in the path and the page",
    async (address, stored) => {
      const { sessionId, tracer } = setupTelemetry();

      tracer.startSpan("GET", { attributes: { "http.target": address } }).end();

      const entries = await requestEntries(sessionId);
      expect(entries).toHaveLength(1);
      expect(entries[0].page).toBe(stored);
      expect(entries[0].data).toMatchObject({ path: stored });
      expect(JSON.stringify(entries)).not.toContain("abc_def");
    },
  );

  it("is masked for a page that passes the proxy, and the route keeps its pattern", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const target = "/en/accept-invitation/abc_def";

    const proxy = runProxy(tracer, { target, from: 0, to: 6 });
    const render = startRender(tracer, proxy, { target, at: 10 });
    endHandleRequest(tracer, render, {
      route: "/[locale]/accept-invitation/[id]",
      status: 200,
      from: 10,
      to: 50,
    });

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].page).toBe("/en/accept-invitation/[REDACTED]");
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/en/accept-invitation/[REDACTED]",
      route: "/[locale]/accept-invitation/[id]",
      status: 200,
      type: "page",
      actionId: null,
    });
  });

  it("is masked for a request the proxy answers itself", async () => {
    const { sessionId, tracer } = setupTelemetry();

    runProxy(tracer, {
      target: "/pl/accept-invitation/abc_def",
      from: 0,
      to: 5,
    });
    await vi.advanceTimersByTimeAsync(10_000);

    const entries = await requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].page).toBe("/pl/accept-invitation/[REDACTED]");
    expect(entries[0].data).toMatchObject({
      path: "/pl/accept-invitation/[REDACTED]",
    });
  });

  it("is masked in the page of a query recorded during the render", async () => {
    const { collector, sessionId, tracer } = setupTelemetry();
    ensureSinkInstalled();
    const target = "/en/accept-invitation/abc_def";
    const proxy = runProxy(tracer, { target, from: 0, to: 6 });
    startRender(tracer, proxy, { target, at: 10 });
    const { traceId } = proxy.spanContext();
    setRequestIdResolver(() => traceId);
    collector.bindRequest(traceId, sessionId);

    devtoolsProbe.record("query", () => ({
      sql: "select 1",
      durationMs: 3,
      target: null,
    }));

    expect(await recordedEntries(sessionId, false)).toMatchObject([
      { kind: "query", page: "/en/accept-invitation/[REDACTED]" },
    ]);
  });
});

describe("the page and the data of an entry the sink stores", () => {
  async function stored(kind: string, page: string | null, data: unknown) {
    const collector = createCollector({
      now: createClock().now,
      random: createHexRandom(),
    });
    const session = collector.openSession();
    createSink(collector, {
      secretValues: () => new Map(),
      attribute: async () => ({ session, page, requestId: null }),
      sqlParams: () => true,
      onUnknownKind: () => undefined,
    }).record(kind, data);
    await collector.settled();
    return collector.entriesFor(session, {
      since: 0,
      limit: 10,
      loopback: false,
    }).entries;
  }

  it.each([
    "command",
    "event",
    "context",
    "permission",
    "query",
    "tenant-scope",
    "request",
    "log",
    "slot",
    "override",
  ])("have no one-time id for the kind %s", async (kind) => {
    const entries = await stored(kind, "/en/accept-invitation/abc_def", {
      url: "/api/auth/reset-password/tok123?callbackURL=x",
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind,
      page: "/en/accept-invitation/[REDACTED]",
      data: { url: "/api/auth/reset-password/[REDACTED]?callbackURL=x" },
    });
  });

  it("have none in the parameters of a query and the message of a log", async () => {
    const [query] = await stored("query", null, {
      sql: "select 1",
      params: ["/en/accept-invitation/abc_def"],
    });
    const [log] = await stored("log", null, {
      message: "GET /accept-invitation/abc_def failed",
    });

    expect(query.data).toEqual({
      sql: "select 1",
      params: ["/en/accept-invitation/[REDACTED]"],
    });
    expect(log.data).toEqual({
      message: "GET /accept-invitation/[REDACTED] failed",
    });
  });

  it.each([null, "/en/users", "/[locale]/accept-invitation/[id]"])(
    "keep the page %s",
    async (page) => {
      const [entry] = await stored("command", page, { name: "users.list" });

      expect(entry.page).toBe(page);
    },
  );
});
