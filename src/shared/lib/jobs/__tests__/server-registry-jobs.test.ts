// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moduleJobs, moduleSchedules } from "@/server-registry.generated";
import { createJobRegistry } from "../registry";

describe("job declarations of the generated server registry", () => {
  it("build a job registry without an error", () => {
    expect(() =>
      createJobRegistry({ jobs: moduleJobs, schedules: moduleSchedules }),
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
