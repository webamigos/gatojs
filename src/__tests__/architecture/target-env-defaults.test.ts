// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEnv } from "@gatojs/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ViteUserConfigExport } from "vitest/config";
import { parse } from "yaml";
import {
  mailTransportDescriptors,
  moduleEnvSchemas,
} from "@/server-registry.generated";
import { parseDotenv } from "../../../scripts/lib/architecture/dotenv";
import { checkEnvExample } from "../../../scripts/lib/architecture/env-example";
import vitestConfig from "../../../vitest.config";
import vitestIntegrationConfig from "../../../vitest.integration.config";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoText = (relative: string) =>
  fs.readFileSync(path.join(repoRoot, relative), "utf8");

const coreSectionOf = (text: string) => text.split("# gato:modules:start")[0];

type Env = Record<string, unknown> | undefined;

interface WorkflowStep {
  name?: string;
  run?: string;
  env?: Env;
}

interface WorkflowJob {
  env?: Env;
  steps?: WorkflowStep[];
}

interface Workflow {
  env?: Env;
  jobs: Record<string, WorkflowJob>;
}

const RUNS_NODE_TOOLING = /(^|[\s;&|(])(npm|npx|node)\s/m;

function stepsRunningNodeTooling(file: string) {
  const workflow = parse(readRepoText(`.github/workflows/${file}`)) as Workflow;
  return Object.entries(workflow.jobs).flatMap(([jobId, job]) =>
    (job.steps ?? [])
      .filter((step) => RUNS_NODE_TOOLING.test(step.run ?? ""))
      .map((step) => ({
        step: `${file} ${jobId}: ${step.name ?? step.run}`,
        targetEnv: {
          ...workflow.env,
          ...job.env,
          ...step.env,
        }.TARGET_ENV,
      })),
  );
}

function runnerStage(dockerfile: string): string[] {
  const lines = dockerfile.split("\n").map((line) => line.trim());
  const start = lines.findIndex((line) =>
    /^FROM\s+\S+\s+AS\s+runner$/i.test(line),
  );
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => /^FROM\s/i.test(line));
  return next === -1 ? rest : rest.slice(0, next);
}

async function resolveConfig(config: ViteUserConfigExport) {
  return typeof config === "function"
    ? await config({ command: "serve", mode: "test" })
    : await config;
}

describe(".env.example and TARGET_ENV", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "target-env-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("declares TARGET_ENV=local in the core part", () => {
    expect(parseDotenv(coreSectionOf(readRepoText(".env.example")))).toEqual(
      expect.objectContaining({ TARGET_ENV: "local" }),
    );
  });

  it("passes validation with the module registry", () => {
    expect(checkEnvExample(repoRoot)).toEqual([]);
  });

  it("resolves to local even when NODE_ENV says test, so the explicit line is what decides", () => {
    const result = checkEnv(
      { ...parseDotenv(readRepoText(".env.example")), NODE_ENV: "test" },
      moduleEnvSchemas,
      { mailTransports: mailTransportDescriptors },
    );

    expect(result).toMatchObject({ ok: true, env: { TARGET_ENV: "local" } });
  });

  it("reports an unknown TARGET_ENV in .env.example with the allowed values", () => {
    const withoutTargetEnv = readRepoText(".env.example")
      .split("\n")
      .filter((line) => !line.startsWith("TARGET_ENV="))
      .join("\n");
    fs.writeFileSync(
      path.join(root, ".env.example"),
      `${withoutTargetEnv}\nTARGET_ENV=prod\n`,
    );

    expect(checkEnvExample(root)).toEqual([
      ".env.example: TARGET_ENV: must be one of local, test, e2e, ci, staging, production",
    ]);
  });
});

describe("TARGET_ENV defaults per place", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it(".env.selfhost.example sets TARGET_ENV=production in the core part", () => {
    expect(
      parseDotenv(coreSectionOf(readRepoText(".env.selfhost.example"))),
    ).toEqual(expect.objectContaining({ TARGET_ENV: "production" }));
  });

  it("the Dockerfile runner stage sets ENV TARGET_ENV=production", () => {
    expect(runnerStage(readRepoText("Dockerfile"))).toContain(
      "ENV TARGET_ENV=production",
    );
  });

  it("the Helm chart values set env.TARGET_ENV to production", () => {
    const values = parse(readRepoText("deploy/helm/gatojs/values.yaml")) as {
      env: Record<string, unknown>;
    };

    expect(values.env.TARGET_ENV).toBe("production");
  });

  it("vitest.config.ts pins TARGET_ENV to test", () => {
    expect(vitestConfig.test?.env?.TARGET_ENV).toBe("test");
  });

  it("vitest.integration.config.ts pins TARGET_ENV to test", async () => {
    vi.stubEnv(
      "INTEGRATION_DATABASE_URL",
      "postgresql://127.0.0.1:1/shop_test",
    );
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://127.0.0.1:1/15");

    const config = await resolveConfig(vitestIntegrationConfig);

    expect(config.test?.env?.TARGET_ENV).toBe("test");
  }, 20_000);

  it("unit tests run with TARGET_ENV=test", () => {
    expect(process.env.TARGET_ENV).toBe("test");
  });

  it.each(["ci.yml", "e2e.yml"])(
    "every step of %s that runs npm, npx or node sees TARGET_ENV=ci",
    (file) => {
      const steps = stepsRunningNodeTooling(file);

      expect(steps.length).toBeGreaterThan(0);
      expect(steps.filter(({ targetEnv }) => targetEnv !== "ci")).toEqual([]);
    },
  );
});
