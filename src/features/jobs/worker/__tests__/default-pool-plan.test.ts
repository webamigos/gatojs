// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moduleJobs } from "@/server-registry.generated";
import type { JobDefinition } from "@/shared/lib/jobs/define-jobs";
import { readJobsEnv } from "../../env";
import { planWorkerConcurrency } from "../../runtime/concurrency-plan";

describe("the worker plan of the registered jobs at the default settings", () => {
  it("has a connection for every queue", () => {
    const { JOBS_DB_POOL_MAX, JOBS_CONCURRENCY } = readJobsEnv({
      REDIS_URL: "redis://localhost:6379",
    });
    const definitions = moduleJobs.flatMap(({ value }) =>
      Object.entries<JobDefinition>(value),
    );

    const plan = planWorkerConcurrency({
      poolMax: JOBS_DB_POOL_MAX,
      jobs: Object.fromEntries(
        definitions.map(([name, { concurrency, dbConnections }]) => [
          name,
          { concurrency: concurrency ?? JOBS_CONCURRENCY, dbConnections },
        ]),
      ),
    });

    expect(plan).toMatchObject({ budget: 14, budgetBelowQueueCount: false });
  });
});
