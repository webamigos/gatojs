// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCollector } from "@/features/devtools/services/instance";
import {
  addEntry,
  corsHeaderNames,
  devtoolsRequest,
  stubDevelopment,
} from "@/features/devtools/services/__tests__/request-helpers";
import { DELETE, GET } from "../entries/route";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

interface EntriesBody {
  epoch: string;
  entries: { seq: number; session: string | null }[];
  lastSeq: number;
}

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

async function readEntries(
  query: string,
  sessionId: string,
  forwardedFor?: string,
): Promise<EntriesBody> {
  const response = await GET(
    devtoolsRequest(`entries${query}`, { cookie: sessionId, forwardedFor }),
  );
  return (await response.json()) as EntriesBody;
}

function seeded(count: number): string {
  const sessionId = getCollector().openSession();
  for (let index = 0; index < count; index += 1) {
    addEntry(sessionId);
  }
  return sessionId;
}

describe("GET entries", () => {
  it("returns the epoch, the entries after since and the last seq", async () => {
    const sessionId = seeded(5);

    const response = await GET(
      devtoolsRequest("entries?since=2&limit=100", { cookie: sessionId }),
    );
    const body = (await response.json()) as EntriesBody;

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(corsHeaderNames(response)).toEqual([]);
    expect(body.epoch).toBe(getCollector().epoch);
    expect(body.entries.map((entry) => entry.seq)).toEqual([3, 4, 5]);
    expect(body.lastSeq).toBe(5);
  });

  it("returns at most limit entries and the seq of the last returned one", async () => {
    const sessionId = seeded(10);

    const body = await readEntries("?since=0&limit=3", sessionId);

    expect(body.entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(body.lastSeq).toBe(3);
  });

  it("defaults the limit to 200", async () => {
    const sessionId = seeded(250);

    const body = await readEntries("?since=0", sessionId);

    expect(body.entries).toHaveLength(200);
    expect(body.entries[0].seq).toBe(1);
  });

  it("caps the limit at 1000", async () => {
    const sessionId = seeded(1100);

    const body = await readEntries("?since=0&limit=5000", sessionId);

    expect(body.entries).toHaveLength(1000);
  });

  it("allows the limit 1000 exactly", async () => {
    const sessionId = seeded(1100);

    const body = await readEntries("?since=0&limit=1000", sessionId);

    expect(body.entries).toHaveLength(1000);
  });

  it("treats a missing since as 0", async () => {
    const sessionId = seeded(3);

    const body = await readEntries("?limit=10", sessionId);

    expect(body.entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
  });

  it("answers 400 for a limit that is not a number", async () => {
    const sessionId = seeded(3);

    const response = await GET(
      devtoolsRequest("entries?since=0&limit=abc", { cookie: sessionId }),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("checks the session before validating the limit", async () => {
    const response = await GET(devtoolsRequest("entries?limit=abc"));

    expect(response.status).toBe(401);
  });

  it("never returns another session's entries whatever since says", async () => {
    const collector = getCollector();
    const sessionA = collector.openSession();
    const sessionB = collector.openSession();
    addEntry(sessionA);
    addEntry(sessionA);
    addEntry(sessionB);

    const forB = await readEntries("?since=0&limit=100", sessionB);
    const forBNegative = await readEntries("?since=-5&limit=100", sessionB);
    const forA = await readEntries("?since=0&limit=100", sessionA);

    expect(forB.entries.map((entry) => entry.seq)).toEqual([3]);
    expect(forBNegative.entries.map((entry) => entry.seq)).toEqual([3]);
    expect(forA.entries.map((entry) => entry.seq)).toEqual([1, 2]);
  });

  it("hides unattributed entries without a loopback peer", async () => {
    const sessionId = getCollector().openSession();
    addEntry(sessionId);
    addEntry(null);

    const body = await readEntries("?since=0&limit=100", sessionId);

    expect(body.entries.map((entry) => entry.seq)).toEqual([1]);
  });

  it("shows unattributed entries with a loopback peer", async () => {
    const sessionId = getCollector().openSession();
    addEntry(sessionId);
    addEntry(null);

    const body = await readEntries(
      "?since=0&limit=100",
      sessionId,
      "127.0.0.1",
    );

    expect(body.entries.map((entry) => entry.seq)).toEqual([1, 2]);
  });

  it.each(["203.0.113.5", "127.0.0.1, 203.0.113.5"])(
    "hides unattributed entries for x-forwarded-for %s",
    async (forwardedFor) => {
      const sessionId = getCollector().openSession();
      addEntry(null);

      const body = await readEntries("?since=0", sessionId, forwardedFor);

      expect(body.entries).toEqual([]);
    },
  );
});

describe("DELETE entries", () => {
  it("answers 204 with no body and clears the caller's buffer", async () => {
    const sessionId = seeded(3);

    const response = await DELETE(
      devtoolsRequest("entries", { method: "DELETE", cookie: sessionId }),
    );
    const after = await readEntries("?since=0", sessionId);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(after.entries).toEqual([]);
  });

  it("leaves the other session's entries", async () => {
    const collector = getCollector();
    const sessionA = collector.openSession();
    const sessionB = collector.openSession();
    addEntry(sessionA);
    addEntry(sessionB);
    addEntry(sessionB);

    await DELETE(
      devtoolsRequest("entries", { method: "DELETE", cookie: sessionA }),
    );

    const forA = await readEntries("?since=0", sessionA);
    const forB = await readEntries("?since=0", sessionB);
    expect(forA.entries).toEqual([]);
    expect(forB.entries.map((entry) => entry.seq)).toEqual([2, 3]);
  });

  it("answers 401 without a cookie and clears nothing", async () => {
    const sessionId = seeded(2);

    const response = await DELETE(
      devtoolsRequest("entries", { method: "DELETE" }),
    );
    const after = await readEntries("?since=0", sessionId);

    expect(response.status).toBe(401);
    expect(after.entries).toHaveLength(2);
  });

  it("clears unattributed entries only for a loopback caller", async () => {
    const sessionId = getCollector().openSession();
    addEntry(null);

    await DELETE(
      devtoolsRequest("entries", { method: "DELETE", cookie: sessionId }),
    );
    const afterRemote = await readEntries("?since=0", sessionId, "127.0.0.1");
    await DELETE(
      devtoolsRequest("entries", {
        method: "DELETE",
        cookie: sessionId,
        forwardedFor: "127.0.0.1",
      }),
    );
    const afterLoopback = await readEntries("?since=0", sessionId, "127.0.0.1");

    expect(afterRemote.entries).toHaveLength(1);
    expect(afterLoopback.entries).toEqual([]);
  });
});
