import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProject,
  makeKitRepo,
  removeTempDirs,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { add } from "../add.js";

// WHY: tests build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const failure = vi.hoisted(() => ({ armed: false }));

vi.mock("../../assemble/copy.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../assemble/copy.js")>();
  return {
    ...original,
    copyFiles: async (input: Parameters<typeof original.copyFiles>[0]) => {
      const hashes = await original.copyFiles(input);
      if (failure.armed) {
        throw new Error("disk full");
      }
      return hashes;
    },
  };
});

type Variable = { name: string; example: string; required?: boolean };

const MIGRATE_API_KEYS = "npx prisma migrate dev --name add-api-keys";

let kitDir: string;
let lines: string[];

async function kitModule(
  name: string,
  env: Variable[],
  requires: string[] = [],
): Promise<void> {
  await writeKitModule(kitDir, {
    name,
    version: "0.1.0",
    requires,
    files: { [`src/features/${name}/index.ts`]: "export const on = true;\n" },
  });
  const path = join(kitDir, "gato/modules", `${name}.json`);
  const manifest = JSON.parse(await readFile(path, "utf8")) as object;
  await writeFile(path, JSON.stringify({ ...manifest, env }));
}

async function projectWithEnv(
  env: string | null,
  modules: string[] = [],
): Promise<string> {
  const dir = await createProject("app", modules);
  await rm(join(dir, ".env"), { force: true });
  if (env !== null) {
    await writeFile(join(dir, ".env"), env);
  }
  return dir;
}

function addTo(projectDir: string, ...modules: string[]) {
  return add({
    projectDir,
    modules,
    kitDir,
    install: false,
    runner: async () => {},
    log: (line) => lines.push(line),
  });
}

function requiredLines(): string[] {
  return lines.filter((line) => /\brequired\b/i.test(line));
}

function namedAsRequired(): string[] {
  return requiredLines()
    .flatMap((line) => line.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? [])
    .sort();
}

beforeEach(async () => {
  failure.armed = false;
  lines = [];
  kitDir = await makeKitRepo("source");
  await kitModule("api-keys", [
    { name: "API_KEY_PEPPER", example: "example-pepper", required: true },
  ]);
  await kitModule("storage", [
    { name: "STORAGE_PROVIDER", example: "local", required: false },
    { name: "STORAGE_REGION", example: "auto" },
  ]);
  await kitModule("jobs", [
    { name: "REDIS_URL", example: "redis://localhost", required: true },
    { name: "JOBS_CONCURRENCY", example: "5", required: false },
  ]);
  await kitModule("encryption", [
    { name: "ENCRYPTION_PROVIDER", example: "local", required: false },
    { name: "ENCRYPTION_MASTER_KEY", example: "", required: true },
  ]);
  await kitModule("webhooks", [], ["jobs", "encryption"]);
});

afterEach(async () => {
  failure.armed = false;
  await removeTempDirs();
});

describe("add: required variables missing in .env", () => {
  it("names the variable as required and points at .env", async () => {
    const dir = await projectWithEnv("APP_URL=http://localhost:3000\n");

    await addTo(dir, "api-keys");

    expect(namedAsRequired()).toEqual(["API_KEY_PEPPER"]);
    expect(requiredLines()[0]).toMatch(/\.env(?![.\w])/);
    expect(lines).toContain(MIGRATE_API_KEYS);
  });

  it.each([
    ["is only in a comment", "# API_KEY_PEPPER=abc\n"],
    ["is empty", "API_KEY_PEPPER=\n"],
    ["is an empty quoted string", 'API_KEY_PEPPER=""\n'],
    ["holds only spaces", "API_KEY_PEPPER=   \n"],
    ["is set only under a longer name", "OLD_API_KEY_PEPPER=abc\n"],
  ])("counts a variable as missing when it %s", async (_case, env) => {
    const dir = await projectWithEnv(env);

    await addTo(dir, "api-keys");

    expect(namedAsRequired()).toEqual(["API_KEY_PEPPER"]);
  });

  it("works without a .env file and does not create one", async () => {
    const dir = await projectWithEnv(null);

    expect(await addTo(dir, "api-keys")).toEqual({ added: ["api-keys"] });

    expect(namedAsRequired()).toEqual(["API_KEY_PEPPER"]);
    expect(existsSync(join(dir, ".env"))).toBe(false);
  });

  it("names the required variables of modules added as dependencies", async () => {
    const dir = await projectWithEnv("");

    expect(await addTo(dir, "webhooks")).toEqual({
      added: ["encryption", "jobs", "webhooks"],
    });

    expect(namedAsRequired()).toEqual(["ENCRYPTION_MASTER_KEY", "REDIS_URL"]);
  });

  it("names only the missing one of two and prints no value from .env", async () => {
    const env =
      "REDIS_URL=redis://hunter2.cache.test\nENCRYPTION_MASTER_KEY=\nOTHER_SECRET=swordfish\n";
    const dir = await projectWithEnv(env);

    await addTo(dir, "webhooks");

    expect(namedAsRequired()).toEqual(["ENCRYPTION_MASTER_KEY"]);
    expect(lines.join("\n")).not.toContain("hunter2");
    expect(lines.join("\n")).not.toContain("swordfish");
    expect(await readFile(join(dir, ".env"), "utf8")).toBe(env);
  });
});

describe("add: required variables of several modules", () => {
  it("names the variables of all given modules in one line", async () => {
    const dir = await projectWithEnv("");

    await addTo(dir, "jobs", "api-keys", "storage");

    expect(requiredLines()).toHaveLength(1);
    expect(namedAsRequired()).toEqual(["API_KEY_PEPPER", "REDIS_URL"]);
  });

  it("names a variable once when a given module is also required by another", async () => {
    const dir = await projectWithEnv("");

    await addTo(dir, "webhooks", "api-keys", "jobs");

    expect(requiredLines()).toHaveLength(1);
    expect(namedAsRequired()).toEqual([
      "API_KEY_PEPPER",
      "ENCRYPTION_MASTER_KEY",
      "REDIS_URL",
    ]);
  });

  it("names only the second module's variable when the first one's is set", async () => {
    const dir = await projectWithEnv("API_KEY_PEPPER=s3cret-pepper\n");

    await addTo(dir, "api-keys", "jobs");

    expect(namedAsRequired()).toEqual(["REDIS_URL"]);
  });
});

describe("add: no line about required variables", () => {
  it.each([
    ["set", "API_KEY_PEPPER=s3cret-pepper\n"],
    ["set in quotes", 'API_KEY_PEPPER="s3cret-pepper"\n'],
  ])("when the variable is %s", async (_case, env) => {
    const dir = await projectWithEnv(env);

    await addTo(dir, "api-keys");

    expect(requiredLines()).toEqual([]);
    expect(lines.join("\n")).not.toContain("API_KEY_PEPPER");
    expect(lines.join("\n")).not.toContain("s3cret-pepper");
    expect(lines).toContain(MIGRATE_API_KEYS);
  });

  it("when every missing variable is optional", async () => {
    const dir = await projectWithEnv("");

    await addTo(dir, "storage");

    expect(requiredLines()).toEqual([]);
  });

  it("when adding fails and is rolled back", async () => {
    const dir = await projectWithEnv("");
    failure.armed = true;

    await expect(addTo(dir, "api-keys")).rejects.toThrow("disk full");

    expect(requiredLines()).toEqual([]);
    expect(lines.join("\n")).not.toContain("API_KEY_PEPPER");
    expect(existsSync(join(dir, "src/features/api-keys/index.ts"))).toBe(false);
  });
});
