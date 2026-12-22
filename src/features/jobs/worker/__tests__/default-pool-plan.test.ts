// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moduleJobs } from "@/server-registry.generated";
import type { JobDefinition } from "@/shared/lib/jobs/define-jobs";
import { readJobsEnv } from "../../env";
import { planWorkerConcurrency } from "../../runtime/concurrency-plan";

const BUILT_IN_MODULES = ["audit-logs", "jobs", "uploads", "webhooks"];

function planAtDefaults(projectJobs: Record<string, number> = {}) {
  const { JOBS_DB_POOL_MAX, JOBS_CONCURRENCY } = readJobsEnv({
    REDIS_URL: "redis://localhost:6379",
  });
  const definitions = moduleJobs
    .filter(({ module }) => BUILT_IN_MODULES.includes(module))
    .flatMap(({ value }) => Object.entries<JobDefinition>(value));
  return planWorkerConcurrency({
    poolMax: JOBS_DB_POOL_MAX,
    jobs: {
      ...Object.fromEntries(
        definitions.map(([name, { concurrency, dbConnections }]) => [
          name,
          { concurrency: concurrency ?? JOBS_CONCURRENCY, dbConnections },
        ]),
      ),
      ...projectJobs,
    },
  });
}

describe("the worker plan of the built-in jobs at the default settings", () => {
  it("has a connection for every queue", () => {
    expect(planAtDefaults()).toMatchObject({
      budget: 18,
      budgetBelowQueueCount: false,
    });
  });

  it("still has a connection for every queue after a project adds three jobs", () => {
    const plan = planAtDefaults({
      "project.first": 1,
      "project.second": 1,
      "project.third": 1,
    });

    expect(plan).toMatchObject({
      budget: 18,
      budgetBelowQueueCount: false,
      jobs: {
        "project.first": { requested: 1, effective: 1 },
        "project.second": { requested: 1, effective: 1 },
        "project.third": { requested: 1, effective: 1 },
      },
    });
  });
});
