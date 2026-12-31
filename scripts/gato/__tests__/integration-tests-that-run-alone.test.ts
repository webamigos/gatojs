// @vitest-environment node
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createVitest, type TestSpecification, type Vitest } from "vitest/node";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const BUNDLE = "src/features/jobs/worker/__tests__/bundle.integration.test.ts";
const WORKER_CHECK =
  "src/features/jobs/worker/__tests__/worker-check.integration.test.ts";
const CLAIM_RACE =
  "src/features/webhooks/services/__tests__/claim-race.integration.test.ts";
const PRISMA = "src/shared/lib/__tests__/prisma.integration.test.ts";
const ADMIN_CREATE_TIMEZONE =
  "scripts/__tests__/admin-create-timezone.integration.test.ts";
const ORDINARY =
  "src/shared/lib/list/__tests__/search-text.integration.test.ts";

let vitest: Vitest;
let all: TestSpecification[];

function pathOf({ moduleId }: TestSpecification): string {
  return path.relative(repoRoot, moduleId).split(path.sep).join("/");
}

function groupOf(spec: TestSpecification) {
  const { maxWorkers, sequence } = spec.project.config;
  return { processes: maxWorkers, order: sequence.groupOrder };
}

beforeAll(async () => {
  vi.stubEnv("INTEGRATION_WORKERS", "3");
  vi.stubEnv("INTEGRATION_DATABASE_URL", "postgresql://127.0.0.1:1/shop_test");
  vi.stubEnv("INTEGRATION_REDIS_URL", "redis://127.0.0.1:1/15");
  vitest = await createVitest("test", {
    root: repoRoot,
    config: path.join(repoRoot, "vitest.integration.config.ts"),
    watch: false,
  });
  all = await vitest.globTestSpecifications();
}, 60_000);

afterAll(async () => {
  await vitest?.close();
  vi.unstubAllEnvs();
});

describe("vitest.integration.config.ts without a server that answers", () => {
  it("runs exactly five files one at a time, after all the others", () => {
    const last = Math.max(...all.map((spec) => groupOf(spec).order));
    const alone = all.filter((spec) => groupOf(spec).order === last);

    expect(alone.map(pathOf).sort()).toEqual([
      ADMIN_CREATE_TIMEZONE,
      BUNDLE,
      WORKER_CHECK,
      CLAIM_RACE,
      PRISMA,
    ]);
    expect(alone.map((spec) => groupOf(spec).processes)).toEqual([
      1, 1, 1, 1, 1,
    ]);
  });

  it("runs the others in the requested number of processes", () => {
    const ordinary = all.filter((spec) => pathOf(spec) === ORDINARY);

    expect(ordinary.map((spec) => groupOf(spec).processes)).toEqual([3]);
  });

  it("runs no file twice", () => {
    expect(new Set(all.map(pathOf)).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(200);
  });

  it.each([BUNDLE, WORKER_CHECK, CLAIM_RACE, PRISMA, ORDINARY])(
    "finds %s by its path, once",
    async (file) => {
      const found = await vitest.globTestSpecifications([file]);

      expect(found.map(pathOf)).toEqual([file]);
    },
  );

  it("tells the global setup and every process how the run looks", () => {
    const projects = [vitest.getRootProject(), ...vitest.projects];

    for (const { config } of projects) {
      expect(config.env.INTEGRATION_RUN_WORKERS).toBe("3");
      expect([undefined, "16"]).toContain(
        config.env.INTEGRATION_RUN_REDIS_DATABASES,
      );
      expect(config.env.TARGET_ENV).toBe("test");
    }
  });
});
