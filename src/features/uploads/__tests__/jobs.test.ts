// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createJobRegistry, type JobMap } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { jobs, schedules } from "../jobs";

const SCHEDULE_ID = "uploads.orphans-daily";

const defaultSettings = {
  graceHours: 24,
  maxObjectsPerRun: 10000,
  maxOrganizationsPerRun: 20,
  purgeDeletedOrganizations: true,
};

function registry(config?: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "uploads", value: jobs as unknown as JobMap }],
    schedules: [{ module: "uploads", value: schedules }],
    ...(config === undefined ? {} : { config }),
  });
}

describe("uploads job declarations", () => {
  it("declares exactly the orphans and orphans-dispatch jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual([
      "uploads.orphans",
      "uploads.orphans-dispatch",
    ]);
  });

  it("declares orphans as an organization job with 3 attempts and global concurrency 1", () => {
    const definition = jobs["uploads.orphans"];

    expect(definition.scope).toBe("organization");
    expect(definition.attempts).toBe(3);
    expect(definition.globalConcurrency).toBe(1);
  });

  it("declares orphans-dispatch as a system job with 3 attempts and global concurrency 1", () => {
    const definition = jobs["uploads.orphans-dispatch"];

    expect(definition.scope).toBe("system");
    expect(definition.attempts).toBe(3);
    expect(definition.globalConcurrency).toBe(1);
  });

  it("builds a valid job registry with the module's jobs and schedule", () => {
    expect(() => registry()).not.toThrow();
  });
});

describe("uploads.orphans payload", () => {
  const { payload } = jobs["uploads.orphans"];

  it("accepts graceHours from 1 to 8760 and a positive maxObjectsPerRun", () => {
    expect(
      payload.safeParse({ graceHours: 1, maxObjectsPerRun: 1 }).success,
    ).toBe(true);
    expect(
      payload.safeParse({ graceHours: 8760, maxObjectsPerRun: 10000 }).success,
    ).toBe(true);
  });

  it.each([
    [{ graceHours: 0, maxObjectsPerRun: 10 }],
    [{ graceHours: 8761, maxObjectsPerRun: 10 }],
    [{ graceHours: 1.5, maxObjectsPerRun: 10 }],
    [{ graceHours: "24", maxObjectsPerRun: 10 }],
    [{ graceHours: 24, maxObjectsPerRun: 0 }],
    [{ graceHours: 24, maxObjectsPerRun: -1 }],
    [{ graceHours: 24, maxObjectsPerRun: 2.5 }],
    [{ graceHours: 24 }],
    [{ maxObjectsPerRun: 10 }],
    [{}],
  ])("rejects %j", (input) => {
    expect(payload.safeParse(input).success).toBe(false);
  });
});

describe("uploads.orphans-dispatch payload", () => {
  const { payload } = jobs["uploads.orphans-dispatch"];

  it("accepts the default settings", () => {
    expect(payload.safeParse(defaultSettings).success).toBe(true);
  });

  it.each([
    [{ ...defaultSettings, graceHours: 0 }],
    [{ ...defaultSettings, graceHours: 8761 }],
    [{ ...defaultSettings, maxObjectsPerRun: 0 }],
    [{ ...defaultSettings, maxOrganizationsPerRun: 0 }],
    [{ ...defaultSettings, maxOrganizationsPerRun: 1.5 }],
    [{ ...defaultSettings, purgeDeletedOrganizations: "yes" }],
    [
      {
        graceHours: 24,
        maxObjectsPerRun: 10000,
        maxOrganizationsPerRun: 20,
      },
    ],
    [{}],
  ])("rejects %j", (input) => {
    expect(payload.safeParse(input).success).toBe(false);
  });
});

describe("uploads.orphans-daily schedule", () => {
  it("targets orphans-dispatch with cron 30 3 * * * and the default settings", () => {
    const definition = schedules[SCHEDULE_ID];

    expect(definition.job).toBe("uploads.orphans-dispatch");
    expect(definition.cron).toBe("30 3 * * *");
    expect(definition.defaultSettings).toEqual({
      graceHours: 24,
      maxObjectsPerRun: 10000,
      maxOrganizationsPerRun: 20,
      purgeDeletedOrganizations: true,
    });
  });

  it("is enabled by default", () => {
    expect(schedules[SCHEDULE_ID].enabledByDefault).toBe(true);
    expect(registry().effectiveSchedules(["uploads"])).toEqual([
      {
        id: SCHEDULE_ID,
        module: "uploads",
        job: "uploads.orphans-dispatch",
        scope: "system",
        cron: "30 3 * * *",
        timezone: "UTC",
        settings: {
          graceHours: 24,
          maxObjectsPerRun: 10000,
          maxOrganizationsPerRun: 20,
          purgeDeletedOrganizations: true,
        },
      },
    ]);
  });

  it("stays off when gato.config disables it", () => {
    const config: GatoConfig = {
      modules: {
        uploads: { schedules: { [SCHEDULE_ID]: { enabled: false } } },
      },
    };

    expect(registry(config).effectiveSchedules(["uploads"])).toEqual([]);
  });

  it("rejects settings with graceHours 0", () => {
    const result = schedules[SCHEDULE_ID].settings.safeParse({
      ...defaultSettings,
      graceHours: 0,
    });

    expect(result.success).toBe(false);
  });

  it("rejects settings without purgeDeletedOrganizations", () => {
    const result = schedules[SCHEDULE_ID].settings.safeParse({
      graceHours: 24,
      maxObjectsPerRun: 10000,
      maxOrganizationsPerRun: 20,
    });

    expect(result.success).toBe(false);
  });

  it("accepts the default settings", () => {
    expect(
      schedules[SCHEDULE_ID].settings.safeParse(defaultSettings).success,
    ).toBe(true);
  });
});
