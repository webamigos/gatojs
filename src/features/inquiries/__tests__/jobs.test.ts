// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createJobRegistry } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { jobs, schedules } from "../jobs";

const DAILY = "inquiries.prune-daily";

function scheduled(config: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "inquiries", value: jobs }],
    schedules: [{ module: "inquiries", value: schedules }],
    config,
  }).effectiveSchedules(["inquiries"]);
}

describe("the job that deletes old inquiries", () => {
  it("runs for one organization, takes nothing and is tried five times", () => {
    expect(Object.keys(jobs)).toEqual(["inquiries.prune"]);
    const job = jobs["inquiries.prune"];
    expect(job).toMatchObject({ scope: "organization", attempts: 5 });
    expect(job.payload.parse({})).toEqual({});
  });

  it("is on by default, at 4:45 in the time of the organization", () => {
    expect(scheduled({})).toEqual([
      {
        id: DAILY,
        module: "inquiries",
        job: "inquiries.prune",
        scope: "organization",
        cron: "45 4 * * *",
        timezone: "organization",
        settings: {},
      },
    ]);
  });

  it("can be turned off in a project", () => {
    expect(
      scheduled({
        modules: { inquiries: { schedules: { [DAILY]: { enabled: false } } } },
      }),
    ).toEqual([]);
  });
});
