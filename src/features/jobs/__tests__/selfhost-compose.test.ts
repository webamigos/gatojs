// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { project } from "@/shared/config/project";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const MODULE_COMPOSE = "docker/jobs.selfhost.compose.yml";
const GENERATED_COMPOSE = "docker-compose.selfhost.yml";

const hasJobsCompose = existsSync(path.join(repoRoot, MODULE_COMPOSE));
const hasJobsModule =
  existsSync(path.join(repoRoot, "src/features/jobs/module.ts")) &&
  hasJobsCompose;

const EXPECTED_IMAGE = `\${WORKER_IMAGE:-${project.slug}-worker:local}`;
const EXPECTED_PROBE = "http://127.0.0.1:$${JOBS_WORKER_PORT:-3100}/health";

interface Worker {
  image: string;
  healthcheck: { test: string[] };
}

function readWorker(file: string, aliasInline: boolean): Worker {
  const raw = readFileSync(path.join(repoRoot, file), "utf8");
  const text = aliasInline ? raw.replace("*app-environment", "{}") : raw;
  const document = parse(text) as Record<string, unknown>;
  const services = (document.services ?? document) as Record<string, Worker>;
  return services.worker;
}

describe.skipIf(!hasJobsModule)("jobs self-host compose", () => {
  it("names the worker image after the project slug in the module file", () => {
    expect(readWorker(MODULE_COMPOSE, true).image).toBe(EXPECTED_IMAGE);
  });

  it("probes the worker port from JOBS_WORKER_PORT in the module file", () => {
    expect(readWorker(MODULE_COMPOSE, true).healthcheck.test[1]).toContain(
      EXPECTED_PROBE,
    );
  });

  it("names the worker image after the project slug in the generated stack", () => {
    expect(readWorker(GENERATED_COMPOSE, false).image).toBe(EXPECTED_IMAGE);
  });

  it("probes the worker port from JOBS_WORKER_PORT in the generated stack", () => {
    expect(readWorker(GENERATED_COMPOSE, false).healthcheck.test[1]).toContain(
      EXPECTED_PROBE,
    );
  });

  it("keeps no hard-coded 3100 probe and no gato-project-worker image anywhere", () => {
    const texts = [MODULE_COMPOSE, GENERATED_COMPOSE].map((file) =>
      readFileSync(path.join(repoRoot, file), "utf8"),
    );

    expect(texts.some((text) => text.includes("gato-project-worker"))).toBe(
      false,
    );
    expect(texts.some((text) => text.includes("127.0.0.1:3100"))).toBe(false);
  });
});
