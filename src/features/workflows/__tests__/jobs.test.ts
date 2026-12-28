// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createJobRegistry } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";
import { jobs, schedules } from "../jobs";

const DIGEST = "workflows.waiting-digest-daily";
const EXPIRY = "workflows.expire-overdue";

function scheduled(config: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "workflows", value: jobs }],
    schedules: [{ module: "workflows", value: schedules }],
    config,
  }).effectiveSchedules(["workflows"]);
}

function runningSchedules(config: GatoConfig, schedule = DIGEST) {
  return scheduled(config).filter(({ id }) => id === schedule);
}

function turnedOn(schedule: string, cron?: string): GatoConfig {
  return {
    modules: {
      workflows: { schedules: { [schedule]: { enabled: true, cron } } },
    },
  };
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

describe("the job of the automatic transitions", () => {
  it("runs for one organization and takes nothing", () => {
    expect(jobs).toMatchObject({
      "workflows.expire": { scope: "organization" },
    });
    const { payload } = jobs["workflows.expire"];
    expect(payload.parse({})).toEqual({});
  });

  it("is in a file that the check of the worker reads", () => {
    expect(
      fs.existsSync(
        path.resolve(import.meta.dirname, "../services/jobs/expire-overdue.ts"),
      ),
    ).toBe(true);
  });
});

describe("the schedule of the automatic transitions", () => {
  it("is known, and is off until the project turns it on", () => {
    expect(Object.keys(schedules).toSorted()).toEqual([EXPIRY, DIGEST]);
    expect(scheduled({})).toEqual([]);
  });

  it("is four times a day in the time of the organization", () => {
    expect(runningSchedules(turnedOn(EXPIRY), EXPIRY)).toEqual([
      {
        id: EXPIRY,
        module: "workflows",
        job: "workflows.expire",
        scope: "organization",
        cron: "20 */6 * * *",
        timezone: "organization",
        settings: {},
      },
    ]);
  });

  it.each([
    [EXPIRY, DIGEST],
    [DIGEST, EXPIRY],
  ])("is turned on apart from the other one: %s", (on, off) => {
    expect(runningSchedules(turnedOn(on), on)).toHaveLength(1);
    expect(runningSchedules(turnedOn(on), off)).toEqual([]);
  });
});
