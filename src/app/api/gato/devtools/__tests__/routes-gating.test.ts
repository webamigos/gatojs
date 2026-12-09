// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  addEntry,
  corsHeaderNames,
  devtoolsRequest,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { DELETE as deleteEntries, GET as getEntries } from "../entries/route";
import { POST as postSession } from "../session/route";
import { GET as getSnapshot } from "../snapshot/route";
import { GET as getStream } from "../stream/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

type Handler = (request: Request) => Promise<Response>;

const ROUTES: [string, string, string, Handler][] = [
  ["POST session", "session", "POST", postSession],
  ["GET stream", "stream", "GET", getStream],
  ["GET entries", "entries", "GET", getEntries],
  ["DELETE entries", "entries", "DELETE", deleteEntries],
  ["GET snapshot", "snapshot", "GET", getSnapshot],
];

const DISABLED_SCENARIOS: [string, string, string, string][] = [
  ["production build with every switch on", "production", "local", "true"],
  ["test environment", "test", "local", "true"],
  ["GATO_DEVTOOLS=false", "development", "local", "false"],
  ["TARGET_ENV=production", "development", "production", "true"],
  ["an invalid GATO_DEVTOOLS", "development", "local", "maybe"],
];

function stubEnv(name: string, value: string | undefined) {
  vi.stubEnv(name, value);
}

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  getCollector();
  stubDevelopment(stubEnv);
});

afterEach(() => {
  removeDevtoolsSink();
  vi.unstubAllEnvs();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

describe.each(DISABLED_SCENARIOS)(
  "every route under %s",
  (_name, nodeEnv, targetEnv, flag) => {
    it.each(ROUTES)(
      "answers %s with one identical 404 and leaves the collector untouched",
      async (_label, path, method, handler) => {
        const collector = getCollector();
        const sessionId = collector.openSession();
        addEntry(sessionId);
        vi.stubEnv("NODE_ENV", nodeEnv);
        vi.stubEnv("TARGET_ENV", targetEnv);
        vi.stubEnv("GATO_DEVTOOLS", flag);

        const response = await handler(
          devtoolsRequest(path, {
            method,
            cookie: sessionId,
            secFetchSite: "same-origin",
            origin: "http://localhost:3000",
            forwardedFor: "127.0.0.1",
          }),
        );

        expect(response.status).toBe(404);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(corsHeaderNames(response)).toEqual([]);
        expect(collector.sessionCount()).toBe(1);
        expect(
          collector.entriesFor(sessionId, {
            since: 0,
            limit: 10,
            loopback: false,
          }).entries,
        ).toHaveLength(1);
        expect(devtoolsProbe.isActive()).toBe(false);
      },
    );

    it("gives all five routes the same body", async () => {
      const sessionId = getCollector().openSession();
      vi.stubEnv("NODE_ENV", nodeEnv);
      vi.stubEnv("TARGET_ENV", targetEnv);
      vi.stubEnv("GATO_DEVTOOLS", flag);

      const bodies = await Promise.all(
        ROUTES.map(async ([, path, method, handler]) =>
          (
            await handler(devtoolsRequest(path, { method, cookie: sessionId }))
          ).text(),
        ),
      );

      expect(new Set(bodies).size).toBe(1);
    });
  },
);

describe("every route with a refused request in a development server", () => {
  it.each(ROUTES)(
    "answers %s with 404 for a foreign Host before any cookie check",
    async (_label, path, method, handler) => {
      const response = await handler(
        devtoolsRequest(path, { method, host: "evil.example" }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each(ROUTES)(
    "answers %s with 404 for a cross-site fetch",
    async (_label, path, method, handler) => {
      const sessionId = getCollector().openSession();

      const response = await handler(
        devtoolsRequest(path, {
          method,
          cookie: sessionId,
          secFetchSite: "cross-site",
        }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each(ROUTES)(
    "answers %s with 404 for a typed URL (Sec-Fetch-Site none)",
    async (_label, path, method, handler) => {
      const sessionId = getCollector().openSession();

      const response = await handler(
        devtoolsRequest(path, {
          method,
          cookie: sessionId,
          secFetchSite: "none",
        }),
      );

      expect(response.status).toBe(404);
    },
  );

  it.each(ROUTES.filter(([, , method]) => method !== "GET"))(
    "answers %s with 404 for a foreign Origin and does not act",
    async (_label, path, method, handler) => {
      const collector = getCollector();
      const sessionId = collector.openSession();
      addEntry(sessionId);

      const response = await handler(
        devtoolsRequest(path, {
          method,
          cookie: sessionId,
          origin: "http://evil.example",
        }),
      );

      expect(response.status).toBe(404);
      expect(collector.sessionCount()).toBe(1);
      expect(
        collector.entriesFor(sessionId, {
          since: 0,
          limit: 10,
          loopback: false,
        }).entries,
      ).toHaveLength(1);
    },
  );

  it.each(ROUTES.filter(([, path]) => path !== "session"))(
    "answers %s with 401 when the cookie is missing",
    async (_label, path, method, handler) => {
      const response = await handler(devtoolsRequest(path, { method }));

      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it.each(ROUTES.filter(([, path]) => path !== "session"))(
    "answers %s with 401 for an unknown session id",
    async (_label, path, method, handler) => {
      const response = await handler(
        devtoolsRequest(path, { method, cookie: "a".repeat(32) }),
      );

      expect(response.status).toBe(401);
    },
  );
});
