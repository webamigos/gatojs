// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const MINUTE_MS = 60_000;

async function load() {
  const instance = await import("../instance");
  const { devtoolsProbe, removeDevtoolsSink } =
    await import("@/shared/lib/devtools/probe");
  return { ...instance, devtoolsProbe, removeDevtoolsSink };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(1_700_000_000_000));
  headersMock.mockImplementation(() => {
    throw new Error("headers was called outside a request scope");
  });
});

afterEach(async () => {
  const { removeDevtoolsSink } = await import("@/shared/lib/devtools/probe");
  removeDevtoolsSink();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("getCollector", () => {
  it("returns the same collector on every call", async () => {
    const { getCollector } = await load();

    expect(getCollector()).toBe(getCollector());
  });

  it("survives a module reload, as it does across hot reloads", async () => {
    const first = (await load()).getCollector();
    vi.resetModules();

    const second = (await load()).getCollector();

    expect(second).toBe(first);
    expect(second.epoch).toBe(first.epoch);
  });

  it("opens 32 hex character session ids that differ", async () => {
    const { getCollector } = await load();
    const collector = getCollector();

    const first = collector.openSession();
    const second = collector.openSession();

    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(second).not.toBe(first);
  });
});

describe("the sink lifecycle", () => {
  it("builds nothing before the first session", async () => {
    const { devtoolsProbe, getCollector } = await load();
    getCollector();
    const build = vi.fn(() => ({ n: 1 }));

    devtoolsProbe.record("command", build);

    expect(devtoolsProbe.isActive()).toBe(false);
    expect(build).not.toHaveBeenCalled();
  });

  it("installs the sink on the first session and collects", async () => {
    const { devtoolsProbe, getCollector, ensureSinkInstalled } = await load();
    const collector = getCollector();
    const session = collector.openSession();

    ensureSinkInstalled();
    const build = vi.fn(() => ({ n: 1 }));
    devtoolsProbe.record("command", build);
    await collector.settled();

    expect(devtoolsProbe.isActive()).toBe(true);
    expect(build).toHaveBeenCalledTimes(1);
    const { entries } = collector.entriesFor(session, {
      since: 0,
      limit: 10,
      loopback: true,
    });
    expect(entries.map((entry) => entry.data)).toEqual([{ n: 1 }]);
  });

  it("redacts what the installed sink stores", async () => {
    const { devtoolsProbe, getCollector, ensureSinkInstalled } = await load();
    const collector = getCollector();
    const session = collector.openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("command", () => ({
      input: { password: "hunter2-pass", name: "Ann" },
    }));
    await collector.settled();

    const { entries } = collector.entriesFor(session, {
      since: 0,
      limit: 10,
      loopback: true,
    });
    expect(entries[0].data).toEqual({
      input: { password: "[REDACTED]", name: "Ann" },
    });
  });

  it("redacts a secret environment value as its variable name", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "s3cr3t-value-123");
    const { devtoolsProbe, getCollector, ensureSinkInstalled } = await load();
    const collector = getCollector();
    const session = collector.openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("command", () => ({ error: "boom s3cr3t-value-123" }));
    await collector.settled();

    const { entries } = collector.entriesFor(session, {
      since: 0,
      limit: 10,
      loopback: true,
    });
    expect(entries[0].data).toEqual({
      error: "boom [REDACTED:BETTER_AUTH_SECRET]",
    });
  });

  it("drops query params unless GATO_DEVTOOLS_SQL_PARAMS is true", async () => {
    vi.stubEnv("GATO_DEVTOOLS_SQL_PARAMS", undefined);
    const { devtoolsProbe, getCollector, ensureSinkInstalled } = await load();
    const collector = getCollector();
    const session = collector.openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("query", () => ({
      sql: "select 1",
      durationMs: 1,
      target: null,
      params: [7],
    }));
    await collector.settled();

    const { entries } = collector.entriesFor(session, {
      since: 0,
      limit: 10,
      loopback: true,
    });
    expect(entries[0].data).not.toHaveProperty("params");
  });

  it("keeps the sink while a session remains and removes it after the last one expires", async () => {
    const {
      devtoolsProbe,
      getCollector,
      ensureSinkInstalled,
      removeSinkIfIdle,
    } = await load();
    const collector = getCollector();
    collector.openSession();
    vi.advanceTimersByTime(20 * MINUTE_MS);
    collector.openSession();
    ensureSinkInstalled();

    vi.advanceTimersByTime(11 * MINUTE_MS);
    collector.sweep();
    removeSinkIfIdle();
    expect(collector.sessionCount()).toBe(1);
    expect(devtoolsProbe.isActive()).toBe(true);

    vi.advanceTimersByTime(20 * MINUTE_MS);
    collector.sweep();
    removeSinkIfIdle();
    expect(collector.sessionCount()).toBe(0);
    expect(devtoolsProbe.isActive()).toBe(false);

    const build = vi.fn(() => ({ n: 1 }));
    devtoolsProbe.record("command", build);
    expect(build).not.toHaveBeenCalled();
  });

  it("removes the sink on its own through the 60 second sweep timer", async () => {
    const { devtoolsProbe, getCollector, ensureSinkInstalled } = await load();
    const collector = getCollector();
    collector.openSession();
    ensureSinkInstalled();
    expect(devtoolsProbe.isActive()).toBe(true);

    vi.advanceTimersByTime(30 * MINUTE_MS + 2 * MINUTE_MS);

    expect(collector.sessionCount()).toBe(0);
    expect(devtoolsProbe.isActive()).toBe(false);
  });

  it("does not remove the sink while an open session exists", async () => {
    const {
      devtoolsProbe,
      getCollector,
      ensureSinkInstalled,
      removeSinkIfIdle,
    } = await load();
    const collector = getCollector();
    collector.openSession();
    ensureSinkInstalled();

    removeSinkIfIdle();

    expect(devtoolsProbe.isActive()).toBe(true);
  });
});
