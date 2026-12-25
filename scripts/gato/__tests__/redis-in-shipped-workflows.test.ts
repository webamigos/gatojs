// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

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

const SHIPPED_WORKFLOWS = ["ci.yml", "mutation.yml"];
const RUNS_INTEGRATION_TESTS = /npm run test:(mutation:)?integration\b/;

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function readYaml(file: string): unknown {
  return parse(readFileSync(path.join(repoRoot, file), "utf8"));
}

function readWorkflow(file: string) {
  return readYaml(`.github/workflows/${file}`) as Workflow;
}

function placesSettingEnv(file: string, variable: string) {
  const workflow = readWorkflow(file);
  const places = [
    { place: "workflow", env: workflow.env },
    ...Object.entries(workflow.jobs).flatMap(([jobId, job]) => [
      { place: `job ${jobId}`, env: job.env },
      ...(job.steps ?? []).map((step, index) => ({
        place: `job ${jobId}, step ${step.name ?? index}`,
        env: step.env,
      })),
    ]),
  ];
  return places
    .filter(({ env }) => Object.hasOwn(env ?? {}, variable))
    .map(({ place }) => place);
}

function startRedisScript() {
  const steps = readYaml("ci/jobs.integration-steps.yml") as WorkflowStep[];
  const scripts = steps
    .filter(({ name }) => name === "Start Redis")
    .map(({ run }) => run);
  expect(scripts).toEqual([expect.stringMatching(/\S/)]);
  return scripts[0] as string;
}

const FAKE_DOCKER = `#!/bin/bash
if [ "$1" = "run" ]; then
  echo "fake-container-id"
  exit 0
fi
case "$*" in
  *"redis-cli ping"*) ;;
  *) echo "unexpected docker call: $*" >&2; exit 64 ;;
esac
echo "ping" >> "$FAKE_STATE/pings"
cat "$GITHUB_ENV" >> "$FAKE_STATE/env-seen-at-pings"
count=$(grep -c ping "$FAKE_STATE/pings")
if [ "$PONG_ON_PING" != "never" ] && [ "$count" -ge "$PONG_ON_PING" ]; then
  echo "PONG"
  exit 0
fi
if [ "$count" -eq 1 ]; then
  echo "Could not connect to Redis" >&2
  exit 1
fi
echo "LOADING Redis is loading the dataset in memory"
`;

const FAKE_SLEEP = `#!/bin/bash
exit 0
`;

function runStartRedis({
  pongOnPing,
  initialGithubEnv = "",
}: {
  pongOnPing: string;
  initialGithubEnv?: string;
}) {
  const directory = mkdtempSync(path.join(tmpdir(), "gato-start-redis-"));
  temporaryDirectories.push(directory);
  const bin = path.join(directory, "bin");
  mkdirSync(bin);
  for (const [name, content] of [
    ["docker", FAKE_DOCKER],
    ["sleep", FAKE_SLEEP],
  ] as const) {
    writeFileSync(path.join(bin, name), content);
    chmodSync(path.join(bin, name), 0o755);
  }
  const script = path.join(directory, "step.sh");
  const githubEnv = path.join(directory, "github-env");
  const pings = path.join(directory, "pings");
  const envSeenAtPings = path.join(directory, "env-seen-at-pings");
  writeFileSync(script, startRedisScript());
  writeFileSync(githubEnv, initialGithubEnv);
  writeFileSync(pings, "");
  writeFileSync(envSeenAtPings, "");

  const result = spawnSync("bash", ["-e", script], {
    cwd: directory,
    encoding: "utf8",
    timeout: 20_000,
    env: {
      NODE_ENV: "test",
      PATH: `${bin}:/usr/bin:/bin`,
      GITHUB_ENV: githubEnv,
      FAKE_STATE: directory,
      PONG_ON_PING: pongOnPing,
    },
  });

  return {
    status: result.status,
    pings: readFileSync(pings, "utf8"),
    envSeenAtPings: readFileSync(envSeenAtPings, "utf8"),
    githubEnv: readFileSync(githubEnv, "utf8"),
  };
}

describe("INTEGRATION_REDIS_URL in the shipped workflows", () => {
  it.each(SHIPPED_WORKFLOWS)(
    "%s sets it in no workflow, job or step env",
    (file) => {
      expect(placesSettingEnv(file, "INTEGRATION_DATABASE_URL")).not.toEqual(
        [],
      );
      expect(placesSettingEnv(file, "INTEGRATION_REDIS_URL")).toEqual([]);
    },
  );

  it.each(SHIPPED_WORKFLOWS)(
    "%s starts Redis before the integration tests of the same job",
    (file) => {
      const jobs = Object.values(readWorkflow(file).jobs)
        .map(({ steps = [] }) => ({
          redis: steps.findIndex(({ name }) => name === "Start Redis"),
          tests: steps.findIndex(({ run }) =>
            RUNS_INTEGRATION_TESTS.test(run ?? ""),
          ),
        }))
        .filter(({ tests }) => tests !== -1);

      expect(jobs).toHaveLength(1);
      expect(jobs[0].redis).toBeGreaterThanOrEqual(0);
      expect(jobs[0].redis).toBeLessThan(jobs[0].tests);
    },
  );
});

describe("the Start Redis step of the jobs module", () => {
  it("exports the Redis address once Redis answers the first ping", () => {
    expect(runStartRedis({ pongOnPing: "1" })).toEqual({
      status: 0,
      pings: "ping\n",
      envSeenAtPings: "",
      githubEnv: "INTEGRATION_REDIS_URL=redis://localhost:6379/15\n",
    });
  });

  it("exports nothing until Redis answers PONG on the third ping", () => {
    expect(runStartRedis({ pongOnPing: "3" })).toEqual({
      status: 0,
      pings: "ping\nping\nping\n",
      envSeenAtPings: "",
      githubEnv: "INTEGRATION_REDIS_URL=redis://localhost:6379/15\n",
    });
  });

  it("keeps the lines that are already in GITHUB_ENV", () => {
    expect(
      runStartRedis({ pongOnPing: "1", initialGithubEnv: "OTHER=kept\n" }),
    ).toMatchObject({
      status: 0,
      githubEnv:
        "OTHER=kept\nINTEGRATION_REDIS_URL=redis://localhost:6379/15\n",
    });
  });

  it("fails and exports nothing when Redis never answers PONG", () => {
    const result = runStartRedis({ pongOnPing: "never" });

    expect(result.pings).toContain("ping\nping\n");
    expect(result).toMatchObject({
      status: 1,
      envSeenAtPings: "",
      githubEnv: "",
    });
  });
});

describe("INTEGRATION_REDIS_URL in gatojs.yml", () => {
  it.each([
    ["npm run test:integration", /npm run test:integration\b/],
    ["assemble-fixtures.sh", /assemble-fixtures\.sh\b/],
  ])("every step that runs %s has the address of Redis", (_command, runs) => {
    const steps = Object.entries(readWorkflow("gatojs.yml").jobs).flatMap(
      ([jobId, job]) =>
        (job.steps ?? [])
          .filter(({ run }) => runs.test(run ?? ""))
          .map((step) => ({
            step: `${jobId}: ${step.name ?? step.run}`,
            redisUrl: step.env?.INTEGRATION_REDIS_URL,
          })),
    );

    expect(steps).not.toEqual([]);
    expect(
      steps.filter(({ redisUrl }) => redisUrl !== "redis://localhost:6379/15"),
    ).toEqual([]);
  });
});
