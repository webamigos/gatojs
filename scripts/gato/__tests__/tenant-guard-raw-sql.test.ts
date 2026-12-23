// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readRepoFile } from "../../lib/architecture/repo-files";
import { findUnscopedRawSql } from "../../lib/architecture/raw-sql";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const HEALTHCHECK = "src/app/api/healthcheck/route.ts";

describe("the raw SQL of the GatoJS health check", () => {
  it("needs the shipped exception: without it the route is reported", () => {
    const reported = findUnscopedRawSql({
      files: new Map([[HEALTHCHECK, readRepoFile(repoRoot, HEALTHCHECK)]]),
      exceptions: new Map(),
    });

    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatch(/^src\/app\/api\/healthcheck\/route\.ts:\d+ /);
  });
});
