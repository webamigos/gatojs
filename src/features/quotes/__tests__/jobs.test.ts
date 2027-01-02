// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createJobRegistry } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";
import { jobs, schedules } from "../jobs";

const DAILY = "quotes.expire-versions-daily";

function scheduled(config: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "quotes", value: jobs }],
    schedules: [{ module: "quotes", value: schedules }],
    config,
  }).effectiveSchedules(["quotes"]);
}

describe("the job that ends quotes after their last valid day", () => {
  it("runs for one organization, takes nothing and is tried five times", () => {
    expect(Object.keys(jobs)).toEqual(["quotes.expire-versions"]);
    const job = jobs["quotes.expire-versions"];
    expect(job).toMatchObject({ scope: "organization", attempts: 5 });
    expect(job.payload.parse({})).toEqual({});
  });

  it("is on by default, at 4:30 in the time of the organization", () => {
    expect(scheduled({})).toEqual([
      {
        id: DAILY,
        module: "quotes",
        job: "quotes.expire-versions",
        scope: "organization",
        cron: "30 4 * * *",
        timezone: "organization",
        settings: {},
      },
    ]);
  });

  it("can be turned off in a project", () => {
    expect(
      scheduled({
        modules: { quotes: { schedules: { [DAILY]: { enabled: false } } } },
      }),
    ).toEqual([]);
  });

  it("reaches nothing from Next or from the browser", () => {
    const root = path.resolve(import.meta.dirname, "../../../..");
    expect(
      fs.existsSync(
        path.join(root, "src/features/quotes/services/expire-versions.ts"),
      ),
    ).toBe(true);

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/quotes/"),
      ),
    ).toEqual([]);
  });
});
