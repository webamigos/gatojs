// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  corsHeaderNames,
  devtoolsRequest,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import { GET } from "../snapshot/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const SECRET_VALUE = "snapshot-route-secret-value-0123456789";

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  stubDevelopment(stubEnv);
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

describe("GET snapshot", () => {
  it("answers 401 without a cookie", async () => {
    const response = await GET(devtoolsRequest("snapshot"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 401 for an unknown session", async () => {
    const response = await GET(
      devtoolsRequest("snapshot", { cookie: "c".repeat(32) }),
    );

    expect(response.status).toBe(401);
  });

  it("returns the snapshot for a live session", async () => {
    const sessionId = getCollector().openSession();

    const response = await GET(
      devtoolsRequest("snapshot", { cookie: sessionId }),
    );
    const body = (await response.json()) as {
      schemaVersion: number;
      modules: { key: string }[];
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
    expect(body.schemaVersion).toBe(2);
    expect(body.modules.map((entry) => entry.key)).toContain("devtools");
  });

  it("carries no environment value", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", SECRET_VALUE);
    vi.stubEnv("API_KEY_PEPPER", SECRET_VALUE.toUpperCase());
    const sessionId = getCollector().openSession();

    const text = await (
      await GET(devtoolsRequest("snapshot", { cookie: sessionId }))
    ).text();

    expect(text).not.toContain(SECRET_VALUE);
    expect(text).not.toContain(SECRET_VALUE.toUpperCase());
  });
});
