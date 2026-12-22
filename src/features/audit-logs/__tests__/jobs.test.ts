// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createJobRegistry, type JobMap } from "@/shared/lib/jobs";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import auditLogsModule from "../module";
import enMessages from "../i18n/en.json";
import plMessages from "../i18n/pl.json";
import { jobs, schedules } from "../jobs";

const SCHEDULE_ID = "audit-logs.prune-daily";

function registry(config?: GatoConfig) {
  return createJobRegistry({
    jobs: [{ module: "audit-logs", value: jobs as unknown as JobMap }],
    schedules: [{ module: "audit-logs", value: schedules }],
    ...(config === undefined ? {} : { config }),
  });
}

function configWith(override: Record<string, unknown> | null): GatoConfig {
  return {
    modules: { "audit-logs": { schedules: { [SCHEDULE_ID]: override } } },
  };
}

describe("audit-logs job declarations", () => {
  it("declares exactly the prune, prune-accounts and prune-dispatch jobs", () => {
    expect(Object.keys(jobs).sort()).toEqual([
      "audit-logs.prune",
      "audit-logs.prune-accounts",
      "audit-logs.prune-dispatch",
    ]);
  });

  it("declares prune as an organization job with 3 attempts and global concurrency 1", () => {
    const definition = jobs["audit-logs.prune"];

    expect(definition.scope).toBe("organization");
    expect(definition.attempts).toBe(3);
    expect(definition.globalConcurrency).toBe(1);
  });

  it("declares prune-dispatch as a system job with 3 attempts and global concurrency 1", () => {
    const definition = jobs["audit-logs.prune-dispatch"];

    expect(definition.scope).toBe("system");
    expect(definition.attempts).toBe(3);
    expect(definition.globalConcurrency).toBe(1);
  });

  it("declares prune-accounts as a system job with 3 attempts and global concurrency 1", () => {
    const definition = jobs["audit-logs.prune-accounts"];

    expect(definition.scope).toBe("system");
    expect(definition.attempts).toBe(3);
    expect(definition.globalConcurrency).toBe(1);
  });

  it.each([
    ["audit-logs.prune"],
    ["audit-logs.prune-accounts"],
    ["audit-logs.prune-dispatch"],
  ] as const)("%s accepts olderThanDays from 1 to 3650", (name) => {
    const { payload } = jobs[name];

    expect(payload.safeParse({ olderThanDays: 1 }).success).toBe(true);
    expect(payload.safeParse({ olderThanDays: 365 }).success).toBe(true);
    expect(payload.safeParse({ olderThanDays: 3650 }).success).toBe(true);
  });

  it.each([
    ["audit-logs.prune"],
    ["audit-logs.prune-accounts"],
    ["audit-logs.prune-dispatch"],
  ] as const)("%s rejects an invalid olderThanDays", (name) => {
    const { payload } = jobs[name];

    expect(payload.safeParse({ olderThanDays: 0 }).success).toBe(false);
    expect(payload.safeParse({ olderThanDays: -5 }).success).toBe(false);
    expect(payload.safeParse({ olderThanDays: 3651 }).success).toBe(false);
    expect(payload.safeParse({ olderThanDays: 1.5 }).success).toBe(false);
    expect(payload.safeParse({ olderThanDays: "30" }).success).toBe(false);
    expect(payload.safeParse({}).success).toBe(false);
  });

  it("builds a valid job registry with the module's jobs and schedule", () => {
    expect(() => registry()).not.toThrow();
  });
});

describe("audit-logs.prune-daily schedule", () => {
  it("targets the prune-dispatch job with cron 0 3 * * *", () => {
    const definition = schedules[SCHEDULE_ID];

    expect(definition.job).toBe("audit-logs.prune-dispatch");
    expect(definition.cron).toBe("0 3 * * *");
    expect(definition.defaultSettings).toEqual({ olderThanDays: 365 });
  });

  it("is disabled by default", () => {
    expect(schedules[SCHEDULE_ID].enabledByDefault).toBe(false);
    expect(registry().effectiveSchedules(["audit-logs"])).toEqual([]);
  });

  it("is enabled by a gato.config override with the default settings", () => {
    const effective = registry(
      configWith({ enabled: true }),
    ).effectiveSchedules(["audit-logs"]);

    expect(effective).toEqual([
      {
        id: SCHEDULE_ID,
        module: "audit-logs",
        job: "audit-logs.prune-dispatch",
        scope: "system",
        cron: "0 3 * * *",
        timezone: "UTC",
        settings: { olderThanDays: 365 },
      },
    ]);
  });

  it("takes olderThanDays from a gato.config settings override", () => {
    const effective = registry(
      configWith({ enabled: true, settings: { olderThanDays: 30 } }),
    ).effectiveSchedules(["audit-logs"]);

    expect(effective[0]?.settings).toEqual({ olderThanDays: 30 });
  });

  it("stays off when the override disables it explicitly", () => {
    const effective = registry(
      configWith({ enabled: false }),
    ).effectiveSchedules(["audit-logs"]);

    expect(effective).toEqual([]);
  });
});

describe("audit-logs module manifest for retention", () => {
  it("declares the audit-log.pruned action with a label key present in both locales", () => {
    const declared = auditLogsModule.auditActions?.find(
      (entry) => entry.action === "audit-log.pruned",
    );

    expect(declared).toBeDefined();
    const labelKey = declared?.labelKey ?? "";
    expect(labelKey).not.toBe("");
    const en = enMessages as Record<string, string>;
    const pl = plMessages as Record<string, string>;
    expect(typeof en[labelKey]).toBe("string");
    expect(en[labelKey]?.length).toBeGreaterThan(0);
    expect(typeof pl[labelKey]).toBe("string");
    expect(pl[labelKey]?.length).toBeGreaterThan(0);
  });

  it("labels the SYSTEM channel badge as System in English", () => {
    expect((enMessages as Record<string, string>)["badge-system"]).toBe(
      "System",
    );
  });

  it("labels the SYSTEM channel badge in Polish", () => {
    const label = (plMessages as Record<string, string>)["badge-system"];

    expect(typeof label).toBe("string");
    expect(label?.length).toBeGreaterThan(0);
  });
});
