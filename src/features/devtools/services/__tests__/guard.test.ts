// @vitest-environment node
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsNotFound, guardDevtoolsRequest } from "../guard";
import { getCollector } from "../instance";
import {
  corsHeaderNames,
  devtoolsRequest,
  stubDevelopment,
} from "./request-helpers";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const MINUTE_MS = 60_000;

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

async function refusalOf(
  request: Request,
  requireSession = false,
): Promise<Response> {
  const result = await guardDevtoolsRequest(request, { requireSession });
  if (result.ok) {
    throw new Error("the request was expected to be refused");
  }
  return result.response;
}

describe("devtoolsNotFound", () => {
  it("is a 404 with Cache-Control no-store and no CORS header", () => {
    const response = devtoolsNotFound();

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
  });
});

describe("guardDevtoolsRequest environment check", () => {
  it("passes in a local development server for localhost", async () => {
    const result = await guardDevtoolsRequest(devtoolsRequest("entries"), {
      requireSession: false,
    });

    expect(result).toEqual({ ok: true, sessionId: null, loopback: false });
  });

  it.each([
    ["production NODE_ENV", "production", "local", "true"],
    ["test NODE_ENV", "test", "local", "true"],
    ["GATO_DEVTOOLS=false", "development", "local", "false"],
    ["TARGET_ENV=production", "development", "production", "true"],
    ["an invalid GATO_DEVTOOLS", "development", "local", "maybe"],
    ["TARGET_ENV=staging without the flag", "development", "staging", ""],
  ])("refuses with 404 under %s", async (_name, nodeEnv, targetEnv, flag) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("TARGET_ENV", targetEnv);
    vi.stubEnv("GATO_DEVTOOLS", flag);
    const sessionId = getCollector().openSession();

    const response = await refusalOf(
      devtoolsRequest("entries", { cookie: sessionId }),
      true,
    );

    expect(response.status).toBe(404);
  });

  it("answers 404 before the cookie check when the environment is off", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const response = await refusalOf(devtoolsRequest("entries"), true);

    expect(response.status).toBe(404);
  });

  it("answers 404 before the cookie check for a foreign Host", async () => {
    const response = await refusalOf(
      devtoolsRequest("entries", { host: "evil.example" }),
      true,
    );

    expect(response.status).toBe(404);
  });
});

describe("guardDevtoolsRequest Host allowlist", () => {
  it.each([
    "localhost:3000",
    "LOCALHOST:3000",
    "localhost",
    "127.0.0.1:3000",
    "127.0.0.1:8080",
    "[::1]:3000",
  ])("accepts Host %s", async (host) => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { host }),
      { requireSession: false },
    );

    expect(result.ok).toBe(true);
  });

  it.each([
    "localhost.evil.example",
    "localhost.evil.example:3000",
    "evil.example",
    "evil.localhost",
    "evil.localhost:3000",
    "xlocalhost:3000",
    "127.0.0.1.evil.example",
    "127.0.0.2:3000",
    "192.168.1.20:3000",
    "dev.example.test:3000",
    "",
  ])("refuses Host %j with 404", async (host) => {
    const response = await refusalOf(devtoolsRequest("entries", { host }));

    expect(response.status).toBe(404);
  });

  it("refuses a missing Host with 404", async () => {
    const response = await refusalOf(
      devtoolsRequest("entries", { host: null }),
    );

    expect(response.status).toBe(404);
  });

  it("accepts the hostname of APP_URL", async () => {
    vi.stubEnv("APP_URL", "http://dev.example.test:3000");

    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { host: "dev.example.test:3000" }),
      { requireSession: false },
    );

    expect(result.ok).toBe(true);
  });

  it.each([
    "dev.example.test.evil.example:3000",
    "evil.dev.example.test:3000",
    "example.test:3000",
  ])("refuses Host %s next to APP_URL by exact match only", async (host) => {
    vi.stubEnv("APP_URL", "http://dev.example.test:3000");

    const response = await refusalOf(devtoolsRequest("entries", { host }));

    expect(response.status).toBe(404);
  });

  test.prop(
    [fc.stringMatching(/^[a-z]{1,10}$/), fc.stringMatching(/^[a-z]{1,10}$/)],
    { numRuns: 40 },
  )("refuses any Host that only contains localhost", async (left, right) => {
    for (const host of [
      `localhost.${right}.example`,
      `${left}.localhost`,
      `${left}localhost`,
    ]) {
      const response = await refusalOf(devtoolsRequest("entries", { host }));
      expect(response.status).toBe(404);
    }
  });
});

describe("guardDevtoolsRequest Sec-Fetch-Site and Origin", () => {
  it("accepts Sec-Fetch-Site same-origin", async () => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { secFetchSite: "same-origin" }),
      { requireSession: false },
    );

    expect(result.ok).toBe(true);
  });

  it("accepts a missing Sec-Fetch-Site", async () => {
    const result = await guardDevtoolsRequest(devtoolsRequest("entries"), {
      requireSession: false,
    });

    expect(result.ok).toBe(true);
  });

  it.each(["cross-site", "same-site", "none", ""])(
    "refuses Sec-Fetch-Site %j with 404",
    async (value) => {
      const response = await refusalOf(
        devtoolsRequest("entries", { secFetchSite: value }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each(["POST", "DELETE"])(
    "refuses a foreign Origin on %s with 404",
    async (method) => {
      const response = await refusalOf(
        devtoolsRequest("entries", { method, origin: "http://evil.example" }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each([
    "http://localhost:3000.evil.example",
    "http://evil.localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "null",
  ])(
    "refuses Origin %s on POST when Host is localhost:3000",
    async (origin) => {
      const response = await refusalOf(
        devtoolsRequest("session", { method: "POST", origin }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each(["POST", "DELETE"])(
    "accepts the same-host Origin on %s",
    async (method) => {
      const result = await guardDevtoolsRequest(
        devtoolsRequest("entries", { method, origin: "http://localhost:3000" }),
        { requireSession: false },
      );

      expect(result.ok).toBe(true);
    },
  );

  it.each(["POST", "DELETE"])(
    "accepts %s without an Origin header",
    async (method) => {
      const result = await guardDevtoolsRequest(
        devtoolsRequest("entries", { method }),
        { requireSession: false },
      );

      expect(result.ok).toBe(true);
    },
  );

  it("gives every refusal the same body as the disabled case", async () => {
    const refusals = [
      devtoolsRequest("entries", { host: "evil.example" }),
      devtoolsRequest("entries", { host: null }),
      devtoolsRequest("entries", { secFetchSite: "cross-site" }),
      devtoolsRequest("entries", { secFetchSite: "none" }),
      devtoolsRequest("entries", {
        method: "POST",
        origin: "http://evil.example",
      }),
    ];
    const bodies = await Promise.all(
      refusals.map(async (request) => (await refusalOf(request)).text()),
    );
    vi.stubEnv("NODE_ENV", "production");
    const disabledBody = await (
      await refusalOf(devtoolsRequest("entries"))
    ).text();

    expect(new Set([...bodies, disabledBody]).size).toBe(1);
  });

  it("returns refusals with no-store and no CORS headers", async () => {
    const response = await refusalOf(
      devtoolsRequest("entries", { host: "evil.example" }),
    );

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
  });
});

describe("guardDevtoolsRequest session check", () => {
  it("answers 401 with no-store when a session is required and the cookie is missing", async () => {
    const response = await refusalOf(devtoolsRequest("entries"), true);

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
  });

  it("answers 401 for an unknown session id", async () => {
    const response = await refusalOf(
      devtoolsRequest("entries", { cookie: "0".repeat(32) }),
      true,
    );

    expect(response.status).toBe(401);
  });

  it("answers 401 for an expired session", async () => {
    const collector = getCollector();
    const sessionId = collector.openSession();
    vi.setSystemTime(new Date(1_700_000_000_000 + 31 * MINUTE_MS));
    collector.sweep();

    const response = await refusalOf(
      devtoolsRequest("entries", { cookie: sessionId }),
      true,
    );

    expect(response.status).toBe(401);
  });

  it("does not take a cookie whose name only ends with gato_devtools", async () => {
    const sessionId = getCollector().openSession();
    const request = devtoolsRequest("entries");
    request.headers.set("cookie", `xgato_devtools=${sessionId}`);

    const response = await refusalOf(request, true);

    expect(response.status).toBe(401);
  });

  it("finds the cookie among others", async () => {
    const sessionId = getCollector().openSession();
    const request = devtoolsRequest("entries");
    request.headers.set(
      "cookie",
      `theme=dark; gato_devtools=${sessionId}; other=1`,
    );

    const result = await guardDevtoolsRequest(request, {
      requireSession: true,
    });

    expect(result).toEqual({ ok: true, sessionId, loopback: false });
  });

  it("passes a live session and reports its id", async () => {
    const sessionId = getCollector().openSession();

    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { cookie: sessionId }),
      { requireSession: true },
    );

    expect(result).toEqual({ ok: true, sessionId, loopback: false });
  });

  it("passes without a cookie when no session is required", async () => {
    const result = await guardDevtoolsRequest(devtoolsRequest("session"), {
      requireSession: false,
    });

    expect(result).toEqual({ ok: true, sessionId: null, loopback: false });
  });

  it("does not report an unknown cookie id as the session when none is required", async () => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("session", { cookie: "f".repeat(32) }),
      { requireSession: false },
    );

    expect(result).toMatchObject({ ok: true, sessionId: null });
  });
});

describe("guardDevtoolsRequest loopback flag", () => {
  it("is true for localhost with x-forwarded-for 127.0.0.1", async () => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { forwardedFor: "127.0.0.1" }),
      { requireSession: false },
    );

    expect(result).toMatchObject({ ok: true, loopback: true });
  });

  it.each([
    ["no x-forwarded-for", undefined],
    ["a public address", "203.0.113.5"],
    ["a proxy chain", "127.0.0.1, 203.0.113.5"],
  ])("is false but passes with %s", async (_name, forwardedFor) => {
    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", { forwardedFor }),
      { requireSession: false },
    );

    expect(result).toMatchObject({ ok: true, loopback: false });
  });

  it("is false for the APP_URL host even with a loopback peer", async () => {
    vi.stubEnv("APP_URL", "http://dev.example.test:3000");

    const result = await guardDevtoolsRequest(
      devtoolsRequest("entries", {
        host: "dev.example.test:3000",
        forwardedFor: "127.0.0.1",
      }),
      { requireSession: false },
    );

    expect(result).toMatchObject({ ok: true, loopback: false });
  });
});
