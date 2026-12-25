// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { ALLOWLIST, findLegacyNames, listTrackedFiles } from "../legacy-names";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function hitsFor(filePath: string, content: string): string[] {
  return findLegacyNames([{ path: filePath, content }]);
}

describe("findLegacyNames", () => {
  it("reports npm run wa in AGENTS.md with the path and the line", () => {
    expect(
      hitsFor(
        "AGENTS.md",
        "# Title\n\nRun `npm run wa -- generate` now\nend\n",
      ),
    ).toEqual(["AGENTS.md:3: npm run wa"]);
  });

  it("reports every hit of a file in line order", () => {
    expect(
      hitsFor("src/x.ts", "kitOnly\nclean\nnpm run wa -- x\n.wa/kit.json\n"),
    ).toEqual([
      "src/x.ts:1: kitOnly",
      "src/x.ts:3: npm run wa",
      "src/x.ts:4: .wa/",
    ]);
  });

  it("returns nothing for clean files", () => {
    expect(
      findLegacyNames([
        { path: "AGENTS.md", content: "npm run gato -- generate\n" },
        { path: "src/x.ts", content: "export const x = 1;\n" },
      ]),
    ).toEqual([]);
  });

  it("returns nothing for an empty file list", () => {
    expect(findLegacyNames([])).toEqual([]);
  });

  it.each([
    ["npm run wa -- generate", "npm run wa"],
    ["npm run --silent wa -- doctor", "npm run --silent wa"],
    ['  "wa": "node .wa/bin/wa.mjs",', '"wa":'],
    ["# wa:relations:start", "wa:relations:start"],
    ["# wa:relations:end", "wa:relations:end"],
    ["# wa:modules:start", "wa:modules:start"],
    ["# wa:modules:end", "wa:modules:end"],
    ["# wa:services:start", "wa:services:start"],
    ["# wa:services:end", "wa:services:end"],
    ["# wa:ci-integration:start", "wa:ci-integration:start"],
    ["# wa:ci-integration:end", "wa:ci-integration:end"],
    ["# wa:workspaces:start", "wa:workspaces:start"],
    ["# wa:workspaces:end", "wa:workspaces:end"],
    ["read kit/kit.json here", "kit/kit.json"],
    ["const kitOnly = []", "kitOnly"],
    ["import x from 'scripts/kit/y'", "scripts/kit/"],
    ["cat .wa/kit.json", ".wa/"],
    ["      - name: Regenerate wa files", "wa files"],
    ['  EMAIL_FROM: "WA Test <x@example.com>",', "WA Test"],
    ['  "name": "@wa-kit/release",', "@wa-kit/"],
  ])("flags %j in a source file as %j", (line, pattern) => {
    expect(hitsFor("src/x.ts", `first\n${line}\n`)).toEqual([
      `src/x.ts:2: ${pattern}`,
    ]);
  });

  it.each([
    "swap wa",
    "swap wa now",
    "wa:other:start",
    "wa:relations:middle",
    "npm run watch",
    "npm run gato -- generate",
    "gato:modules:start",
    "kit.json",
    "scripts/gato/x",
    "kitchen",
    "wa filesystem",
    "gato files",
    "Regenerate GatoJS files",
    "Gato Test <x@example.com>",
    '"name": "@gatojs/release",',
  ])("does not flag %j", (line) => {
    expect(hitsFor("src/x.ts", `${line}\n`)).toEqual([]);
  });

  it("matches the allowlist on path segments, not on substrings", () => {
    const planted = "npm run wa -- generate\n";
    expect(hitsFor("docs/plans/x.md", planted)).toEqual([]);
    expect(hitsFor("docs/plans/deep/er/x.md", planted)).toEqual([]);
    expect(hitsFor("docs/plansX/x.md", planted)).toEqual([
      "docs/plansX/x.md:1: npm run wa",
    ]);
    expect(hitsFor("docs/plan/x.md", planted)).toEqual([
      "docs/plan/x.md:1: npm run wa",
    ]);
    expect(hitsFor("other/docs/plans/x.md", planted)).toEqual([
      "other/docs/plans/x.md:1: npm run wa",
    ]);
    expect(hitsFor("xdocs/plans/x.md", planted)).toEqual([
      "xdocs/plans/x.md:1: npm run wa",
    ]);
  });

  it.each(["plans", "adrs", "lessons", "notes", "specs"])(
    "allows legacy names under docs/%s/",
    (dir) => {
      expect(hitsFor(`docs/${dir}/x.md`, "npm run wa\n.wa/\n")).toEqual([]);
    },
  );

  it("does not allow other docs folders", () => {
    expect(hitsFor("docs/guides/x.md", "npm run wa\n")).toEqual([
      "docs/guides/x.md:1: npm run wa",
    ]);
  });

  it("allows docs/lessons.md only as the exact file", () => {
    expect(hitsFor("docs/lessons.md", "npm run wa\n")).toEqual([]);
    expect(hitsFor("docs/lessons.mdx", "npm run wa\n")).toEqual([
      "docs/lessons.mdx:1: npm run wa",
    ]);
    expect(hitsFor("docs/lessons.md/x.md", "npm run wa\n")).toEqual([
      "docs/lessons.md/x.md:1: npm run wa",
    ]);
  });

  it("no longer allows the removed compatibility stub paths", () => {
    expect(hitsFor("kit/kit.json", '{ "kitOnly": ["**"] }\n')).toEqual([
      "kit/kit.json:1: kitOnly",
    ]);
    expect(hitsFor("kit/modules/jobs.json", "kitOnly\n")).toEqual([
      "kit/modules/jobs.json:1: kitOnly",
    ]);
    expect(hitsFor(".wa/bin/wa.mjs", "npm run wa\n")).toEqual([
      ".wa/bin/wa.mjs:1: npm run wa",
    ]);
  });

  it.each([
    "kit",
    ".wa/bin/wa.mjs",
    "scripts/gato/ci",
    ".prettierignore",
    "gato/CLAUDE.md",
    "gato/README.md",
    "gato/gato.json",
    "gato/release/set-gato-version.mjs",
    "gato/release/release.config.mjs",
    "scripts/gato/__tests__/compat-stubs.test.ts",
    "packages/gato-cli/src/source/__tests__/repository-stubs.test.ts",
  ])("keeps %s off the allowlist", (allowedPath) => {
    expect(ALLOWLIST.map((entry) => entry.path)).not.toContain(allowedPath);
  });

  it("allows nothing in .wa/bin and nothing named kit", () => {
    expect(hitsFor(".wa/bin/other.mjs", "kitOnly\n")).toEqual([
      ".wa/bin/other.mjs:1: kitOnly",
    ]);
    expect(hitsFor("kit/kit.json", "kitOnly\n")).toEqual([
      "kit/kit.json:1: kitOnly",
    ]);
    expect(hitsFor(".wa/kit.json", "x\n")).toEqual([]);
    expect(hitsFor("kitX/kit.json", "kitOnly\n")).toEqual([
      "kitX/kit.json:1: kitOnly",
    ]);
    expect(hitsFor("src/kit/x.ts", "kitOnly\n")).toEqual([
      "src/kit/x.ts:1: kitOnly",
    ]);
  });

  it("allows the migration code and its tests", () => {
    const planted = "kitOnly\n.wa/\n";
    expect(hitsFor("packages/gato-cli/src/migrate/steps.ts", planted)).toEqual(
      [],
    );
    expect(
      hitsFor("packages/gato-cli/src/migrate/__tests__/steps.test.ts", planted),
    ).toEqual([]);
    expect(hitsFor("packages/gato-cli/src/migrateX/steps.ts", planted)).toEqual(
      [
        "packages/gato-cli/src/migrateX/steps.ts:1: kitOnly",
        "packages/gato-cli/src/migrateX/steps.ts:2: .wa/",
      ],
    );
    expect(hitsFor("src/migrate/steps.ts", "kitOnly\n")).toEqual([
      "src/migrate/steps.ts:1: kitOnly",
    ]);
  });

  it("allows the single-file entries only at their exact path", () => {
    const planted = "wa:modules:start\n";
    for (const allowed of [
      "packages/gato-cli/src/assemble/hash.ts",
      "scripts/gato/__tests__/no-legacy-names.test.ts",
      "scripts/gato/legacy-names.ts",
    ]) {
      expect(hitsFor(allowed, planted)).toEqual([]);
    }
    expect(hitsFor("packages/gato-cli/src/assemble/hash.tsx", planted)).toEqual(
      ["packages/gato-cli/src/assemble/hash.tsx:1: wa:modules:start"],
    );
    expect(hitsFor("packages/gato-cli/src/assemble/other.ts", planted)).toEqual(
      ["packages/gato-cli/src/assemble/other.ts:1: wa:modules:start"],
    );
    expect(hitsFor("gato/release/other.mjs", planted)).toEqual([
      "gato/release/other.mjs:1: wa:modules:start",
    ]);
    expect(hitsFor("gato/release/set-gato-version.mjs", planted)).toEqual([
      "gato/release/set-gato-version.mjs:1: wa:modules:start",
    ]);
    expect(
      hitsFor("scripts/gato/__tests__/compat-stubs.test.ts", planted),
    ).toEqual([
      "scripts/gato/__tests__/compat-stubs.test.ts:1: wa:modules:start",
    ]);
  });

  it("no longer allows the CI scripts directory", () => {
    const planted = "npm run wa -- update\n";
    expect(hitsFor("scripts/gato/ci/old-clis.sh", planted)).toEqual([
      "scripts/gato/ci/old-clis.sh:1: npm run wa",
    ]);
    expect(hitsFor("scripts/gato/ci/deep/x.sh", planted)).toEqual([
      "scripts/gato/ci/deep/x.sh:1: npm run wa",
    ]);
  });

  test.prop([fc.stringMatching(/^[xyz \n]{0,200}$/)])(
    "reports nothing for text made of letters outside every pattern",
    (content) => {
      expect(hitsFor("src/x.ts", content)).toEqual([]);
    },
  );

  test.prop([fc.nat({ max: 30 })])(
    "reports the line number of the planted name",
    (cleanLinesBefore) => {
      const content = `${"clean\n".repeat(cleanLinesBefore)}kitOnly\nclean\n`;
      expect(hitsFor("AGENTS.md", content)).toEqual([
        `AGENTS.md:${cleanLinesBefore + 1}: kitOnly`,
      ]);
    },
  );

  test.prop([
    fc.constantFrom("docs/plans/a.md", "docs/specs/b/c.md"),
    fc.constantFrom("npm run wa", "kitOnly", ".wa/", "scripts/kit/"),
  ])("never reports a planted name in an allowlisted path", (file, name) => {
    expect(hitsFor(file, `a\n${name}\n`)).toEqual([]);
  });
});

describe("listTrackedFiles", () => {
  const temporaryDirs: string[] = [];

  afterEach(() => {
    for (const dir of temporaryDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function createRepo(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "legacy-names-"));
    temporaryDirs.push(dir);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, stdio: "pipe" });
    git("init", "-q");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "T");
    git("config", "commit.gpgsign", "false");
    return dir;
  }

  function git(dir: string, ...args: string[]) {
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  }

  it("returns committed files with their content", () => {
    const dir = createRepo();
    mkdirSync(path.join(dir, "src"));
    writeFileSync(path.join(dir, "src/a.ts"), "export const a = 1;\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "init");

    expect(listTrackedFiles(dir)).toEqual([
      { path: "src/a.ts", content: "export const a = 1;\n" },
    ]);
  });

  it("includes a staged file that is not committed", () => {
    const dir = createRepo();
    writeFileSync(path.join(dir, "committed.md"), "ok\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "init");
    writeFileSync(path.join(dir, "AGENTS.md"), "npm run wa -- generate\n");
    git(dir, "add", "AGENTS.md");

    const files = listTrackedFiles(dir);

    expect(files.map((file) => file.path).sort()).toEqual([
      "AGENTS.md",
      "committed.md",
    ]);
    expect(findLegacyNames(files)).toEqual(["AGENTS.md:1: npm run wa"]);
  });

  it("finds a legacy name in a repository where nothing is committed yet", () => {
    const dir = createRepo();
    writeFileSync(path.join(dir, "x.ts"), "a\nkitOnly\n");
    git(dir, "add", "x.ts");

    expect(findLegacyNames(listTrackedFiles(dir))).toEqual(["x.ts:2: kitOnly"]);
  });

  it("leaves out files git does not track", () => {
    const dir = createRepo();
    writeFileSync(path.join(dir, "tracked.md"), "a\n");
    git(dir, "add", "tracked.md");
    writeFileSync(path.join(dir, "untracked.md"), "kitOnly\n");

    expect(listTrackedFiles(dir).map((file) => file.path)).toEqual([
      "tracked.md",
    ]);
  });

  it("returns an empty list for a repository without files", () => {
    expect(listTrackedFiles(createRepo())).toEqual([]);
  });
});

describe("the repository", () => {
  it("contains no legacy wa or kit names outside the allowlist", () => {
    expect(findLegacyNames(listTrackedFiles(repoRoot))).toEqual([]);
  });
});

describe("findLegacyNames: kit- migration names", () => {
  it("flags a prisma migration name starting with kit- in a source file", () => {
    expect(
      hitsFor(
        "packages/gato-cli/src/update/report.ts",
        "hints.push(`npx prisma migrate dev --name kit-${version}`);\n",
      ),
    ).toEqual([
      "packages/gato-cli/src/update/report.ts:1: migrate dev --name kit-",
    ]);
  });

  it("accepts a prisma migration name starting with gatojs-", () => {
    expect(
      hitsFor(
        "packages/gato-cli/src/update/report.ts",
        "hints.push(`npx prisma migrate dev --name gatojs-${version}`);\n",
      ),
    ).toEqual([]);
  });
});
