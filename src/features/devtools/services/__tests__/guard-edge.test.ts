// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsNotFound, guardDevtoolsRequest } from "../guard";
import { getCollector } from "../instance";
import { devtoolsRequest, stubDevelopment } from "./request-helpers";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(1_700_000_000_000));
  stubDevelopment(stubEnv);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

async function passes(request: Request, requireSession = false) {
  const result = await guardDevtoolsRequest(request, { requireSession });
  return result.ok;
}

function withCookieHeader(value: string): Request {
  const request = devtoolsRequest("entries");
  request.headers.set("cookie", value);
  return request;
}

describe("refusal bodies", () => {
  it("answers a refusal with the body Not Found", async () => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { host: "evil.example" }),
      { requireSession: false },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(await result.response.text()).toBe("Not Found");
    }
    expect(await devtoolsNotFound().text()).toBe("Not Found");
  });

  it("answers a missing session with 401 and an empty body", async () => {
    const result = await guardDevtoolsRequest(devtoolsRequest("entries"), {
      requireSession: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(await result.response.text()).toBe("");
    }
  });
});

describe("Origin on safe methods", () => {
  it.each(["GET", "HEAD"])(
    "ignores a foreign Origin on %s because Sec-Fetch-Site guards reads",
    async (method) => {
      expect(
        await passes(
          devtoolsRequest("entries", { method, origin: "http://evil.example" }),
        ),
      ).toBe(true);
    },
  );

  it.each(["GET", "HEAD"])(
    "still refuses a cross-site fetch on %s",
    async (method) => {
      expect(
        await passes(
          devtoolsRequest("entries", { method, secFetchSite: "cross-site" }),
        ),
      ).toBe(false);
    },
  );

  it.each(["POST", "DELETE"])(
    "compares the Origin host case-insensitively with Host on %s",
    async (method) => {
      expect(
        await passes(
          devtoolsRequest("entries", {
            method,
            host: "LOCALHOST:3000",
            origin: "http://localhost:3000",
          }),
        ),
      ).toBe(true);
    },
  );
});

describe("loopback Host shape", () => {
  it.each([
    "localhost",
    "localhost:3000",
    "localhost:1",
    "localhost:65535",
    "127.0.0.1",
    "127.0.0.1:3000",
    "[::1]",
    "[::1]:3000",
    "Localhost:3000",
  ])("accepts %s", async (host) => {
    expect(await passes(devtoolsRequest("entries", { host }))).toBe(true);
  });

  it.each([
    "localhost:abc",
    "localhost:",
    "localhost:123456",
    "localhost:3000x",
    "localhost:3000/path",
    "localhost :3000",
    "localhost:3000:3000",
    "127.0.0.1:abc",
    "[::1]:abc",
    "[::1",
    "::1",
    "127.0.0.1x",
    "x127.0.0.1",
    "127x0x0x1",
    "[::2]:3000",
  ])("refuses %s", async (host) => {
    expect(await passes(devtoolsRequest("entries", { host }))).toBe(false);
  });
});

describe("APP_URL host", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "http://dev.example.test:3000");
  });

  it.each([
    "dev.example.test",
    "dev.example.test:3000",
    "dev.example.test:8080",
    "DEV.Example.Test:3000",
  ])("accepts %s", async (host) => {
    expect(await passes(devtoolsRequest("entries", { host }))).toBe(true);
  });

  it.each([
    "dev.example.test:abc",
    "dev.example.test:123456",
    "dev.example.test:",
    "dev.example.test:3000x",
    "xdev.example.test:3000",
    "dev.example.testx:3000",
    "example.test",
    ":3000dev.example.test",
    ":80dev.example.test",
    "dev.example.test:3000:3000",
  ])("refuses %s", async (host) => {
    expect(await passes(devtoolsRequest("entries", { host }))).toBe(false);
  });

  it("refuses the literal word undefined when APP_URL is unset", async () => {
    vi.stubEnv("APP_URL", undefined);

    expect(
      await passes(devtoolsRequest("entries", { host: "undefined:3000" })),
    ).toBe(false);
    expect(
      await passes(devtoolsRequest("entries", { host: "undefined" })),
    ).toBe(false);
  });

  it("refuses a Host equal to an unparsable APP_URL", async () => {
    vi.stubEnv("APP_URL", "not a url");

    expect(
      await passes(devtoolsRequest("entries", { host: "not a url" })),
    ).toBe(false);
  });
});

describe("cookie parsing", () => {
  it.each([
    [
      "no spaces around the separator",
      (id: string) => `theme=dark;gato_devtools=${id}`,
    ],
    [
      "extra whitespace around the pair",
      (id: string) => `theme=dark;   gato_devtools=${id}   `,
    ],
    [
      "whitespace around the name",
      (id: string) => `theme=dark; gato_devtools =${id}`,
    ],
    ["the pair first", (id: string) => `gato_devtools=${id}; theme=dark`],
    [
      "a part without an equals sign before it",
      (id: string) => `junk; gato_devtools=${id}`,
    ],
    [
      "a part with an equals sign inside another value",
      (id: string) => `other=a=b; gato_devtools=${id}`,
    ],
    ["an empty part before it", (id: string) => `; gato_devtools=${id}`],
  ])("finds the session with %s", async (_name, build) => {
    const sessionId = getCollector().openSession();

    const result = await guardDevtoolsRequest(
      withCookieHeader(build(sessionId)),
      { requireSession: true },
    );

    expect(result).toEqual({ ok: true, sessionId, loopback: false });
  });

  it.each([
    ["a name part without an equals sign", () => "gato_devtools"],
    ["an empty value", () => "gato_devtools="],
    [
      "an equals sign inside the value",
      (id: string) => `gato_devtools=${id}=x`,
    ],
    ["a name with a suffix", (id: string) => `gato_devtools_x=${id}`],
    ["a name with a prefix", (id: string) => `x_gato_devtools=${id}`],
    ["the id as the name", (id: string) => `${id}=gato_devtools`],
    ["a different case of the name", (id: string) => `GATO_DEVTOOLS=${id}`],
  ])("answers 401 for %s", async (_name, build) => {
    const sessionId = getCollector().openSession();

    const result = await guardDevtoolsRequest(
      withCookieHeader(build(sessionId)),
      { requireSession: true },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
    }
  });

  it("answers 401 for an unknown session id", async () => {
    const result = await guardDevtoolsRequest(
      withCookieHeader(`gato_devtools=${"d".repeat(32)}`),
      { requireSession: true },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
    }
  });

  it("reports no session for a cookie holding an unknown id when none is required", async () => {
    const result = await guardDevtoolsRequest(
      withCookieHeader(`gato_devtools=${"d".repeat(32)}`),
      { requireSession: false },
    );

    expect(result).toEqual({ ok: true, sessionId: null, loopback: false });
  });
});
