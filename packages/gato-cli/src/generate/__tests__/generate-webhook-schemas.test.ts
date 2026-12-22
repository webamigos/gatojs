import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { GENERATED_FILES, generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const FILE = "webhook-schemas.project.json";
const GATO_FILE = "webhook-schemas.gato.json";
const tmpDirs: string[] = [];

async function copyMinimal(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-webhook-schemas-"));
  tmpDirs.push(dir);
  await cp(join(fixturesDir, "minimal"), dir, { recursive: true });
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("webhook-schemas.project.json", () => {
  it("is created empty when missing and listed as changed", async () => {
    const dir = await copyMinimal();
    const { changed } = await generate(dir);
    expect(changed).toContain(FILE);
    expect(await readFile(join(dir, FILE), "utf8")).toBe("{}\n");
  });

  it.each([
    ["schemas", '{ "invoices.paid": { "type": "object" } }'],
    ["nothing", ""],
    ["broken JSON", "{"],
  ])("is left as it is when it holds %s", async (_label, content) => {
    const dir = await copyMinimal();
    await writeFile(join(dir, FILE), content);
    const { changed } = await generate(dir);
    expect(changed).not.toContain(FILE);
    expect(await readFile(join(dir, FILE), "utf8")).toBe(content);
  });

  it("does not change on the second run and comes back after it was deleted", async () => {
    const dir = await copyMinimal();
    await generate(dir);
    expect((await generate(dir)).changed).toEqual([]);
    await rm(join(dir, FILE));
    expect((await generate(dir)).changed).toEqual([FILE]);
  });

  it("belongs to the project, so it is not one of the generated files", () => {
    expect(GENERATED_FILES).not.toContain(FILE);
  });

  it("comes without the GatoJS file, which only a release brings", async () => {
    const dir = await copyMinimal();
    await generate(dir);
    expect(existsSync(join(dir, FILE))).toBe(true);
    expect(existsSync(join(dir, GATO_FILE))).toBe(false);
  });
});
