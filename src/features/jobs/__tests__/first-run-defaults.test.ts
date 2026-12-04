// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readJobsEnv } from "../env";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const REDIS_URL = "redis://localhost:6379";
const POSITIVE_INTEGER_MESSAGE = "must be a positive integer";
const hasGatoManifest = existsSync(
  path.join(repoRoot, "gato/modules/jobs.json"),
);

function lines(file: string): string[] {
  return readFileSync(path.join(repoRoot, file), "utf8").split("\n");
}

describe("JOBS_DB_POOL_MAX in readJobsEnv", () => {
  it("defaults to 10 when unset", () => {
    expect(readJobsEnv({ REDIS_URL }).JOBS_DB_POOL_MAX).toBe(10);
  });

  it("defaults to 10 when blank", () => {
    expect(
      readJobsEnv({ REDIS_URL, JOBS_DB_POOL_MAX: "  " }).JOBS_DB_POOL_MAX,
    ).toBe(10);
  });

  it("reads an explicit 12", () => {
    expect(
      readJobsEnv({ REDIS_URL, JOBS_DB_POOL_MAX: "12" }).JOBS_DB_POOL_MAX,
    ).toBe(12);
  });

  it.each(["abc", "0"])("still rejects %j", (value) => {
    expect(() => readJobsEnv({ REDIS_URL, JOBS_DB_POOL_MAX: value })).toThrow(
      POSITIVE_INTEGER_MESSAGE,
    );
  });
});

describe("env example files", () => {
  it.skipIf(!existsSync(path.join(repoRoot, ".env.example")))(
    ".env.example sets JOBS_DB_POOL_MAX=10",
    () => {
      const entries = lines(".env.example").filter((line) =>
        line.startsWith("JOBS_DB_POOL_MAX="),
      );

      expect(entries).toStrictEqual(["JOBS_DB_POOL_MAX=10"]);
    },
  );

  it.skipIf(!existsSync(path.join(repoRoot, ".env.selfhost.example")))(
    ".env.selfhost.example sets JOBS_DB_POOL_MAX=10",
    () => {
      const entries = lines(".env.selfhost.example").filter((line) =>
        line.startsWith("JOBS_DB_POOL_MAX="),
      );

      expect(entries).toStrictEqual(["JOBS_DB_POOL_MAX=10"]);
    },
  );
});

describe.skipIf(!hasGatoManifest)("worker:start script", () => {
  const EXPECTED = "node --env-file-if-exists=.env .worker/worker.mjs";

  it("loads .env in the manifest", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(repoRoot, "gato/modules/jobs.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(manifest.scripts["worker:start"]).toBe(EXPECTED);
  });

  it("loads .env in the root package.json", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(pkg.scripts["worker:start"]).toBe(EXPECTED);
  });
});
