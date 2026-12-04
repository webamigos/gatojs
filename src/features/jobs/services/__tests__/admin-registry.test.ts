// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { state } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown> },
}));

vi.mock("@/server-registry.generated", async () => {
  const { defineJobs } = await import("@/shared/lib/jobs/define-jobs");
  const job = () => ({
    scope: "system" as const,
    payload: z.object({}),
    run: () => undefined,
  });
  return {
    get gatoConfig() {
      return state.config;
    },
    modules: [{ key: "alpha" }, { key: "beta" }, { key: "gamma" }],
    moduleJobs: [
      {
        module: "alpha",
        value: defineJobs({ "alpha.one": job(), "alpha.two": job() }),
      },
      { module: "beta", value: defineJobs({ "beta.three": job() }) },
      { module: "gamma", value: defineJobs({ "gamma.off": job() }) },
    ],
    moduleSchedules: [],
    moduleSubscribers: [],
  };
});

import { adminJobRegistry } from "../admin-registry";

beforeEach(() => {
  state.config = { modules: { gamma: { enabled: false } } };
});

describe("adminJobRegistry", () => {
  it("lists every job name of the enabled modules in registration order", () => {
    expect(adminJobRegistry().jobNames).toEqual([
      "alpha.one",
      "alpha.two",
      "beta.three",
    ]);
  });

  it("excludes the jobs of a disabled module", () => {
    expect(adminJobRegistry().jobNames).not.toContain("gamma.off");
    expect(adminJobRegistry().registry.job("gamma.off")).toBeUndefined();
  });

  it("lists the enabled modules only", () => {
    expect(adminJobRegistry().enabledModules).toEqual(["alpha", "beta"]);
  });

  it("falls back to UTC when the config has no timezone", () => {
    expect(adminJobRegistry().appTimezone).toBe("UTC");
  });

  it("uses the configured timezone when set", () => {
    state.config = { timezone: "Europe/Warsaw" };

    expect(adminJobRegistry().appTimezone).toBe("Europe/Warsaw");
  });

  it("lists all jobs when nothing is disabled", () => {
    state.config = {};

    expect(adminJobRegistry().jobNames).toEqual([
      "alpha.one",
      "alpha.two",
      "beta.three",
      "gamma.off",
    ]);
  });
});
