import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { migrationOverlay } from "../apply.js";

afterEach(async () => {
  await removeTempDirs();
});

async function projectWith(files: Record<string, string>): Promise<string> {
  const dir = await makeTempDir("gato-ignore-overlay-");
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
}

describe("migrationOverlay: devtools ignore lines", () => {
  it("adds the entry to .prettierignore and eslint.config.mjs and names each file in a step", async () => {
    const dir = await projectWith({
      ".prettierignore": "node_modules\n",
      "eslint.config.mjs": 'globalIgnores([\n  "a",\n]);\n',
    });
    const overlay = await migrationOverlay(dir, "0.21.0");
    expect(overlay.steps).toEqual([
      "migrate: add src/devtools.generated.ts to the ignore lines of .prettierignore",
      "migrate: add src/devtools.generated.ts to the ignore lines of eslint.config.mjs",
    ]);
    expect(overlay.files.get(".prettierignore")?.toString()).toBe(
      "node_modules\nsrc/devtools.generated.ts\n",
    );
    expect(overlay.files.get("eslint.config.mjs")?.toString()).toBe(
      'globalIgnores([\n  "src/devtools.generated.ts",\n  "a",\n]);\n',
    );
  });

  it("leaves files that already list the entry out of the overlay and adds no step", async () => {
    const dir = await projectWith({
      ".prettierignore": "src/devtools.generated.ts\n",
      "eslint.config.mjs":
        'globalIgnores([\n  "src/devtools.generated.ts",\n]);\n',
    });
    const overlay = await migrationOverlay(dir, "0.21.0");
    expect([...overlay.files.keys()]).toEqual([]);
    expect(overlay.steps).toEqual([]);
  });

  it("skips a missing ignore file without a step", async () => {
    const dir = await projectWith({ ".prettierignore": "node_modules\n" });
    const overlay = await migrationOverlay(dir, "0.21.0");
    expect([...overlay.files.keys()]).toEqual([".prettierignore"]);
    expect(overlay.steps).toEqual([
      "migrate: add src/devtools.generated.ts to the ignore lines of .prettierignore",
    ]);
  });
});
