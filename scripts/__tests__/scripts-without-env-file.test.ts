// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const TIMEOUT = 60_000;

const HINT =
  "There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.";

// WHY: without DATABASE_URL the PostgreSQL client falls back to PGHOST and PGPORT, and then to a server
// on localhost:5432. Nothing listens on port 1, so these scripts never reach a database of this machine.
const CLOSED_DATABASE = { PGHOST: "127.0.0.1", PGPORT: "1" };
const CLOSED_DATABASE_URL = "postgresql://127.0.0.1:1/x";

const SCRIPTS: [string, string[]][] = [
  [
    "admin-create.ts",
    ["--email", "a@example.com", "--password", "long-enough-password"],
  ],
  ["admin-remove.ts", ["--email", "a@example.com", "--yes"]],
  ["admin-reset-two-factor.ts", ["--email", "a@example.com", "--yes"]],
  ["setup-organizations.ts", []],
];

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "without-env-file-"));
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

function run(script: string, args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(
    path.join(repoRoot, "node_modules/.bin/tsx"),
    [
      "--tsconfig",
      path.join(repoRoot, "tsconfig.json"),
      path.join(repoRoot, "scripts", script),
      ...args,
    ],
    {
      cwd: folder,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NO_COLOR: "1",
        ...CLOSED_DATABASE,
        ...env,
      } as unknown as NodeJS.ProcessEnv,
    },
  );
  return {
    status,
    stdout,
    stderr,
    errorLines: stderr.split("\n").filter((line) => line.trim() !== ""),
  };
}

describe("a script on the database", { timeout: TIMEOUT }, () => {
  it.each(SCRIPTS)(
    "%s ends its error with the hint in a folder without .env",
    (script, args) => {
      const { status, errorLines } = run(script, args);

      expect(errorLines.at(-1)).toBe(HINT);
      expect(errorLines.filter((line) => line === HINT)).toHaveLength(1);
      expect(errorLines.length).toBeGreaterThan(1);
      expect(status).toBe(1);
    },
  );

  it("admin-create.ts names the invalid variables on a line of their own before the hint", () => {
    const { status, errorLines } = run("admin-create.ts", [
      "--email",
      "a@example.com",
      "--password",
      "long-enough-password",
    ]);

    expect(errorLines.at(-2)).toMatch(
      /^Invalid environment variables: DATABASE_URL: /,
    );
    expect(errorLines.at(-1)).toBe(HINT);
    expect(status).toBe(1);
  });

  it.each(SCRIPTS)(
    "%s fails without the hint when .env has a wrong APP_URL",
    (script, args) => {
      fs.writeFileSync(
        path.join(folder, ".env"),
        `DATABASE_URL=${CLOSED_DATABASE_URL}\nAPP_URL=not-a-url\n`,
      );

      const { status, stderr } = run(script, args);

      expect(stderr).not.toBe("");
      expect(stderr).not.toContain("There is no .env file");
      expect(status).toBe(1);
    },
  );

  it.each(SCRIPTS)(
    "%s fails without the hint when the shell sets DATABASE_URL",
    (script, args) => {
      const { status, stderr } = run(script, args, {
        DATABASE_URL: CLOSED_DATABASE_URL,
      });

      expect(stderr).not.toBe("");
      expect(stderr).not.toContain("There is no .env file");
      expect(status).toBe(1);
    },
  );
});

describe("the check before npm run dev", { timeout: TIMEOUT }, () => {
  it("prints the hint on stderr and lets dev start in a folder without .env", () => {
    const { status, stdout, stderr } = run("dev-database-hint.ts", []);

    expect(stderr).toBe(`${HINT}\n`);
    expect(stdout).toBe("");
    expect(status).toBe(0);
  });

  it("keeps the database text when .env names a database that does not answer", () => {
    fs.writeFileSync(
      path.join(folder, ".env"),
      `DATABASE_URL=${CLOSED_DATABASE_URL}\n`,
    );

    const { status, stderr } = run("dev-database-hint.ts", []);

    expect(stderr).toBe(
      "No database at 127.0.0.1:1 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local\n",
    );
    expect(status).toBe(0);
  });
});
