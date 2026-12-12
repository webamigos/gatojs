// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  corsHeaderNames,
  devtoolsRequest,
  sessionIdFrom,
  setCookieOf,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { POST } from "../session/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const MINUTE_MS = 60_000;
const START_MS = 1_700_000_000_000;

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(START_MS));
  stubDevelopment(stubEnv);
});

afterEach(() => {
  removeDevtoolsSink();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

describe("POST session", () => {
  it("opens a session and returns the collector epoch", async () => {
    const response = await POST(devtoolsRequest("session", { method: "POST" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ epoch: getCollector().epoch });
    expect(getCollector().sessionCount()).toBe(1);
  });

  it("sets a 32 hex character cookie for the opened session", async () => {
    const response = await POST(devtoolsRequest("session", { method: "POST" }));

    const id = sessionIdFrom(response);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(getCollector().hasSession(id)).toBe(true);
  });

  it("sets HttpOnly, SameSite=Strict and Path=/ and no Secure over http", async () => {
    const response = await POST(devtoolsRequest("session", { method: "POST" }));

    const cookie = setCookieOf(response);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Strict/i);
    expect(cookie).toMatch(/;\s*Path=\//i);
    expect(cookie).not.toMatch(/;\s*Secure/i);
  });

  it("adds Secure over https", async () => {
    const response = await POST(
      devtoolsRequest("session", {
        method: "POST",
        baseUrl: "https://localhost:3000",
      }),
    );

    const cookie = setCookieOf(response);
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Strict/i);
  });

  it("answers with no-store and without Access-Control headers", async () => {
    const response = await POST(devtoolsRequest("session", { method: "POST" }));

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
  });

  it("keeps the session id when called again with the cookie", async () => {
    const first = await POST(devtoolsRequest("session", { method: "POST" }));
    const id = sessionIdFrom(first);

    const second = await POST(
      devtoolsRequest("session", { method: "POST", cookie: id }),
    );

    expect(second.status).toBe(200);
    expect(getCollector().sessionCount()).toBe(1);
    expect(getCollector().hasSession(id)).toBe(true);
  });

  it("opens a new session for a cookie that names no live session", async () => {
    const unknown = "b".repeat(32);

    const response = await POST(
      devtoolsRequest("session", { method: "POST", cookie: unknown }),
    );

    const id = sessionIdFrom(response);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toBe(unknown);
    expect(getCollector().hasSession(id)).toBe(true);
    expect(getCollector().hasSession(unknown)).toBe(false);
  });

  it("renews the session so it outlives the idle limit", async () => {
    const collector = getCollector();
    const id = collector.openSession();
    vi.setSystemTime(new Date(START_MS + 20 * MINUTE_MS));

    await POST(devtoolsRequest("session", { method: "POST", cookie: id }));
    vi.setSystemTime(new Date(START_MS + 40 * MINUTE_MS));
    collector.sweep();

    expect(collector.hasSession(id)).toBe(true);
  });

  it("activates the probe sink so the console collects", async () => {
    await POST(devtoolsRequest("session", { method: "POST" }));

    expect(devtoolsProbe.isActive()).toBe(true);
  });

  it("opens one session per call without a cookie, capped at 8", async () => {
    for (let call = 0; call < 9; call += 1) {
      await POST(devtoolsRequest("session", { method: "POST" }));
    }

    expect(getCollector().sessionCount()).toBe(8);
  });

  it("accepts a same-host Origin and a missing Origin", async () => {
    const withOrigin = await POST(
      devtoolsRequest("session", {
        method: "POST",
        origin: "http://localhost:3000",
      }),
    );
    const withoutOrigin = await POST(
      devtoolsRequest("session", { method: "POST" }),
    );

    expect(withOrigin.status).toBe(200);
    expect(withoutOrigin.status).toBe(200);
  });

  it("answers 404 and opens nothing for a foreign Origin", async () => {
    const response = await POST(
      devtoolsRequest("session", {
        method: "POST",
        origin: "http://evil.example",
      }),
    );

    expect(response.status).toBe(404);
    expect(getCollector().sessionCount()).toBe(0);
    expect(devtoolsProbe.isActive()).toBe(false);
  });
});
