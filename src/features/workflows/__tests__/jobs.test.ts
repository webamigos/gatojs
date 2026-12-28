// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createJobRegistry } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";
import { jobs, schedules } from "../jobs";

const DIGEST = "workflows.waiting-digest-daily";

function runningSchedules(config: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "workflows", value: jobs }],
    schedules: [{ module: "workflows", value: schedules }],
    config,
  })
    .effectiveSchedules(["workflows"])
    .filter(({ id }) => id === DIGEST);
}

describe("the job of the mail about waiting records", () => {
  it("runs for one organization and takes nothing", () => {
    const { scope, payload } = jobs["workflows.waiting-digest"];

    expect(scope).toBe("organization");
    expect(payload.parse({})).toEqual({});
  });

  it("reaches nothing from Next or from the browser", () => {
    const root = path.resolve(import.meta.dirname, "../../../..");
    expect(
      fs.existsSync(
        path.join(
          root,
          "src/features/workflows/services/jobs/send-waiting-digests.ts",
        ),
      ),
    ).toBe(true);

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows/"),
      ),
    ).toEqual([]);
  });
});

describe("the schedule of the mail about waiting records", () => {
  it("is off until the project turns it on", () => {
    expect(runningSchedules({})).toEqual([]);
  });

  it("is at 8:00 on working days in the time of the organization", () => {
    expect(
      runningSchedules({
        modules: { workflows: { schedules: { [DIGEST]: { enabled: true } } } },
      }),
    ).toEqual([
      {
        id: DIGEST,
        module: "workflows",
        job: "workflows.waiting-digest",
        scope: "organization",
        cron: "0 8 * * 1-5",
        timezone: "organization",
        settings: {},
      },
    ]);
  });

  it("can run every hour in a project", () => {
    expect(
      runningSchedules({
        modules: {
          workflows: {
            schedules: { [DIGEST]: { enabled: true, cron: "0 * * * *" } },
          },
        },
      }),
    ).toMatchObject([{ cron: "0 * * * *", timezone: "organization" }]);
  });
});
