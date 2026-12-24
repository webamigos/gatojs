import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { fileFromUserDir, findProjectDir } from "../project-dir.js";

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

let dir: string;

beforeEach(async () => {
  dir = await makeTempDir("gato-project-dir-");
});

afterEach(removeTempDirs);

async function put(path: string, content = ""): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

describe("findProjectDir", () => {
  it.each([".", "src", "docs/plans", "packages/env"])(
    "finds the project from %s",
    async (start) => {
      await put("app/.gato/state.json", "{}");
      await put("app/packages/env/package.json", "{}");
      await mkdir(join(dir, "app", start), { recursive: true });
      expect(findProjectDir(join(dir, "app", start))).toBe(join(dir, "app"));
    },
  );

  it("stops at the nearest of two nested projects", async () => {
    await put("outer/.gato/state.json", "{}");
    await put("outer/examples/inner/.gato/state.json", "{}");
    await mkdir(join(dir, "outer/examples/inner/src"), { recursive: true });
    expect(findProjectDir(join(dir, "outer/examples/inner/src"))).toBe(
      join(dir, "outer/examples/inner"),
    );
    expect(findProjectDir(join(dir, "outer/examples"))).toBe(
      join(dir, "outer"),
    );
  });

  it("passes a .gato directory without state.json", async () => {
    await put("app/.gato/state.json", "{}");
    await put("app/packages/env/.gato/phase", "implement\n");
    expect(findProjectDir(join(dir, "app/packages/env"))).toBe(
      join(dir, "app"),
    );
  });

  it("gives the start directory when no parent is a project", async () => {
    await mkdir(join(dir, "elsewhere/src"), { recursive: true });
    expect(findProjectDir(join(dir, "elsewhere/src"))).toBe(
      join(dir, "elsewhere/src"),
    );
  });

  it("stays in a .wa/ project that lies inside another project", async () => {
    await put("outer/.gato/state.json", "{}");
    await put("outer/old/.wa/kit.json", "{}");
    expect(findProjectDir(join(dir, "outer/old"))).toBe(join(dir, "outer/old"));
  });
});

describe("fileFromUserDir", () => {
  beforeEach(async () => {
    await put("app/README.md");
    await put("app/src/a.ts");
    await put("app/src/src/both.ts");
    await put("app/src/both.ts");
  });

  function target(userDir: string, file: string): string {
    const projectDir = join(dir, "app");
    return resolve(
      projectDir,
      fileFromUserDir({ projectDir, userDir: join(dir, userDir), file }),
    );
  }

  it.each([
    ["app/src", "a.ts", "app/src/a.ts"],
    ["app/src", "./a.ts", "app/src/a.ts"],
    ["app/src", "../README.md", "app/README.md"],
    ["app/src", "src/a.ts", "app/src/a.ts"],
    ["app/src", "src/both.ts", "app/src/src/both.ts"],
    ["app/src", "README.md", "app/README.md"],
    ["app/src", "missing.ts", "app/missing.ts"],
    ["app", "src/a.ts", "app/src/a.ts"],
    ["app", "missing.ts", "app/missing.ts"],
  ])("from %s the path %s is %s", (userDir, file, expected) => {
    expect(target(userDir, file)).toBe(join(dir, expected));
  });

  it("keeps an absolute path", () => {
    expect(target("app/src", join(dir, "app/src/a.ts"))).toBe(
      join(dir, "app/src/a.ts"),
    );
  });
});

describe("the current directory of the process", () => {
  it("is read only by the CLI entry and never changed", async () => {
    const files = (await readdir(srcDir, { recursive: true })).filter(
      (path) => path.endsWith(".ts") && !path.includes("__tests__"),
    );
    const readers: string[] = [];
    for (const path of files) {
      const source = await readFile(join(srcDir, path), "utf8");
      if (/\bcwd\(\)|\bchdir\b/.test(source)) {
        readers.push(path);
      }
    }
    expect(readers).toEqual(["bin.ts"]);
    expect(await readFile(join(srcDir, "bin.ts"), "utf8")).not.toMatch(
      /\bchdir\b/,
    );
  });
});
