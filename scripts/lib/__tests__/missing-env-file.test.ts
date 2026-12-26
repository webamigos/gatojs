// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { missingEnvFileHint } from "../missing-env-file";

const HINT =
  "There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "missing-env-file-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("missingEnvFileHint", () => {
  it.each([
    ["is unset", {}],
    ["is undefined", { DATABASE_URL: undefined }],
    ["is empty", { DATABASE_URL: "" }],
    ["is unset next to other variables", { APP_URL: "http://localhost:3000" }],
  ])("tells how to get a .env when DATABASE_URL %s", (_name, env) => {
    expect(missingEnvFileHint(root, env)).toBe(HINT);
  });

  it("does not take .env.example for a .env file", () => {
    writeFileSync(join(root, ".env.example"), "DATABASE_URL=\n");

    expect(missingEnvFileHint(root, {})).toBe(HINT);
  });

  it.each([".env", ".env.local"])(
    "says nothing when only %s exists",
    (file) => {
      writeFileSync(join(root, file), "");

      expect(missingEnvFileHint(root, {})).toBeNull();
    },
  );

  it("says nothing without a file when the shell sets DATABASE_URL", () => {
    expect(
      missingEnvFileHint(root, {
        DATABASE_URL: "postgresql://localhost:5432/x",
      }),
    ).toBeNull();
  });
});
