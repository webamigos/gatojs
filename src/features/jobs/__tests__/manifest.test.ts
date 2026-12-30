// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const hasGatoManifest = existsSync(
  path.join(repoRoot, "gato/modules/jobs.json"),
);

const envEntrySchema = z.object({
  name: z.string(),
  example: z.string(),
  required: z.boolean(),
  selfhostExample: z.string().optional(),
});

const manifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  requiresCore: z.string().optional(),
  description: z.string(),
  requires: z.array(z.string()),
  files: z.array(z.string()),
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
  env: z.array(envEntrySchema),
  schemaRelations: z.array(z.object({ model: z.string(), field: z.string() })),
  compose: z.string().nullable().optional(),
  selfhostCompose: z.string().nullable().optional(),
  ciSteps: z.string().nullable().optional(),
  scripts: z.record(z.string(), z.string()).nullable().optional(),
  verify: z.string().nullable().optional(),
});

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(path.join(repoRoot, relativePath), "utf8"));
}

const manifest = () => manifestSchema.parse(readJson("gato/modules/jobs.json"));
const rootPackage = () => packageSchema.parse(readJson("package.json"));

describe.skipIf(!hasGatoManifest)("gato/modules/jobs.json", () => {
  it("is the jobs module 0.15.17 for core >=0.104.0 with no required modules", () => {
    expect(manifest()).toMatchObject({
      name: "jobs",
      version: "0.15.17",
      requiresCore: ">=0.104.0",
      description:
        "Background jobs and schedules on BullMQ and Redis: outbox, worker image, dashboard and admin page",
      requires: [],
    });
  });

  it("owns the schema, the feature directory, the worker image and the Compose and CI files", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/jobs.prisma",
      "src/features/jobs/**",
      "src/app/[locale]/(app)/admin/jobs/**",
      "docker/worker.Dockerfile",
      "docker/jobs.compose.yml",
      "docker/jobs.selfhost.compose.yml",
      "ci/jobs.integration-steps.yml",
    ]);
  });

  it("pins bullmq, ioredis, cron-parser, express and bull-board exactly", () => {
    expect(manifest().dependencies).toEqual({
      "@bull-board/api": "9.15.1",
      "@bull-board/express": "9.15.1",
      bullmq: "6.9.3",
      "cron-parser": "5.12.0",
      express: "5.3.0",
      ioredis: "6.2.0",
    });
  });

  it("pins esbuild 0.28.2 and @types/express 5.0.6 exactly as dev dependencies", () => {
    expect(manifest().devDependencies).toEqual({
      "@types/express": "5.0.6",
      esbuild: "0.28.2",
    });
  });

  it("uses no range operator in any pin", () => {
    const { dependencies, devDependencies } = manifest();
    for (const version of [
      ...Object.values(dependencies),
      ...Object.values(devDependencies),
    ]) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it("pins the same versions as the root package.json", () => {
    const { dependencies, devDependencies } = rootPackage();

    expect(dependencies.bullmq).toBe("6.9.3");
    expect(dependencies.ioredis).toBe("6.2.0");
    expect(dependencies.express).toBe("5.3.0");
    expect(dependencies["@bull-board/api"]).toBe("9.15.1");
    expect(dependencies["@bull-board/express"]).toBe("9.15.1");
    expect(devDependencies.esbuild).toBe("0.28.2");
    expect(devDependencies["@types/express"]).toBe("5.0.6");
    expect(manifest().dependencies.bullmq).toBe(dependencies.bullmq);
    expect(manifest().dependencies.ioredis).toBe(dependencies.ioredis);
    expect(manifest().devDependencies.esbuild).toBe(devDependencies.esbuild);
  });

  it("declares the environment variables of the spec in order", () => {
    expect(manifest().env.map(({ name }) => name)).toEqual([
      "REDIS_URL",
      "REDIS_PASSWORD",
      "JOBS_CONCURRENCY",
      "JOBS_PREFIX",
      "JOBS_SHUTDOWN_TIMEOUT_MS",
      "JOBS_WORKER_PORT",
      "JOBS_DB_POOL_MAX",
      "JOBS_MAX_ENVELOPE_BYTES",
      "JOBS_DASHBOARD_USER",
      "JOBS_DASHBOARD_PASSWORD",
      "JOBS_DASHBOARD_READ_ONLY",
    ]);
  });

  it("requires REDIS_URL with the local and self-hosted examples", () => {
    expect(manifest().env[0]).toEqual({
      name: "REDIS_URL",
      example: "redis://localhost:6379",
      selfhostExample: "redis://redis:6379",
      required: true,
    });
  });

  it("makes every variable other than REDIS_URL optional", () => {
    expect(
      manifest()
        .env.filter(({ required }) => required)
        .map(({ name }) => name),
    ).toEqual(["REDIS_URL"]);
  });

  it("documents the defaults as examples", () => {
    const examples = Object.fromEntries(
      manifest().env.map(({ name, example }) => [name, example]),
    );

    expect(examples).toMatchObject({
      REDIS_PASSWORD: "",
      JOBS_CONCURRENCY: "5",
      JOBS_SHUTDOWN_TIMEOUT_MS: "25000",
      JOBS_WORKER_PORT: "3100",
      JOBS_DB_POOL_MAX: "20",
      JOBS_MAX_ENVELOPE_BYTES: "65536",
      JOBS_DASHBOARD_USER: "",
      JOBS_DASHBOARD_PASSWORD: "",
      JOBS_DASHBOARD_READ_ONLY: "true",
    });
  });

  it("relates JobOutbox and JobOrganizationSlot rows to their organization", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "jobOutbox JobOutbox[]" },
      {
        model: "Organization",
        field: "jobOrganizationSlots JobOrganizationSlot[]",
      },
    ]);
  });

  it("points compose, selfhost compose and CI steps at the module's own files", () => {
    const { compose, selfhostCompose, ciSteps } = manifest();

    expect([compose, selfhostCompose, ciSteps]).toEqual([
      "docker/jobs.compose.yml",
      "docker/jobs.selfhost.compose.yml",
      "ci/jobs.integration-steps.yml",
    ]);
  });

  it("declares the worker and purge scripts", () => {
    expect(manifest().scripts).toStrictEqual({
      "worker:dev": "tsx src/features/jobs/worker/build.ts --dev",
      "worker:build": "tsx src/features/jobs/worker/build.ts",
      "worker:start": "node --env-file-if-exists=.env .worker/worker.mjs",
      "worker:check":
        "node --env-file-if-exists=.env.example --env-file-if-exists=.env .worker/worker.mjs --check",
      "jobs:purge":
        "tsx --env-file-if-exists=.env src/features/jobs/worker/purge-cli.ts",
    });
  });

  it("verifies the module by building and checking the worker bundle", () => {
    expect(manifest().verify).toBe(
      "npm run worker:build && npm run worker:check",
    );
  });
});

describe(".gitignore", () => {
  it("ignores the worker bundle directory", () => {
    const lines = readFileSync(path.join(repoRoot, ".gitignore"), "utf8")
      .split("\n")
      .map((line) => line.trim());

    expect(
      lines.some((line) => line === ".worker/" || line === "/.worker/"),
    ).toBe(true);
  });
});
