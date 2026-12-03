// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  gatoConfig,
  moduleJobs,
  moduleSchedules,
  moduleSubscribers,
} from "@/server-registry.generated";
import { createJobRegistry } from "../registry";

interface StateManifests {
  [name: string]: { manifest: { requires?: string[] } };
}

function modulesFromGatoState() {
  const state = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), ".gato/state.json"), "utf8"),
  ) as { modules: StateManifests; projectModules?: StateManifests };
  return Object.entries({
    ...state.modules,
    ...state.projectModules,
  }).map(([key, { manifest }]) => ({ key, requires: manifest.requires }));
}

describe("job declarations of the generated server registry", () => {
  it("build a job registry without an error", () => {
    expect(() =>
      createJobRegistry({ jobs: moduleJobs, schedules: moduleSchedules }),
    ).not.toThrow();
  });

  it.skipIf(fs.existsSync(path.join(process.cwd(), "src/gato.config.ts")))(
    "export the project config, an empty object in a repository without src/gato.config.ts",
    () => {
      expect(gatoConfig).toEqual({});
    },
  );

  it("build a job registry with the exported config without an error", () => {
    expect(gatoConfig).toBeDefined();
    expect(() =>
      createJobRegistry({
        jobs: moduleJobs,
        schedules: moduleSchedules,
        config: gatoConfig,
      }),
    ).not.toThrow();
  });

  it("build a job registry with the real subscribers and modules without an error", () => {
    expect(() =>
      createJobRegistry({
        jobs: moduleJobs,
        schedules: moduleSchedules,
        subscribers: moduleSubscribers,
        modules: modulesFromGatoState(),
        config: gatoConfig,
      }),
    ).not.toThrow();
  });

  it("are lists of module entries", () => {
    expect(Array.isArray(moduleJobs)).toBe(true);
    expect(Array.isArray(moduleSchedules)).toBe(true);
    for (const entry of [...moduleJobs, ...moduleSchedules] as unknown[]) {
      expect(entry).toEqual({
        module: expect.any(String),
        value: expect.any(Object),
      });
    }
  });
});
