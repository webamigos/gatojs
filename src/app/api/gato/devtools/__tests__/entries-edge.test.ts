// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  addEntry,
  devtoolsRequest,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import * as entriesRoute from "../entries/route";
import * as sessionRoute from "../session/route";
import * as snapshotRoute from "../snapshot/route";
import * as streamRoute from "../stream/route";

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

describe("GET entries parameter validation", () => {
  it.each(["0", "-1", "5abc", "abc", "1.5", "", " ", "1e3", "0x10"])(
    "answers 400 with the error text for limit=%j",
    async (limit) => {
      const sessionId = getCollector().openSession();
      addEntry(sessionId);

      const response = await entriesRoute.GET(
        devtoolsRequest(`entries?limit=${encodeURIComponent(limit)}`, {
          cookie: sessionId,
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Invalid since or limit",
      });
    },
  );

  it("accepts limit=1 and returns one entry", async () => {
    const sessionId = getCollector().openSession();
    addEntry(sessionId);
    addEntry(sessionId);

    const response = await entriesRoute.GET(
      devtoolsRequest("entries?limit=1", { cookie: sessionId }),
    );
    const body = (await response.json()) as { entries: { seq: number }[] };

    expect(response.status).toBe(200);
    expect(body.entries.map((entry) => entry.seq)).toEqual([1]);
  });

  it("answers 400 for a since that is not a number", async () => {
    const sessionId = getCollector().openSession();

    const response = await entriesRoute.GET(
      devtoolsRequest("entries?since=abc", { cookie: sessionId }),
    );

    expect(response.status).toBe(400);
  });

  it("treats a negative since as 0", async () => {
    const sessionId = getCollector().openSession();
    addEntry(sessionId);

    const response = await entriesRoute.GET(
      devtoolsRequest("entries?since=-5", { cookie: sessionId }),
    );
    const body = (await response.json()) as { entries: { seq: number }[] };

    expect(body.entries.map((entry) => entry.seq)).toEqual([1]);
  });

  it("refuses a foreign Host with the body Not Found", async () => {
    const response = await entriesRoute.GET(
      devtoolsRequest("entries", { host: "evil.example" }),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not Found");
  });
});

describe("route module configuration", () => {
  it.each([
    ["session", sessionRoute],
    ["stream", streamRoute],
    ["entries", entriesRoute],
    ["snapshot", snapshotRoute],
  ])("%s exports dynamic force-dynamic", (_name, route) => {
    expect(route.dynamic).toBe("force-dynamic");
  });
});
