// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  LONG_FORM_ALLOWED,
  executableFiles,
  findLongForm,
  findNpxGatoCreate,
  findUnsafeNpxGato,
  readableFiles,
  trackedTextFiles,
} from "../npx-gato";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const EQUIVALENT_SENTENCE =
  "`npx gato <command>` runs the project's gato-cli; `npm run gato -- <command>` does the same without `node_modules`.";

const temporaryDirs: string[] = [];

afterEach(() => {
  for (const dir of temporaryDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function write(dir: string, relative: string, content: string | Buffer) {
  mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
  writeFileSync(path.join(dir, relative), content);
}

function repositoryWith(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "npx-gato-"));
  temporaryDirs.push(dir);
  for (const [relative, content] of Object.entries(files)) {
    write(dir, relative, content);
  }
  execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "pipe" });
  execFileSync("git", ["add", "-A", "-f"], { cwd: dir, stdio: "pipe" });
  return dir;
}

function pathsOf(files: { path: string }[]): string[] {
  return files.map((file) => file.path);
}

describe("findUnsafeNpxGato", () => {
  it.each([
    "npx gato generate",
    "npx -y gato generate",
    "npx --yes gato",
    "npx gato@latest add x",
    "npm exec gato -- list",
    "npm exec -- gato list",
    "npx --package gato gato list",
    "npx -p gato gato",
    '"gato:x": "npx gato generate"',
    'spawn("npx", ["gato", "generate"]);',
    'spawn("npx", ["-y", "gato"]);',
    "/usr/bin/npx gato x",
    "node_modules/.bin/npx gato x",
    "npx.cmd gato x",
    "npm.cmd exec gato",
    "npx --cache /tmp/x gato x",
    "npx --loglevel silent gato x",
    "npm --prefix x exec gato",
    "npm x gato list",
    "npx -p x -p gato y",
    "npx --package x --package gato y",
    "npx --package=gato y",
    "npx -p gato y",
    "npx --workspace x gato list",
    "npx --workspace=x gato list",
    "npx gato update 1.0.0 --no-install",
    "npx -w x gato list",
    "npx -C x gato list",
    "npx --registry http://localhost gato list",
    "npx --userconfig x gato list",
    "/usr/bin/npm exec gato",
    "npx -p gato -p x y",
    "npm -p gato exec y",
    "'npx gato x'",
    '"npx gato x"',
    "`npx gato x`",
    "true;npx gato x",
    "true|npx gato x",
    "true&&npx gato x",
    "$(npx gato x)",
    "$(npx gato)",
    "{npx gato}",
    "[npx gato]",
    "{npx gato x}",
    "[npx gato x]",
    "<npx gato x>",
    "*npx gato x*",
    "a,npx gato,x",
    "npx gato>out",
    "npx gato a && npx gato b",
  ])("reports %s with its path and line", (command) => {
    expect(
      findUnsafeNpxGato([
        { path: "scripts/x.sh", content: `set -e\n\n  ${command}\ndone\n` },
      ]),
    ).toEqual([`scripts/x.sh:3: ${command}`]);
  });

  it.each([
    "npx gato-cli@latest help",
    "npx --no-install gato --version",
    "npx --no gato --version",
    "npm run gato -- generate",
    "node .gato/bin/gato.mjs skills link",
    "npx gatos",
    "npx prisma generate",
    'spawn("npx", ["--no-install", "gato"]);',
    'spawn("npx", ["prisma", "generate"]);',
    "npx -p gato-cli gato list",
    "npx --no-install --cache /tmp/x gato x",
    "npx --cache /tmp/x --no-install gato x",
    "npm --prefix x run gato -- list",
    "mynpx gato x",
    "npxify gato x",
    "npx-cmd gato x",
    "mynpm exec gato",
    "npmrc exec gato",
    "npm prefix gato",
    "npm execute gato",
    "npm --no-install exec gato",
    "npx @acme/gato x",
  ])("accepts %s", (command) => {
    expect(
      findUnsafeNpxGato([
        { path: "scripts/x.sh", content: `set -e\n${command}\n` },
      ]),
    ).toEqual([]);
  });

  it.each([
    "npx --no-install gato --version && npx gato generate",
    "npx gato-cli@latest help && npx gato generate",
    "npx prisma generate && npx gato generate",
  ])("reports an unsafe command after a safe one: %s", (line) => {
    expect(
      findUnsafeNpxGato([{ path: "scripts/x.sh", content: `\n${line}\n` }]),
    ).toEqual([`scripts/x.sh:2: ${line}`]);
  });

  it("accepts npx prisma generate followed by npm run gato on one line", () => {
    expect(
      findUnsafeNpxGato([
        {
          path: "scripts/x.sh",
          content: "npx prisma generate && npm run gato -- generate\n",
        },
      ]),
    ).toEqual([]);
  });

  it("reports every violation in input order and in line order", () => {
    expect(
      findUnsafeNpxGato([
        { path: "z.sh", content: "npx gato a\nok\nnpx gato b\n" },
        { path: "clean.sh", content: "npm run gato -- list\n" },
        { path: "a.sh", content: "ok\nnpx gato c\n" },
      ]),
    ).toEqual([
      "z.sh:1: npx gato a",
      "z.sh:3: npx gato b",
      "a.sh:2: npx gato c",
    ]);
  });

  it.each([
    ["an argument array", 'run("npx",\n  ["gato", "x"])', '3: run("npx",'],
    [
      "an argument array with one item per line",
      'run(\n  "npx",\n  [\n    "-y",\n    "gato",\n  ],\n)',
      '4: "npx",',
    ],
    ["a continued shell line", "npx \\\n  gato list", "3: npx \\"],
    [
      "a shell command continued after its flags",
      "npx \\\n  --yes \\\n  gato list",
      "3: npx \\",
    ],
    ["a continued npm exec", "npm exec \\\n  gato list", "3: npm exec \\"],
  ])(
    "reports %s once, at the line of its npx or npm word",
    (_name, command, reported) => {
      expect(
        findUnsafeNpxGato([
          { path: "scripts/x.mjs", content: `a\nb\n${command}\nc\n` },
        ]),
      ).toEqual([`scripts/x.mjs:${reported}`]);
    },
  );

  it.each([
    ["an argument array", 'run("npx",\n  ["--no-install", "gato", "x"])'],
    ["a continued shell line", "npx \\\n  --no-install \\\n  gato list"],
    ["another package", 'run("npx",\n  ["gato-cli", "x"])'],
  ])("accepts a safe command split over lines: %s", (_name, command) => {
    expect(
      findUnsafeNpxGato([
        { path: "scripts/x.mjs", content: `a\n${command}\nb\n` },
      ]),
    ).toEqual([]);
  });

  it("reports the unsafe command on the line after a safe one", () => {
    expect(
      findUnsafeNpxGato([
        {
          path: "x.sh",
          content: "npx --no-install gato list\nnpx gato list\n",
        },
      ]),
    ).toEqual(["x.sh:2: npx gato list"]);
  });

  const harmlessFlags = fc.array(
    fc.constantFrom(
      "-y",
      "--yes",
      "--quiet",
      "--cache /tmp/x",
      "--cache=/tmp/x",
      "--loglevel silent",
      "--loglevel=silent",
      "--workspace x",
      "--workspace=x",
    ),
    { maxLength: 5 },
  );

  test.prop([harmlessFlags])(
    "reports npx gato behind any mix of harmless flags",
    (flags) => {
      const command = ["npx", ...flags, "gato list"].join(" ");
      expect(
        findUnsafeNpxGato([{ path: "x.sh", content: `ok\n${command}\n` }]),
      ).toEqual([`x.sh:2: ${command}`]);
    },
  );

  test.prop([harmlessFlags, harmlessFlags])(
    "accepts npx gato with --no-install anywhere among harmless flags",
    (before, after) => {
      const command = [
        "npx",
        ...before,
        "--no-install",
        ...after,
        "gato list",
      ].join(" ");
      expect(
        findUnsafeNpxGato([{ path: "x.sh", content: `ok\n${command}\n` }]),
      ).toEqual([]);
    },
  );

  it("returns nothing for an empty file list", () => {
    expect(findUnsafeNpxGato([])).toEqual([]);
  });

  test.prop([fc.nat({ max: 30 })])(
    "reports the line of the planted command",
    (cleanLinesBefore) => {
      expect(
        findUnsafeNpxGato([
          {
            path: "x.sh",
            content: `${"clean\n".repeat(cleanLinesBefore)}npx gato list\nclean\n`,
          },
        ]),
      ).toEqual([`x.sh:${cleanLinesBefore + 1}: npx gato list`]);
    },
  );
});

describe("executableFiles", () => {
  it.each([
    "package.json",
    "packages/gato-cli/package.json",
    "gato/release/package.json",
    "gato/modules/core.json",
    ".github/workflows/ci.yml",
    ".github/workflows/gatojs.yml",
    "ci/storage.integration-steps.yml",
    ".husky/pre-commit",
    ".claude/hooks/protect-gato-files.mjs",
    ".claude/settings.json",
    "Dockerfile",
    "docker/worker.Dockerfile",
    "docker/jobs.compose.yml",
    "docker-compose.yml",
    "docker-compose.selfhost.yml",
    "scripts/gato/ci/scaffold-smoke.sh",
    "packages/create-gato-app/scripts/smoke-pack.sh",
    "gato/egress-check/Dockerfile",
    ".lintstagedrc.json",
    "scripts/dev.ts",
    "scripts/gato/e2e/build-app.mjs",
    "scripts/gato/verify-assembled.ts",
    "gato/release/set-gato-version.mjs",
    "gato/release/release.config.mjs",
    "packages/gato-cli/bundle.mjs",
    "packages/gato-cli/link-workspace-bin.mjs",
    ".agents/skills/gato-ui-screenshots/scripts/capture.mjs",
    "eslint.config.mjs",
  ])("holds %s of this repository", (file) => {
    expect(pathsOf(executableFiles(repoRoot))).toContain(file);
  });

  it.each([
    "scripts/lib/architecture/extension-points.ts",
    "scripts/gato/npx-gato.ts",
    "scripts/gato/__tests__/no-legacy-names.test.ts",
    ".gato/bin/gato.mjs",
    "gato/release/__tests__/set-gato-version.test.mjs",
  ])("leaves out %s of this repository", (file) => {
    expect(pathsOf(executableFiles(repoRoot))).not.toContain(file);
  });

  it("holds no Markdown of this repository", () => {
    expect(
      pathsOf(executableFiles(repoRoot)).filter((file) => file.endsWith(".md")),
    ).toEqual([]);
  });

  it("holds a workflow with the .yaml extension", () => {
    const dir = repositoryWith({
      ".github/workflows/x.yaml": "on: push\n",
      ".github/x.yaml": "a: b\n",
    });

    expect(pathsOf(executableFiles(dir))).toEqual([".github/workflows/x.yaml"]);
  });

  it.each([
    "deep/package.json",
    "gato/modules/x.json",
    ".github/workflows/x.test.yml",
    "ci/x.yaml",
    ".husky/pre-push",
    ".claude/hooks/pre",
    ".claude/settings.json",
    "deep/x.Dockerfile",
    "docker/x.conf",
    "deep/docker-compose.x.yaml",
    "docker-compose.test.yml",
    ".lintstagedrc.json",
    "deep/x.sh",
    "deep/x.test.sh",
    "deep/x.js",
    "deep/x.mjs",
    "deep/x.cjs",
    "deep/.gato/bin/x.mjs",
    "scripts/lib/x.mjs",
    "my__tests__/x.mjs",
    "docs/x.md.mjs",
    "scripts/deep/x.ts",
    "scripts/latest.ts",
  ])("holds %s", (file) => {
    expect(pathsOf(executableFiles(repositoryWith({ [file]: "a\n" })))).toEqual(
      [file],
    );
  });

  it.each([
    "deep/x.json",
    "xpackage.json",
    "package.json.bak",
    "deep/gato/modules/x.json",
    "gato/modules/deep/x.json",
    "gato/modules/x.json.bak",
    "deep/.github/workflows/x.yml",
    ".github/workflows/deep/x.yml",
    ".github/workflows/x.yml.bak",
    "deep/ci/x.yml",
    "ci/deep/x.yml",
    "ci/x.yml.bak",
    "deep/.husky/pre-push",
    "deep/.claude/hooks/pre",
    "deep/.claude/settings.json",
    ".claude/settings.json.bak",
    "deep/xDockerfile",
    "Dockerfile.bak",
    "deep/docker/x.conf",
    "xdocker-compose.yml",
    "docker-compose.yml.bak",
    "deep/.lintstagedrc.json",
    ".lintstagedrc.json.bak",
    "x.sh.bak",
    "x.mjs.bak",
    "x.jsx",
    "deep/scripts/x.ts",
    "scripts/x.ts.bak",
    "scripts/lib/x.ts",
    "scripts/x.test.ts",
    "deep/x.test.js",
    "deep/x.test.mjs",
    "deep/x.test.cjs",
    ".claude/hooks/x.test.mjs",
    ".gato/bin/x.mjs",
    "__tests__/helper.mjs",
    "deep/__tests__/helper.mjs",
    ".claude/hooks/README.md",
  ])("leaves out %s", (file) => {
    expect(pathsOf(executableFiles(repositoryWith({ [file]: "a\n" })))).toEqual(
      [],
    );
  });

  it("lets the check find npx gato in every kind of executable file", () => {
    const dir = repositoryWith({
      ".claude/hooks/x.mjs": 'run("npx gato generate");\n',
      ".claude/settings.json":
        '{\n  "hooks": {\n    "command": "npx gato skills link"\n  }\n}\n',
      ".github/workflows/x.yml": "jobs:\n  a:\n    run: npx gato generate\n",
      ".husky/pre-push": "\nnpx gato doctor\n",
      Dockerfile: "FROM node\nRUN npx -y gato generate\n",
      ".github/workflows/y.yaml": "jobs:\n  a:\n    run: npx gato list\n",
      "deep/er/x.mjs": '\nrun("npx",\n  ["gato", "list"]);\n',
      "deep/er/x.cjs": "\nnpx gato list\n",
      "deep/er/x.js": "\nnpx gato list\n",
      ".gato/bin/gato.mjs": "npx gato list\n",
      "deep/__tests__/x.test.mjs": "npx gato list\n",
      "deep/er/x.test.js": "npx gato list\n",
      "ci/x.yml": "steps:\n  - run: npx gato list\n",
      "docker-compose.x.yml": "services:\n  command: npx gato list\n",
      "docker/x.Dockerfile": "FROM node\nRUN npx gato list\n",
      "gato/modules/x.json": '{\n  "gato:x": "npx gato generate"\n}\n',
      "package.json":
        '{\n  "scripts": {\n    "postinstall": "npx gato skills link"\n  }\n}\n',
      "packages/a/package.json": '{\n  "prepare": "npx gato generate"\n}\n',
      "tools/deep/x.sh": "set -e\nnpx gato generate\n",
      ".lintstagedrc.json": '{\n  "*.ts": ["npx gato generate"]\n}\n',
      "deep/er/Dockerfile": "FROM node\nRUN npx gato list\n",
      "deep/er/x.Dockerfile": "FROM node\nRUN npx gato list\n",
      "scripts/x.ts": '\nspawn("npx", ["gato", "list"]);\n',
      "scripts/deep/x.mjs": '\nspawn("npx", ["gato", "list"]);\n',
      "scripts/lib/x.ts": "npx gato generate\n",
      "scripts/deep/__tests__/x.test.ts": "npx gato generate\n",
      "scripts/gato/npx-gato.ts": "npx gato generate\n",
      "README.md": "npx gato generate\n",
      "docker/README.md": "npx gato generate\n",
      ".claude/hooks/README.md": "npx gato generate\n",
    });

    expect(findUnsafeNpxGato(executableFiles(dir)).sort()).toEqual(
      [
        '.claude/hooks/x.mjs:1: run("npx gato generate");',
        '.claude/settings.json:3: "command": "npx gato skills link"',
        ".github/workflows/x.yml:3: run: npx gato generate",
        ".github/workflows/y.yaml:3: run: npx gato list",
        'deep/er/x.mjs:2: run("npx",',
        "deep/er/x.cjs:2: npx gato list",
        "deep/er/x.js:2: npx gato list",
        ".husky/pre-push:2: npx gato doctor",
        "Dockerfile:2: RUN npx -y gato generate",
        "ci/x.yml:2: - run: npx gato list",
        "docker-compose.x.yml:2: command: npx gato list",
        "docker/x.Dockerfile:2: RUN npx gato list",
        'gato/modules/x.json:2: "gato:x": "npx gato generate"',
        'package.json:3: "postinstall": "npx gato skills link"',
        'packages/a/package.json:2: "prepare": "npx gato generate"',
        "tools/deep/x.sh:2: npx gato generate",
        '.lintstagedrc.json:2: "*.ts": ["npx gato generate"]',
        "deep/er/Dockerfile:2: RUN npx gato list",
        "deep/er/x.Dockerfile:2: RUN npx gato list",
        'scripts/x.ts:2: spawn("npx", ["gato", "list"]);',
        'scripts/deep/x.mjs:2: spawn("npx", ["gato", "list"]);',
      ].sort(),
    );
  });
});

describe("trackedTextFiles", () => {
  it("returns tracked files with their content and leaves out untracked and binary files", () => {
    const dir = repositoryWith({
      "docs/a.md": "one\ntwo\n",
      "image.bin": Buffer.from([1, 0, 2]),
    });
    write(dir, "untracked.md", "npx gato generate\n");

    expect(trackedTextFiles(dir)).toEqual([
      { path: "docs/a.md", content: "one\ntwo\n" },
    ]);
  });
});

describe("findNpxGatoCreate", () => {
  it("reports npx gato create, npx -y gato create and npx gato@latest create in any text file", () => {
    expect(
      findNpxGatoCreate([
        { path: "docs/x.md", content: "# T\n\n  npx gato create app\n" },
        { path: "src/x.ts", content: "a\nnpx gato@latest create app\n" },
        { path: "x.sh", content: "a\nb\nc\nnpx -y gato create app\n" },
      ]),
    ).toEqual([
      "docs/x.md:3: npx gato create app",
      "src/x.ts:2: npx gato@latest create app",
      "x.sh:4: npx -y gato create app",
    ]);
  });

  it.each([
    "npx gato -- create a",
    "npx gato --yes create a",
    "npx -p gato gato create a",
    "Run npx gato create.",
    "npx gato create a, npx gato create b",
  ])("reports %s once", (line) => {
    expect(
      findNpxGatoCreate([{ path: "docs/x.md", content: `a\n${line}\n` }]),
    ).toEqual([`docs/x.md:2: ${line}`]);
  });

  it.each([
    "npx gato-cli@latest create app",
    "npx -y gato-cli@latest create app",
    "npx gato new feature create",
    "npm run gato -- create app",
    "npx -p gato y create",
    "npx gato create-x",
    "npx gato list create",
    "npx -p gato-cli gato create a",
    "npx gato recreate",
    "npx gato created",
  ])("accepts %s", (line) => {
    expect(
      findNpxGatoCreate([{ path: "docs/x.md", content: `${line}\n` }]),
    ).toEqual([]);
  });

  it.each([
    ["a continued shell line", "npx \\\n  gato create a", "2: npx \\"],
    ["an argument array", 'run("npx",\n  ["gato", "create"])', '2: run("npx",'],
    [
      "a subcommand on the last line",
      "npx --yes \\\n  gato \\\n  create a",
      "2: npx --yes \\",
    ],
  ])(
    "reports create split over lines at its npx word: %s",
    (_name, command, reported) => {
      expect(
        findNpxGatoCreate([{ path: "x.md", content: `a\n${command}\nb\n` }]),
      ).toEqual([`x.md:${reported}`]);
    },
  );

  it.each([
    "docs/plans/2026-12-24-npx-gato.md",
    "docs/plans/old.md",
    "docs/specs/old.md",
    "docs/adrs/01-old.md",
    "docs/notes/old.md",
    "docs/lessons/old.md",
    "scripts/gato/npx-gato.ts",
    "scripts/gato/__tests__/npx-gato.test.ts",
  ])("skips %s", (file) => {
    expect(
      findNpxGatoCreate([{ path: file, content: "npx gato create app\n" }]),
    ).toEqual([]);
  });

  it("does not skip a path that only looks like a historical directory", () => {
    expect(
      findNpxGatoCreate([
        { path: "docs/plansX/a.md", content: "npx gato create app\n" },
        { path: "other/docs/plans/a.md", content: "npx gato create app\n" },
      ]),
    ).toEqual([
      "docs/plansX/a.md:1: npx gato create app",
      "other/docs/plans/a.md:1: npx gato create app",
    ]);
  });
});

describe("findLongForm", () => {
  it("reports a long form in a document that is not in LONG_FORM_ALLOWED", () => {
    expect(
      findLongForm([
        {
          path: "CONTRIBUTING.md",
          content: "# T\n\n  Run `npm run gato -- planted` now.\nend\n",
        },
        { path: "AGENTS.md", content: "npx gato generate\n" },
      ]),
    ).toEqual(["CONTRIBUTING.md:3: Run `npm run gato -- planted` now."]);
  });

  it("allows the equivalent sentence in README.md, compared after trimming", () => {
    expect(
      findLongForm([
        { path: "README.md", content: `a\n  ${EQUIVALENT_SENTENCE}  \n` },
      ]),
    ).toEqual([]);
  });

  it("does not allow the same line in another document", () => {
    expect(
      findLongForm([
        { path: "CONTRIBUTING.md", content: `a\n${EQUIVALENT_SENTENCE}\n` },
      ]),
    ).toEqual([`CONTRIBUTING.md:2: ${EQUIVALENT_SENTENCE}`]);
  });

  it("does not allow a longer line that contains an allowed line", () => {
    expect(
      findLongForm([
        { path: "README.md", content: `a\n${EQUIVALENT_SENTENCE} More.\n` },
      ]),
    ).toEqual([`README.md:2: ${EQUIVALENT_SENTENCE} More.`]);
  });
});

describe("LONG_FORM_ALLOWED", () => {
  it("names only lines that still exist, trimmed, in their file", () => {
    const tracked = trackedTextFiles(repoRoot);

    expect(LONG_FORM_ALLOWED.length).toBeGreaterThan(0);
    expect(
      LONG_FORM_ALLOWED.filter(
        (entry) =>
          !tracked
            .find((file) => file.path === entry.path)
            ?.content.split("\n")
            .some((line) => line.trim() === entry.line),
      ),
    ).toEqual([]);
  });

  it("names only lines that hold the long form", () => {
    expect(
      LONG_FORM_ALLOWED.filter(
        (entry) => !entry.line.includes("npm run gato --"),
      ),
    ).toEqual([]);
  });
});

describe("readableFiles", () => {
  it.each([
    "AGENTS.md",
    "CLAUDE.md",
    "README.md",
    "CONTRIBUTING.md",
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".agents/skills/gato-new-module/SKILL.md",
    ".agents/skills/gato-code-review/SKILL.md",
    ".agents/skills/gato-extend/SKILL.md",
    ".agents/skills/gato-upgrade-dependency/SKILL.md",
    "gato/README.md",
    "gato/CLAUDE.md",
    "docs/self-hosting.md",
    "docs/17-encryption-module.md",
    "docs/18-legal-module.md",
    "docs/19b-jobs-module-usage.md",
    "docs/21b-dev-console-usage.md",
    "packages/gato-cli/README.md",
    "packages/create-gato-app/README.md",
  ])("holds %s", (file) => {
    expect(pathsOf(readableFiles(repoRoot))).toContain(file);
  });

  it("leaves out Markdown of tests, history and other file types", () => {
    const dir = repositoryWith({
      "a.md": "a\n",
      "a.md.txt": "a\n",
      "deep/__tests__/b.md": "a\n",
      "docs/plans/c.md": "a\n",
    });

    expect(pathsOf(readableFiles(dir))).toEqual(["a.md"]);
  });
});

describe("this repository", () => {
  it("runs no npx gato in a script, workflow, hook or Dockerfile", () => {
    expect(findUnsafeNpxGato(executableFiles(repoRoot))).toEqual([]);
  });

  it("quotes the doctor line about schedules with npx gato in the jobs document", () => {
    const jobsDocument = trackedTextFiles(repoRoot).find(
      (file) => file.path === "docs/19-jobs-module.md",
    );

    expect(jobsDocument?.content).toContain(
      "`jobs: <file> declares schedules, but the jobs module is not installed (add it with npx gato add jobs)`",
    );
  });

  it("names npx gato locales in EXTENSION_POINTS.md", () => {
    const catalog = trackedTextFiles(repoRoot).find(
      (file) => file.path === "EXTENSION_POINTS.md",
    );

    expect(catalog?.content).toContain(
      "Change them with `npx gato locales <codes> [--default <code>]`; `npx gato locales fill <code>` copies missing keys from English.",
    );
  });

  it("names npx gato create nowhere", () => {
    expect(findNpxGatoCreate(trackedTextFiles(repoRoot))).toEqual([]);
  });

  it("uses the long form in documents only where it is allowed", () => {
    expect(findLongForm(readableFiles(repoRoot))).toEqual([]);
  });
});
