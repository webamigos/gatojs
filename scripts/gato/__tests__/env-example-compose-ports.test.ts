// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import dotenv from "dotenv";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runDevLocal } from "../../lib/dev-local/run";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const example = readFileSync(path.join(repoRoot, ".env.example"), "utf8");
const lines = example.split("\n");

const COMMENT =
  "# Ports of docker compose on this computer. Use the same port in DATABASE_URL, SMTP_URL and REDIS_URL.";

describe(".env.example and the ports of docker compose", () => {
  it.each([
    "# DB_PORT=5432",
    "# MAILPIT_UI_PORT=8025",
    "# MAILPIT_SMTP_PORT=1025",
    "# REDIS_PORT=6379",
  ])("has the commented line %s once", (line) => {
    expect(lines.filter((candidate) => candidate === line)).toEqual([line]);
  });

  it("explains the four lines right above them, after SMTP_URL and before the variables of modules", () => {
    const start = lines.indexOf(COMMENT);

    expect(lines.slice(start, start + 5)).toEqual([
      COMMENT,
      "# DB_PORT=5432",
      "# MAILPIT_UI_PORT=8025",
      "# MAILPIT_SMTP_PORT=1025",
      "# REDIS_PORT=6379",
    ]);
    expect(start).toBeGreaterThan(
      lines.indexOf("SMTP_URL=smtp://localhost:1025"),
    );
    expect(start).toBeLessThan(lines.indexOf("# gato:modules:start"));
  });

  it("sets none of them, so a copy keeps the defaults of compose", () => {
    const names = Object.keys(dotenv.parse(example));

    expect(names).toContain("DATABASE_URL");
    expect(names).not.toContain("DB_PORT");
    expect(names).not.toContain("MAILPIT_UI_PORT");
    expect(names).not.toContain("MAILPIT_SMTP_PORT");
    expect(names).not.toContain("REDIS_PORT");
  });
});

describe("the .env that dev:local writes from .env.example", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "env-example-ports-"));
    mkdirSync(path.join(root, ".gato"));
    writeFileSync(
      path.join(root, ".gato/state.json"),
      JSON.stringify({ modules: { jobs: {} } }),
    );
    writeFileSync(path.join(root, ".env.example"), example);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("sets each chosen port on exactly one line and leaves the commented lines", async () => {
    await runDevLocal([], {
      root,
      slug: "acme",
      env: {},
      isFree: async () => true,
      dockerRunning: async () => true,
      containersUsing: async () => [],
      compose: async () => 0,
      databaseIsEmpty: async () => true,
      schema: async () => 0,
      loadConfig: async () => ({}),
      start: async () => 0,
      ask: async () => "n",
      log: () => undefined,
      error: () => undefined,
    });

    const written = readFileSync(path.join(root, ".env"), "utf8").split("\n");
    expect(
      written.filter((line) =>
        /^(DB|MAILPIT_UI|MAILPIT_SMTP|REDIS)_PORT=/.test(line),
      ),
    ).toEqual([
      "DB_PORT=5470",
      "MAILPIT_UI_PORT=8045",
      "MAILPIT_SMTP_PORT=1045",
      "REDIS_PORT=6390",
    ]);
    expect(written).toContain("# DB_PORT=5432");
    expect(written).toContain(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5470/gato_project",
    );
  });
});
