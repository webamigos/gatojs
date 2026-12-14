import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { project } from "@/shared/config/project";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = process.cwd();
const TSX = path.join(root, "node_modules", ".bin", "tsx");
const BUILD = path.join(root, "src/features/jobs/worker/build.ts");
const BUNDLE = path.join(root, ".worker", "worker.mjs");

let emptyDir: string;
let build: SpawnSyncReturns<string>;

function check(
  overrides: Record<string, string | undefined>,
): SpawnSyncReturns<string> {
  expect(existsSync(BUNDLE)).toBe(true);
  const env: Record<string, string | undefined> = {
    ...process.env,
    NODE_ENV: "test",
    ...overrides,
  };
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[name];
    }
  }
  return spawnSync(process.execPath, [BUNDLE, "--check"], {
    cwd: emptyDir,
    env: env as NodeJS.ProcessEnv,
    encoding: "utf8",
    timeout: 30_000,
  });
}

beforeAll(() => {
  emptyDir = mkdtempSync(path.join(os.tmpdir(), "t9a-worker-check-"));
  build = spawnSync(TSX, [BUILD], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    timeout: 240_000,
  });
}, 250_000);

afterAll(() => {
  rmSync(emptyDir, { recursive: true, force: true });
});

describe("worker:build", () => {
  it("builds .worker/worker.mjs and exits 0 on the real graph", () => {
    expect({ status: build.status, stderr: build.stderr }).toMatchObject({
      status: 0,
    });
  });
});

describe("node .worker/worker.mjs --check", () => {
  it("exits 0 with a valid env, from a directory without node_modules", () => {
    const result = check({});

    expect({ status: result.status, stderr: result.stderr }).toMatchObject({
      status: 0,
    });
  });

  it("logs one JSON line naming the worker service in production without an OTLP endpoint", () => {
    const result = check({
      NODE_ENV: "production",
      TARGET_ENV: undefined,
      MAIL_PROVIDER: "console",
      OTEL_EXPORTER_OTLP_ENDPOINT: undefined,
      OTEL_SERVICE_NAME: undefined,
      LOG_FORMAT: undefined,
      LOG_LEVEL: "info",
    });

    expect({ status: result.status, stderr: result.stderr }).toMatchObject({
      status: 0,
    });
    const lines = result.stdout
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line));
    expect(lines).toContainEqual(
      expect.objectContaining({
        msg: "worker check passed",
        service: `${project.slug}-worker`,
      }),
    );
  });

  it("does not connect to Redis", () => {
    const result = check({ REDIS_URL: "redis://127.0.0.1:1/15" });

    expect(result.status).toBe(0);
  });

  it("exits 1 and names REDIS_URL on stderr without REDIS_URL", () => {
    const result = check({ REDIS_URL: undefined });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("REDIS_URL");
  });

  it("exits 1 and names REDIS_URL on stderr for a non-redis URL", () => {
    const result = check({ REDIS_URL: "http://localhost:6379" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("REDIS_URL");
  });

  it("exits 1 when a core variable is missing", () => {
    const result = check({ DATABASE_URL: undefined });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_URL");
  });
});
