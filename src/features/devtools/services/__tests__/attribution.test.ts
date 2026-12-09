// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

function requestHeaders(values: Record<string, string>): Headers {
  return new Headers(values);
}

async function load() {
  const { attribute, bindRequestToSession } = await import("../attribution");
  const { getCollector } = await import("../instance");
  return { attribute, bindRequestToSession, collector: getCollector() };
}

beforeEach(() => {
  vi.resetModules();
  headersMock.mockReset();
});

afterEach(async () => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  const { removeDevtoolsSink } = await import("@/shared/lib/devtools/probe");
  removeDevtoolsSink();
});

describe("attribute", () => {
  it("reads the session from the gato_devtools cookie when that session is open", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({
        cookie: `theme=dark; gato_devtools=${session}; other=1`,
      }),
    );

    const result = await attribute();

    expect(result.session).toBe(session);
  });

  it("gives no session for a cookie id that is not an open session", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${"a".repeat(32)}` }),
    );

    const result = await attribute();

    expect(result.session).toBeNull();
  });

  it("gives no session without the cookie", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(requestHeaders({ cookie: "theme=dark" }));

    const result = await attribute();

    expect(result.session).toBeNull();
  });

  it("takes the page from the next-url header", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(
      requestHeaders({
        "next-url": "/admin/users",
        referer: "http://localhost:3000/other",
      }),
    );

    const result = await attribute();

    expect(result.page).toBe("/admin/users");
  });

  it("falls back to the path of the referer without host or query", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(
      requestHeaders({ referer: "http://localhost:3000/orders/42?tab=1#top" }),
    );

    const result = await attribute();

    expect(result.page).toBe("/orders/42");
  });

  it("gives a null page when neither header is present", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(requestHeaders({}));

    const result = await attribute();

    expect(result.page).toBeNull();
  });

  it("gives a null request id until a resolver is wired in", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(requestHeaders({}));

    const result = await attribute();

    expect(result.requestId).toBeNull();
  });

  it("gives all nulls outside a request scope instead of throwing", async () => {
    const { attribute } = await load();
    headersMock.mockImplementation(() => {
      throw new Error("headers was called outside a request scope");
    });

    await expect(attribute()).resolves.toEqual({
      session: null,
      page: null,
      requestId: null,
    });
  });

  it("gives all nulls when headers() rejects", async () => {
    const { attribute } = await load();
    headersMock.mockRejectedValue(new Error("no request"));

    await expect(attribute()).resolves.toEqual({
      session: null,
      page: null,
      requestId: null,
    });
  });
});

describe("bindRequestToSession", () => {
  it("is a no-op outside a request scope", async () => {
    const { bindRequestToSession } = await load();
    headersMock.mockImplementation(() => {
      throw new Error("headers was called outside a request scope");
    });

    await expect(bindRequestToSession()).resolves.toBeUndefined();
  });

  it("is a no-op without the cookie", async () => {
    const { bindRequestToSession } = await load();
    headersMock.mockResolvedValue(requestHeaders({}));

    await expect(bindRequestToSession()).resolves.toBeUndefined();
  });

  it("is a no-op for a cookie that is not an open session", async () => {
    const { bindRequestToSession } = await load();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${"b".repeat(32)}` }),
    );

    await expect(bindRequestToSession()).resolves.toBeUndefined();
  });
});
