import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const root = process.cwd();
const TSX = path.join(root, "node_modules", ".bin", "tsx");

function purgeScriptArguments(): string[] {
  const packageJson = JSON.parse(
    readFileSync(path.join(root, "package.json"), "utf8"),
  ) as { scripts: Record<string, string> };
  const [command, ...rest] = packageJson.scripts["jobs:purge"].split(" ");
  expect(command).toBe("tsx");
  return rest.map((argument) =>
    argument.endsWith("purge-cli.ts") ? path.join(root, argument) : argument,
  );
}

describe.skipIf(!redisUrl)("jobs:purge loads .env", () => {
  let client: Redis;
  let prefix: string;
  let projectDir: string;

  function runPurge(dotenv: string) {
    writeFileSync(path.join(projectDir, ".env"), dotenv);
    const env: Record<string, string | undefined> = {
      ...process.env,
      TSX_TSCONFIG_PATH: path.join(root, "tsconfig.json"),
    };
    for (const name of ["NODE_ENV", "TARGET_ENV", "REDIS_URL", "JOBS_PREFIX"]) {
      delete env[name];
    }
    return spawnSync(TSX, [...purgeScriptArguments(), "--yes"], {
      cwd: projectDir,
      env: env as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 60_000,
    });
  }

  beforeEach(async () => {
    prefix = `t9a_dotenv_${randomUUID().slice(0, 8)}_test`;
    projectDir = mkdtempSync(path.join(os.tmpdir(), "t9a-purge-dotenv-"));
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    await client.mset(`${prefix}:a`, "1", `${prefix}:b`, "1");
  });

  afterEach(async () => {
    const keys = await client.keys(`${prefix}:*`);
    if (keys.length > 0) {
      await client.del(...keys);
    }
    await client.quit();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("refuses --yes without --force when .env sets TARGET_ENV=production", async () => {
    const result = runPurge(
      `TARGET_ENV=production\nREDIS_URL=${redisUrl}\nJOBS_PREFIX=${prefix}\n`,
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("pass --force as well");
    expect((await client.keys(`${prefix}:*`)).sort()).toStrictEqual([
      `${prefix}:a`,
      `${prefix}:b`,
    ]);
  }, 70_000);

  it("purges the JOBS_PREFIX and REDIS_URL given only in .env", async () => {
    const result = runPurge(`REDIS_URL=${redisUrl}\nJOBS_PREFIX=${prefix}\n`);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `jobs:purge deleted 2 keys under ${prefix}:`,
    );
    expect(await client.keys(`${prefix}:*`)).toStrictEqual([]);
  }, 70_000);
});
