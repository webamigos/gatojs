// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const installSpy = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/devtools/probe", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/devtools/probe")>();
  installSpy.mockImplementation(actual.installDevtoolsSink);
  return { ...actual, installDevtoolsSink: installSpy };
});

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

async function load() {
  const instance = await import("../instance");
  const probe = await import("@/shared/lib/devtools/probe");
  return { ...instance, devtoolsProbe: probe.devtoolsProbe };
}

beforeEach(() => {
  vi.resetModules();
  warn.mockClear();
  installSpy.mockClear();
  headersMock.mockImplementation(() => {
    throw new Error("outside a request scope");
  });
});

afterEach(async () => {
  const { removeDevtoolsSink } = await import("@/shared/lib/devtools/probe");
  removeDevtoolsSink();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  vi.unstubAllEnvs();
});

describe("ensureSinkInstalled", () => {
  it("installs the sink once however often it is called", async () => {
    const { getCollector, ensureSinkInstalled } = await load();
    getCollector().openSession();

    ensureSinkInstalled();
    ensureSinkInstalled();
    ensureSinkInstalled();

    expect(installSpy).toHaveBeenCalledTimes(1);
  });

  it("installs again after the sink was removed", async () => {
    const { getCollector, ensureSinkInstalled, removeSinkIfIdle } =
      await load();
    getCollector();
    ensureSinkInstalled();
    removeSinkIfIdle();

    ensureSinkInstalled();

    expect(installSpy).toHaveBeenCalledTimes(2);
  });
});

describe("GATO_DEVTOOLS_SQL_PARAMS", () => {
  it("keeps query params when set to true", async () => {
    vi.stubEnv("GATO_DEVTOOLS_SQL_PARAMS", "true");
    const { getCollector, ensureSinkInstalled, devtoolsProbe } = await load();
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
    expect(entries[0].data).toEqual({
      sql: "select 1",
      durationMs: 1,
      target: null,
      params: [7],
    });
  });

  it("drops query params when set to false", async () => {
    vi.stubEnv("GATO_DEVTOOLS_SQL_PARAMS", "false");
    const { getCollector, ensureSinkInstalled, devtoolsProbe } = await load();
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
    expect(entries[0].data).toEqual({
      sql: "select 1",
      durationMs: 1,
      target: null,
    });
  });
});

describe("logging", () => {
  it("warns once with the kind for an unknown kind however often it arrives", async () => {
    const { getCollector, ensureSinkInstalled, devtoolsProbe } = await load();
    const collector = getCollector();
    collector.openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("nope", () => ({ n: 1 }));
    devtoolsProbe.record("nope", () => ({ n: 2 }));
    await collector.settled();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("Dev console dropped an unknown kind", {
      kind: "nope",
    });
  });

  it("warns with the kind when the sink fails", async () => {
    const { getCollector, ensureSinkInstalled, devtoolsProbe } = await load();
    getCollector().openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("command", () => {
      throw new Error("cannot build");
    });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("Dev console sink failed", {
      kind: "command",
    });
  });

  it("does not warn for a normal entry", async () => {
    const { getCollector, ensureSinkInstalled, devtoolsProbe } = await load();
    const collector = getCollector();
    collector.openSession();
    ensureSinkInstalled();

    devtoolsProbe.record("command", () => ({ n: 1 }));
    await collector.settled();

    expect(warn).not.toHaveBeenCalled();
  });
});
