import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { git } from "../../__tests__/migration-fixture.js";
import {
  assertStateNotIgnored,
  leftoverLines,
  migrateBaseFile,
  migrationOverlay,
  readProjectState,
} from "../apply.js";

// WHY: some tests start git subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000 });

afterEach(async () => {
  await removeTempDirs();
});

const ALLOWLIST =
  "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n";

describe("migrateBaseFile", () => {
  it("renames the wa: markers of a region file", () => {
    expect(
      migrateBaseFile(
        ".env.example",
        Buffer.from("A=1\n# wa:modules:start\nB=2\n# wa:modules:end\n"),
      ).toString(),
    ).toBe("A=1\n# gato:modules:start\nB=2\n# gato:modules:end\n");
  });

  it("replaces the .gato/ line of .gitignore with the allowlist", () => {
    expect(
      migrateBaseFile(
        ".gitignore",
        Buffer.from("node_modules\n.gato/\n"),
      ).toString(),
    ).toBe(ALLOWLIST);
  });

  it("renames the wa script of package.json", () => {
    expect(
      migrateBaseFile(
        "package.json",
        Buffer.from(
          '{\n  "scripts": {\n    "wa": "node .wa/bin/wa.mjs"\n  }\n}\n',
        ),
      ).toString(),
    ).toBe(
      '{\n  "scripts": {\n    "gato": "node .gato/bin/gato.mjs"\n  }\n}\n',
    );
  });

  it("returns the same bytes for a package.json without legacy scripts", () => {
    const content = Buffer.from('{"name":"acme","scripts":{"dev":"next dev"}}');
    expect(migrateBaseFile("package.json", content).equals(content)).toBe(true);
  });

  it("returns the same bytes for a package.json that is not an object", () => {
    expect(migrateBaseFile("package.json", Buffer.from("[]")).toString()).toBe(
      "[]",
    );
  });

  it("leaves a file that is no region file, .gitignore or package.json unchanged", () => {
    expect(
      migrateBaseFile(
        "src/x.ts",
        Buffer.from("npm run wa -- x # wa:modules:start"),
      ).toString(),
    ).toBe("npm run wa -- x # wa:modules:start");
  });

  test.prop([
    fc.constantFrom(
      ".env.example",
      "docker-compose.yml",
      ".gitignore",
      "src/x.ts",
    ),
    fc.array(
      fc.constantFrom(
        "# wa:modules:start",
        "# wa:modules:end",
        "// wa:relations:start",
        "  # wa:services:end",
        ".gato/",
        "/.gato",
        "npm run wa --",
        "x",
        "",
      ),
    ),
  ])("applying it twice equals applying it once", (path, lines) => {
    const once = migrateBaseFile(path, Buffer.from(lines.join("\n")));
    expect(migrateBaseFile(path, once).toString()).toBe(once.toString());
  });
});

describe("git errors are not swallowed", () => {
  it("assertStateNotIgnored rejects in a directory that is not a git repository", async () => {
    const dir = await makeTempDir("gato-apply-nogit-");
    const error: unknown = await assertStateNotIgnored(dir).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("fatal: not a git repository");
  });

  it("readProjectState with both state files rejects in a directory that is not a git repository", async () => {
    const dir = await makeTempDir("gato-apply-nogit-");
    await mkdir(join(dir, ".wa"));
    await mkdir(join(dir, ".gato"));
    await writeFile(
      join(dir, ".wa/kit.json"),
      JSON.stringify({ kitVersion: "1.0.0", kitFormat: 12, modules: {} }),
    );
    await writeFile(
      join(dir, ".gato/state.json"),
      JSON.stringify({ gatoVersion: "1.0.0", gatoFormat: 13, modules: {} }),
    );
    const error: unknown = await readProjectState(dir).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("fatal: not a git repository");
  });
});

describe("leftoverLines", () => {
  it("skips a binary file and a deleted tracked file", async () => {
    const dir = await makeTempDir("gato-apply-leftovers-");
    await git(dir, ["init", "-q"]);
    await writeFile(join(dir, "bin.dat"), Buffer.from("npm run wa\0x"));
    await writeFile(join(dir, "gone.md"), "npm run wa\n");
    await writeFile(join(dir, "keep.md"), "see .wa/kit.json\n");
    await git(dir, ["add", "-A"]);
    await rm(join(dir, "gone.md"));
    expect(await leftoverLines(dir)).toEqual([
      "These files still mention the .wa/ layout; update them by hand:",
      "  keep.md",
    ]);
  });

  it("returns no header when nothing mentions the .wa/ layout", async () => {
    const dir = await makeTempDir("gato-apply-leftovers-");
    await git(dir, ["init", "-q"]);
    await writeFile(join(dir, "clean.md"), "npm run gato -- generate\n");
    await git(dir, ["add", "-A"]);
    expect(await leftoverLines(dir)).toEqual([]);
  });

  const HEADER =
    "These files still mention the .wa/ layout; update them by hand:";

  async function migratedProject(
    files: Record<string, string>,
    ejected: Record<string, unknown> = {},
  ): Promise<string> {
    const dir = await makeTempDir("gato-apply-leftovers-owned-");
    await git(dir, ["init", "-q"]);
    await mkdir(join(dir, ".gato/bin"), { recursive: true });
    await mkdir(join(dir, ".claude/hooks"), { recursive: true });
    await writeFile(
      join(dir, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.60.0",
        gatoFormat: 13,
        modules: { core: { version: "0.60.0", files } },
        ejected,
      }),
    );
    await writeFile(
      join(dir, ".gato/bin/gato.mjs"),
      'const a = ".wa/kit.json";\n',
    );
    await writeFile(
      join(dir, ".claude/hooks/protect-gato-files.test.mjs"),
      "expect('.wa/kit.json');\n",
    );
    await writeFile(join(dir, "README.md"), "see .wa/kit.json\n");
    await writeFile(join(dir, "scripts-notes.md"), "see .wa/kit.json\n");
    await git(dir, ["add", "-f", "-A"]);
    return dir;
  }

  it("does not list the .gato/bin bundle", async () => {
    const dir = await migratedProject({});
    expect(await leftoverLines(dir)).not.toContain("  .gato/bin/gato.mjs");
  });

  it("does not list a file owned by GatoJS through a recorded hash", async () => {
    const dir = await migratedProject({
      ".claude/hooks/protect-gato-files.test.mjs": "sha256:abc123",
    });
    expect(await leftoverLines(dir)).toEqual([
      HEADER,
      "  README.md",
      "  scripts-notes.md",
    ]);
  });

  it("lists a project-owned file and a file recorded as managed or seed", async () => {
    const dir = await migratedProject({
      "README.md": "managed",
      "scripts-notes.md": "seed",
      ".claude/hooks/protect-gato-files.test.mjs": "sha256:abc123",
    });
    expect(await leftoverLines(dir)).toEqual([
      HEADER,
      "  README.md",
      "  scripts-notes.md",
    ]);
  });

  it("lists an ejected GatoJS file because the project owns it now", async () => {
    const dir = await migratedProject(
      { ".claude/hooks/protect-gato-files.test.mjs": "sha256:def456" },
      { ".claude/hooks/protect-gato-files.test.mjs": { reason: "custom" } },
    );
    expect(await leftoverLines(dir)).toEqual([
      HEADER,
      "  .claude/hooks/protect-gato-files.test.mjs",
      "  README.md",
      "  scripts-notes.md",
    ]);
  });

  async function projectWithState(
    modules: Record<string, unknown>,
    files: Record<string, string>,
  ): Promise<string> {
    const dir = await makeTempDir("gato-apply-leftovers-state-");
    await git(dir, ["init", "-q"]);
    await mkdir(join(dir, ".gato"), { recursive: true });
    await writeFile(
      join(dir, ".gato/state.json"),
      JSON.stringify({ gatoVersion: "0.60.0", gatoFormat: 13, modules }),
    );
    for (const [path, content] of Object.entries(files)) {
      await writeFile(join(dir, path), content);
    }
    await git(dir, ["add", "-f", "-A"]);
    return dir;
  }

  it("lists a project file and skips an owned one when a module entry has no files", async () => {
    const dir = await projectWithState(
      {
        bare: { version: "0.60.0" },
        gone: null,
        core: { version: "0.60.0", files: { "owned.md": "sha256:abc123" } },
      },
      { "owned.md": "see .wa/kit.json\n", "mine.md": "see .wa/kit.json\n" },
    );
    expect(await leftoverLines(dir)).toEqual([HEADER, "  mine.md"]);
  });

  it("does not list an owned file whose line merely contains seven angle brackets", async () => {
    const dir = await projectWithState(
      { core: { version: "0.60.0", files: { "owned.md": "sha256:abc123" } } },
      { "owned.md": "x <<<<<<< y\nsee .wa/kit.json\n" },
    );
    expect(await leftoverLines(dir)).toEqual([]);
  });

  it("lists an owned file with a bare conflict marker line", async () => {
    const dir = await projectWithState(
      { core: { version: "0.60.0", files: { "owned.md": "sha256:abc123" } } },
      { "owned.md": "a\n<<<<<<<\nsee .wa/kit.json\n" },
    );
    expect(await leftoverLines(dir)).toEqual([HEADER, "  owned.md"]);
  });

  it("lists an owned file with a conflict marker followed by a label", async () => {
    const dir = await projectWithState(
      { core: { version: "0.60.0", files: { "owned.md": "sha256:abc123" } } },
      { "owned.md": "<<<<<<< HEAD\nsee .wa/kit.json\n" },
    );
    expect(await leftoverLines(dir)).toEqual([HEADER, "  owned.md"]);
  });
});

async function overlayOf(dir: string, cliVersion: string | undefined) {
  const overlay = await migrationOverlay(dir, cliVersion);
  return {
    files: [...overlay.files.keys()],
    steps: overlay.steps,
    cliDependencyRange: overlay.cliDependencyRange,
  };
}

describe("migrationOverlay", () => {
  it.each(["[]", "null"])(
    "leaves a package.json holding %s out of the overlay",
    async (content) => {
      const dir = await makeTempDir("gato-apply-overlay-");
      await writeFile(join(dir, "package.json"), content);
      expect(await overlayOf(dir, "0.21.0")).toEqual({
        files: [],
        steps: [],
        cliDependencyRange: null,
      });
    },
  );

  it("skips a .gitignore and a region file that are directories", async () => {
    const dir = await makeTempDir("gato-apply-overlay-");
    await mkdir(join(dir, ".gitignore"));
    await mkdir(join(dir, ".env.example"));
    expect(await overlayOf(dir, "0.21.0")).toEqual({
      files: [],
      steps: [],
      cliDependencyRange: null,
    });
  });

  async function projectWithPackageJson(pkg: unknown): Promise<string> {
    const dir = await makeTempDir("gato-apply-overlay-");
    await writeFile(join(dir, "package.json"), JSON.stringify(pkg));
    return dir;
  }

  it("leaves a missing gato-cli out, because the entry is added after the merge", async () => {
    const dir = await projectWithPackageJson({ name: "acme" });
    expect(await overlayOf(dir, "0.21.0")).toEqual({
      files: [],
      steps: [],
      cliDependencyRange: null,
    });
  });

  it("holds the renamed scripts without the missing gato-cli and leaves the file on disk", async () => {
    const dir = await projectWithPackageJson({
      scripts: { wa: "node .wa/bin/wa.mjs" },
    });
    const { files } = await migrationOverlay(dir, "0.21.0");
    expect(JSON.parse(String(files.get("package.json")))).toEqual({
      scripts: { gato: "node .gato/bin/gato.mjs" },
    });
    expect(await readFile(join(dir, "package.json"), "utf8")).toBe(
      '{"scripts":{"wa":"node .wa/bin/wa.mjs"}}',
    );
  });

  it.each(["^0.20.0", "*"])(
    "gives the new caret and the set step for %s",
    async (range) => {
      const dir = await projectWithPackageJson({
        devDependencies: { "gato-cli": range },
      });
      expect(await overlayOf(dir, "0.21.0")).toEqual({
        files: ["package.json"],
        steps: ["migrate: set gato-cli to ^0.21.0 in package.json"],
        cliDependencyRange: "^0.21.0",
      });
    },
  );

  it.each([
    ["a missing entry", { name: "acme" }],
    ["an old range", { devDependencies: { "gato-cli": "^0.20.0" } }],
  ])(
    "has no step and no range without a CLI version: %s",
    async (_name, pkg) => {
      const dir = await projectWithPackageJson(pkg);
      expect(await overlayOf(dir, undefined)).toEqual({
        files: [],
        steps: [],
        cliDependencyRange: null,
      });
    },
  );

  it.each([
    ["a covering range", { devDependencies: { "gato-cli": "^0.21.0" } }],
    ["an entry in dependencies", { dependencies: { "gato-cli": "^0.20.0" } }],
  ])("has no step and no range for %s", async (_name, pkg) => {
    const dir = await projectWithPackageJson(pkg);
    expect(await overlayOf(dir, "0.21.0")).toEqual({
      files: [],
      steps: [],
      cliDependencyRange: null,
    });
  });

  it.skipIf(process.getuid?.() === 0)(
    "rejects a package.json it may not read",
    async () => {
      const dir = await makeTempDir("gato-apply-overlay-");
      await writeFile(join(dir, "package.json"), "{}");
      await chmod(join(dir, "package.json"), 0o000);
      await expect(migrationOverlay(dir, "0.21.0")).rejects.toHaveProperty(
        "code",
        "EACCES",
      );
      await chmod(join(dir, "package.json"), 0o644);
    },
  );
});
