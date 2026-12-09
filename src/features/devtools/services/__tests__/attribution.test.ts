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

describe("attribute cookie parsing", () => {
  it("tolerates whitespace around the cookie pair", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `a=1;   gato_devtools=${session}  ; b=2` }),
    );

    expect((await attribute()).session).toBe(session);
  });

  it("finds the cookie after another cookie whose value contains an equals sign", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `x=a=b; gato_devtools=${session}` }),
    );

    expect((await attribute()).session).toBe(session);
  });

  it("does not accept a value that continues past the session id with an equals sign", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${session}=extra` }),
    );

    expect((await attribute()).session).toBeNull();
  });

  it("gives no session when there is no cookie header at all", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(requestHeaders({ "next-url": "/x" }));

    expect((await attribute()).session).toBeNull();
  });

  it("ignores a cookie whose name only starts with gato_devtools", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools_x=${session}` }),
    );

    expect((await attribute()).session).toBeNull();
  });

  it("ignores a cookie whose name only ends with gato_devtools", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `xgato_devtools=${session}` }),
    );

    expect((await attribute()).session).toBeNull();
  });

  it("gives a null page for an empty referer", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(requestHeaders({ referer: "" }));

    expect((await attribute()).page).toBeNull();
  });

  it("gives a null page for a referer that is not a URL", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(requestHeaders({ referer: "not a url" }));

    expect((await attribute()).page).toBeNull();
  });

  it("uses the referer path when next-url is empty", async () => {
    const { attribute } = await load();
    headersMock.mockResolvedValue(
      requestHeaders({
        "next-url": "",
        referer: "http://localhost:3000/billing",
      }),
    );

    expect((await attribute()).page).toBe("/billing");
  });
});

describe("request id resolver", () => {
  it("is reported by attribute once set", async () => {
    const { attribute } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    setRequestIdResolver(() => "req-5");
    headersMock.mockResolvedValue(requestHeaders({}));

    expect((await attribute()).requestId).toBe("req-5");
  });

  it("binds the current request to the cookie's open session", async () => {
    const { bindRequestToSession, collector } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    const session = collector.openSession();
    setRequestIdResolver(() => "req-1");
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${session}` }),
    );

    await bindRequestToSession();

    expect(collector.sessionOfRequest("req-1")).toBe(session);
  });

  it("binds nothing when the resolver has no request id", async () => {
    const { bindRequestToSession, collector } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    const session = collector.openSession();
    setRequestIdResolver(() => null);
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${session}` }),
    );

    await bindRequestToSession();

    expect(collector.sessionOfRequest("req-1")).toBeNull();
    expect(collector.sessionOfRequest(null)).toBeNull();
  });

  it("binds nothing without the cookie", async () => {
    const { bindRequestToSession, collector } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    collector.openSession();
    setRequestIdResolver(() => "req-2");
    headersMock.mockResolvedValue(requestHeaders({}));

    await bindRequestToSession();

    expect(collector.sessionOfRequest("req-2")).toBeNull();
  });

  it("binds nothing for a cookie that is not an open session", async () => {
    const { bindRequestToSession, collector } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    collector.openSession();
    setRequestIdResolver(() => "req-3");
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: `gato_devtools=${"9".repeat(32)}` }),
    );

    await bindRequestToSession();

    expect(collector.sessionOfRequest("req-3")).toBeNull();
  });

  it("binds nothing outside a request scope", async () => {
    const { bindRequestToSession, collector } = await load();
    const { setRequestIdResolver } = await import("../attribution");
    collector.openSession();
    setRequestIdResolver(() => "req-4");
    headersMock.mockImplementation(() => {
      throw new Error("outside a request scope");
    });

    await bindRequestToSession();

    expect(collector.sessionOfRequest("req-4")).toBeNull();
  });

  it("exports the cookie name", async () => {
    const { DEVTOOLS_COOKIE } = await import("../attribution");

    expect(DEVTOOLS_COOKIE).toBe("gato_devtools");
  });
});

describe("attribute cookie parts without a pair", () => {
  it("gives no session for a gato_devtools part without an equals sign", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(requestHeaders({ cookie: "gato_devtools" }));

    expect((await attribute()).session).toBeNull();
  });

  it("gives no session for a header whose parts have no separator at all", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({ cookie: "alpha; beta; gato_devtools" }),
    );

    expect((await attribute()).session).toBeNull();
  });

  it("still finds the session after parts without a separator", async () => {
    const { attribute, collector } = await load();
    const session = collector.openSession();
    headersMock.mockResolvedValue(
      requestHeaders({
        cookie: `alpha; gato_devtools; gato_devtools=${session}`,
      }),
    );

    expect((await attribute()).session).toBe(session);
  });

  it("gives no session for an empty gato_devtools value", async () => {
    const { attribute, collector } = await load();
    collector.openSession();
    headersMock.mockResolvedValue(requestHeaders({ cookie: "gato_devtools=" }));

    expect((await attribute()).session).toBeNull();
  });
});
