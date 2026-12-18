import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createProject, removeTempDirs } from "../../__tests__/helpers.js";
import { generate } from "../../generate/index.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new model with the real gato generate", () => {
  it("adds the back-relation to the Organization relations region and a second generate has nothing to change", async () => {
    const projectDir = await createProject("notes-app", []);
    const runGenerate = (dir: string) => generate(dir).then(() => undefined);
    const feature = await runNew({
      argv: ["feature", "notes"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(feature.exitCode).toBe(0);
    const model = await runNew({
      argv: ["model", "notes", "Note"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(model.stderr).toBe("");
    expect(model.exitCode).toBe(0);
    const organizations = await readFile(
      join(projectDir, "prisma/schema/organizations.prisma"),
      "utf8",
    );
    expect(organizations).toMatch(
      /\/\/ gato:relations:start\n(?:.*\n)*?\s*notes Note\[\]\n(?:.*\n)*?\s*\/\/ gato:relations:end/,
    );
    const second = await generate(projectDir);
    expect(second.changed).toEqual([]);
  }, 60_000);

  it("refuses the same model against the real project schema, which already holds Organization", async () => {
    const projectDir = await createProject("notes-app", []);
    const runGenerate = (dir: string) => generate(dir).then(() => undefined);
    await runNew({
      argv: ["feature", "notes"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    const outcome = await runNew({
      argv: ["model", "notes", "Organization"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toMatch(
      /^Nothing was written:\n- Model Organization already exists in prisma\/schema\/organizations\.prisma\n$/,
    );
  }, 60_000);
});
