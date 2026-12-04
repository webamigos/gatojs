import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { Queue } from "bullmq";
import { project } from "../src/shared/config/project";
import { E2E_ADMIN } from "./env";
import { signInThroughApi } from "./helpers";

const sourceRoot = path.resolve(process.cwd(), "src/features");
const jobsInstalled = existsSync(path.join(sourceRoot, "jobs"));
const auditLogsInstalled = existsSync(path.join(sourceRoot, "audit-logs"));

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const JOBS_PREFIX = process.env.JOBS_PREFIX ?? project.slug;
const COMPLETION_TIMEOUT_MS = 30_000;

const ORPHANS = {
  scheduleId: "uploads.orphans-daily",
  job: "uploads.orphans-dispatch",
};
const PRUNE = {
  scheduleId: "jobs.outbox-prune-daily",
  job: "jobs.outbox-prune",
};

async function completedCount(job: string): Promise<number> {
  const queue = new Queue(job, {
    connection: { url: REDIS_URL },
    prefix: JOBS_PREFIX,
  });
  try {
    const counts = await queue.getJobCounts("completed");
    return counts.completed ?? 0;
  } finally {
    await queue.close();
  }
}

test.describe("jobs admin page: AUTH_PUBLIC_SIGNUP=false, MULTI_ORG=false", () => {
  test.skip(!jobsInstalled, "the jobs module is not installed");

  test("the admin runs a schedule now and the worker completes the job", async ({
    page,
    baseURL,
  }) => {
    await signInThroughApi(page, baseURL!, E2E_ADMIN.email, E2E_ADMIN.password);

    await page.goto("/en/admin/jobs");
    await expect(page.getByText(/No worker is running/)).toHaveCount(0, {
      timeout: 20_000,
    });

    const orphansListed =
      (await page.getByText(ORPHANS.scheduleId).count()) > 0;
    const target = orphansListed ? ORPHANS : PRUNE;
    const before = await completedCount(target.job);

    await page
      .getByRole("row")
      .filter({ hasText: target.scheduleId })
      .getByRole("button", { name: "Run now" })
      .click();

    await expect
      .poll(() => completedCount(target.job), {
        timeout: COMPLETION_TIMEOUT_MS,
      })
      .toBeGreaterThanOrEqual(before + 1);

    if (auditLogsInstalled) {
      await page.goto("/en/audit-log");
      await expect(
        page
          .getByRole("table")
          .getByRole("row")
          .filter({
            hasText: /job\.triggered|triggered/i,
          }),
      ).not.toHaveCount(0);
    }
  });
});
