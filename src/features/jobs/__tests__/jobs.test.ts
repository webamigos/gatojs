// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  createJobRegistry,
  type JobMap,
  type JobRuntime,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

vi.hoisted(() => {
  process.env.REDIS_URL = "redis://redis.example:6390";
  process.env.JOBS_PREFIX = "jobs_unit_prefix";
});

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

const purgeOrganizationJobs = vi.hoisted(() => vi.fn());

vi.mock("../runtime/purge-organization", () => ({ purgeOrganizationJobs }));

import {
  jobRuntimes,
  moduleJobs,
  moduleSchedules,
} from "@/server-registry.generated";
import { jobRuntime } from "../job-runtime";
import { jobs, schedules } from "../jobs";
import jobsModule from "../module";

describe("jobs module declarations", () => {
  it("declares jobs.outbox-prune as a system job with three attempts and one global run", () => {
    expect(jobs["jobs.outbox-prune"]).toMatchObject({
      scope: "system",
      attempts: 3,
      globalConcurrency: 1,
    });
  });

  it("takes an empty payload for jobs.outbox-prune", () => {
    expect(jobs["jobs.outbox-prune"].payload.safeParse({})).toEqual({
      success: true,
      data: {},
    });
  });

  it("schedules jobs.outbox-prune daily at 04:15, enabled by default", () => {
    expect(schedules["jobs.outbox-prune-daily"]).toStrictEqual({
      job: "jobs.outbox-prune",
      cron: "15 4 * * *",
      enabledByDefault: true,
    });
  });

  it("declares the prune, purge-organization and organization-schedules-tick jobs and their schedules", () => {
    expect(Object.keys(jobs).sort()).toEqual([
      "jobs.organization-schedules-tick",
      "jobs.outbox-prune",
      "jobs.purge-organization",
    ]);
    expect(Object.keys(schedules).sort()).toEqual([
      "jobs.organization-schedules-tick-minutely",
      "jobs.outbox-prune-daily",
    ]);
  });

  it("declares jobs.organization-schedules-tick as a system job with an empty payload", () => {
    expect(jobs["jobs.organization-schedules-tick"]).toMatchObject({
      scope: "system",
    });
    expect(
      jobs["jobs.organization-schedules-tick"].payload.safeParse({}),
    ).toEqual({ success: true, data: {} });
  });

  it("schedules jobs.organization-schedules-tick every minute in UTC, enabled by default", () => {
    expect(
      schedules["jobs.organization-schedules-tick-minutely"],
    ).toStrictEqual({
      job: "jobs.organization-schedules-tick",
      cron: "* * * * *",
      timezone: "UTC",
      enabledByDefault: true,
    });
  });

  it("declares jobs.purge-organization as a system job", () => {
    expect(jobs["jobs.purge-organization"]).toMatchObject({ scope: "system" });
  });

  it("takes the removed organization id as the jobs.purge-organization payload", () => {
    expect(
      jobs["jobs.purge-organization"].payload.safeParse({
        removedOrganizationId: "org-a",
      }),
    ).toEqual({ success: true, data: { removedOrganizationId: "org-a" } });
  });

  it.each([
    ["an empty payload", {}],
    ["a numeric id", { removedOrganizationId: 7 }],
    ["a null id", { removedOrganizationId: null }],
    ["a payload without the removed id", { organizationId: "org-a" }],
  ])("rejects %s for jobs.purge-organization", (_label, payload) => {
    expect(
      jobs["jobs.purge-organization"].payload.safeParse(payload).success,
    ).toBe(false);
  });

  it("is the module jobs with the admin navigation entry and route", () => {
    expect(jobsModule).toMatchObject({
      key: "jobs",
      nav: [{ id: "jobs.admin", href: "/admin/jobs" }],
      routePrefixes: ["/admin/jobs"],
    });
  });
});

describe("jobs.purge-organization run", () => {
  const context = {} as Parameters<
    (typeof jobs)["jobs.purge-organization"]["run"]
  >[1];

  it("purges the removed organization's jobs under the configured prefix and Redis", async () => {
    purgeOrganizationJobs.mockResolvedValue(undefined);

    await jobs["jobs.purge-organization"].run(
      { removedOrganizationId: "org-a" },
      context,
    );

    expect(purgeOrganizationJobs).toHaveBeenCalledTimes(1);
    const [input] = purgeOrganizationJobs.mock.calls[0] as [
      { organizationId: string; prefix: string; connection: { url: string } },
    ];
    expect(input.organizationId).toBe("org-a");
    expect(input.prefix).toBe("jobs_unit_prefix");
    expect(input.connection.url).toBe("redis://redis.example:6390");
  });

  it("fails when the purge fails so the job is retried", async () => {
    purgeOrganizationJobs.mockRejectedValue(new Error("redis down"));

    await expect(
      jobs["jobs.purge-organization"].run(
        { removedOrganizationId: "org-a" },
        context,
      ),
    ).rejects.toThrow("redis down");
  });
});

describe("jobs in the generated server registry", () => {
  const registeredJobs = moduleJobs as readonly ModuleEntry<JobMap>[];
  const registeredSchedules =
    moduleSchedules as readonly ModuleEntry<ScheduleMap>[];
  const registeredRuntimes = jobRuntimes as readonly JobRuntime[];

  it("lists the jobs module's jobs and schedules", () => {
    expect(registeredJobs.map(({ module }) => module)).toContain("jobs");
    expect(registeredSchedules.map(({ module }) => module)).toContain("jobs");
  });

  it("registers jobs.purge-organization as a system job of the jobs module", () => {
    const registry = createJobRegistry({
      jobs: registeredJobs,
      schedules: registeredSchedules,
    });

    expect(registry.job("jobs.purge-organization")).toMatchObject({
      name: "jobs.purge-organization",
      module: "jobs",
    });
  });

  it("builds a registry that knows jobs.outbox-prune and its schedule", () => {
    const registry = createJobRegistry({
      jobs: registeredJobs,
      schedules: registeredSchedules,
    });

    expect(registry.job("jobs.outbox-prune")).toMatchObject({
      name: "jobs.outbox-prune",
      module: "jobs",
    });
    expect(
      registry
        .effectiveSchedules(["jobs"])
        .find(({ id }) => id === "jobs.outbox-prune-daily"),
    ).toMatchObject({
      job: "jobs.outbox-prune",
      scope: "system",
      cron: "15 4 * * *",
    });
  });

  it("registers the outbox job runtime", () => {
    expect(registeredRuntimes).toContain(jobRuntime);
  });
});
