import { fc } from "@fast-check/vitest";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import vitestConfig from "../../vitest.config";

// WHY: under jsdom Vite rewrites new URL("…", import.meta.url) to the page origin, so this file compares disk paths.
const vitestConfigDir = resolve(import.meta.dirname, "../..");

let globalConfigBeforeTest = fc.readConfigureGlobal();

const seedAfterLoadingSetup = async (worker: string | undefined) => {
  fc.resetConfigureGlobal();
  vi.stubEnv("STRYKER_MUTATOR_WORKER", worker);
  vi.resetModules();
  await import("../../vitest.setup");
  return fc.readConfigureGlobal().seed;
};

beforeEach(() => {
  globalConfigBeforeTest = fc.readConfigureGlobal();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  fc.configureGlobal(globalConfigBeforeTest);
});

describe("vitest.setup.ts", () => {
  it("Vitest ładuje plik ustawień przed każdym plikiem testów", () => {
    const setupFiles = [vitestConfig.test?.setupFiles ?? []].flat();

    expect(setupFiles.map((file) => resolve(vitestConfigDir, file))).toContain(
      join(vitestConfigDir, "vitest.setup.ts"),
    );
  });

  it("w procesie Strykera 0 ustawia seed fast-check 42", async () => {
    expect(await seedAfterLoadingSetup("0")).toBe(42);
  });

  it("procesy Strykera 0 i 3 startujące w innym czasie dostają ten sam seed 42", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const seedInWorker0 = await seedAfterLoadingSetup("0");
    vi.setSystemTime(new Date("2031-07-15T12:34:56.789Z"));
    const seedInWorker3 = await seedAfterLoadingSetup("3");

    expect([seedInWorker0, seedInWorker3]).toEqual([42, 42]);
  });

  it("ponowne załadowanie w procesie Strykera 1 daje ten sam seed 42", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const seedOnFirstLoad = await seedAfterLoadingSetup("1");
    vi.setSystemTime(new Date("2031-07-15T12:34:56.789Z"));
    const seedOnSecondLoad = await seedAfterLoadingSetup("1");

    expect([seedOnFirstLoad, seedOnSecondLoad]).toEqual([42, 42]);
  });

  it("bez STRYKER_MUTATOR_WORKER nie ustawia seeda, więc fast-check losuje go przy każdym przebiegu", async () => {
    expect(await seedAfterLoadingSetup(undefined)).toBeUndefined();
  });

  it("sets LOG_LEVEL=silent when neither LOG_LEVEL nor TEST_LOG_LEVEL is set", async () => {
    vi.stubEnv("LOG_LEVEL", undefined);
    vi.stubEnv("TEST_LOG_LEVEL", undefined);
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("ignores a LOG_LEVEL=info coming from an env file when TEST_LOG_LEVEL is not set", async () => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("TEST_LOG_LEVEL", undefined);
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("uses TEST_LOG_LEVEL=debug as the logger level", async () => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("TEST_LOG_LEVEL", "debug");
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("debug");
  });

  it("uses TEST_LOG_LEVEL=warn when LOG_LEVEL is not set", async () => {
    vi.stubEnv("LOG_LEVEL", undefined);
    vi.stubEnv("TEST_LOG_LEVEL", "warn");
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("warn");
  });
});
