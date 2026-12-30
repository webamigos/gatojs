// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { create } from "../../../packages/gato-cli/src/commands/create";
import { update } from "../../../packages/gato-cli/src/commands/update";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const TIMEOUT = 120_000;
const OLDER_VERSION = "0.0.1";
const LOCKED_ONLY_FOR_STORYBOOK = [
  "node_modules/@mdx-js/react",
  "node_modules/@storybook/nextjs-vite",
  "node_modules/oxc-resolver",
  "node_modules/storybook",
  "node_modules/vite-plugin-storybook-nextjs",
];
const COMPARED_FILES = [
  "package.json",
  "package-lock.json",
  "Dockerfile",
  "docker/worker.Dockerfile",
];

type PackageJson = {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
type Lock = { packages: Record<string, unknown> };

const temporary: string[] = [];

function temporaryDirectory(): string {
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "gato-storybook-")),
  );
  temporary.push(directory);
  return directory;
}

function git(directory: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd: directory, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
}

function read(directory: string, file: string): string {
  return fs.readFileSync(path.join(directory, file), "utf8");
}

function json<T>(directory: string, file: string): T {
  return JSON.parse(read(directory, file)) as T;
}

function namesStorybook(text: string): boolean {
  return text.toLowerCase().includes("storybook");
}

function filesOf(directory: string): string[] {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(directory, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/"),
    )
    .filter((file) => !file.startsWith(".git/"));
}

function storybookScripts(directory: string): string[] {
  return Object.entries(json<PackageJson>(directory, "package.json").scripts)
    .filter((entry) => entry.some(namesStorybook))
    .map(([name]) => name);
}

function storybookLockEntries(directory: string): string[] {
  return Object.entries(json<Lock>(directory, "package-lock.json").packages)
    .filter(([key, entry]) => namesStorybook(key + JSON.stringify(entry)))
    .map(([key]) => key);
}

const everyModule = fs
  .readdirSync(path.join(repoRoot, "gato/modules"))
  .filter((file) => file.endsWith(".json"))
  .map((file) => path.basename(file, ".json"));

async function createProject(
  source: string,
  modules: string[],
): Promise<string> {
  const target = path.join(temporaryDirectory(), "acme-shop");
  await create({
    target,
    kitDir: source,
    modules,
    locales: null,
    defaultLocale: null,
    title: null,
    adminEmail: null,
    yes: true,
    setup: false,
    install: false,
    git: false,
    runner: async () => {},
    prompter: {
      ask: async (_question, fallback) => fallback,
      confirm: async (_question, fallback) => fallback,
      select: async () => [],
    },
    log: () => {},
  });
  return target;
}

function sourceBeforeStorybook(): string {
  const directory = temporaryDirectory();
  git(repoRoot, "checkout-index", "--all", "--force", `--prefix=${directory}/`);
  fs.rmSync(path.join(directory, "apps/storybook"), {
    recursive: true,
    force: true,
  });
  const config = json<Record<string, unknown>>(directory, "gato/gato.json");
  fs.writeFileSync(
    path.join(directory, "gato/gato.json"),
    JSON.stringify({ ...config, version: OLDER_VERSION }, null, 2),
  );
  const packageJson = json<PackageJson>(directory, "package.json");
  const scripts = Object.fromEntries(
    Object.entries(packageJson.scripts).filter(
      (entry) => !entry.some(namesStorybook),
    ),
  );
  fs.writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify({ ...packageJson, scripts }, null, 2),
  );
  git(directory, "init", "-q");
  git(directory, "add", "-A");
  return directory;
}

afterAll(() => {
  for (const directory of temporary.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}, TIMEOUT);

describe("the storybook package of this repository", () => {
  it("is in git under apps/storybook", () => {
    expect(git(repoRoot, "ls-files", "apps/storybook").split("\n")).toEqual(
      expect.arrayContaining([
        "apps/storybook/package.json",
        "apps/storybook/.storybook/main.ts",
        "apps/storybook/.storybook/preview.tsx",
      ]),
    );
  });

  it("is started and built by two root scripts", () => {
    expect(storybookScripts(repoRoot).sort()).toEqual([
      "storybook",
      "storybook:build",
    ]);
  });

  it("is listed in gatoOnly", () => {
    expect(
      json<{ gatoOnly: string[] }>(repoRoot, "gato/gato.json").gatoOnly,
    ).toContain("apps/storybook/**");
  });

  it("adds its packages to the lockfile", () => {
    const { packages } = json<Lock>(repoRoot, "package-lock.json");
    expect(
      ["apps/storybook", ...LOCKED_ONLY_FOR_STORYBOOK].filter(
        (name) => !(name in packages),
      ),
    ).toEqual([]);
  });
});

describe("a project created from this repository with every module", () => {
  let project: string;

  beforeAll(async () => {
    project = await createProject(repoRoot, everyModule);
  }, TIMEOUT);

  it("has no apps/storybook although the repository has it", () => {
    expect(fs.existsSync(path.join(repoRoot, "apps/storybook"))).toBe(true);
    expect(fs.existsSync(path.join(project, "apps/storybook"))).toBe(false);
  });

  it("has no storybook script although the repository has them", () => {
    expect(storybookScripts(repoRoot)).toContain("storybook");
    expect(storybookScripts(project)).toEqual([]);
  });

  it("keeps the other scripts of the repository", () => {
    expect(json<PackageJson>(project, "package.json").scripts).toMatchObject({
      dev: "tsx scripts/dev.ts",
      build: "next build",
      "worker:build": "tsx src/features/jobs/worker/build.ts",
    });
  });

  it("has no storybook dependency in package.json", () => {
    const { dependencies, devDependencies } = json<PackageJson>(
      project,
      "package.json",
    );
    expect(
      Object.keys({ ...dependencies, ...devDependencies }).filter(
        namesStorybook,
      ),
    ).toEqual([]);
  });

  it("has no storybook entry in the lockfile although the repository has them", () => {
    expect(storybookLockEntries(repoRoot)).toContain("apps/storybook");
    expect(storybookLockEntries(project)).toEqual([]);
  });

  it("locks none of the packages that only storybook needs", () => {
    const locked = Object.keys(
      json<Lock>(project, "package-lock.json").packages,
    );
    expect(
      LOCKED_ONLY_FOR_STORYBOOK.filter((name) => locked.includes(name)),
    ).toEqual([]);
  });

  it("keeps the packages of the app in the lockfile", () => {
    expect(
      Object.keys(json<Lock>(project, "package-lock.json").packages),
    ).toEqual(
      expect.arrayContaining([
        "node_modules/next",
        "node_modules/react",
        "node_modules/vite",
        "node_modules/typescript",
        "node_modules/@gatojs/env",
        "packages/env",
      ]),
    );
  });

  it.each(["Dockerfile", "docker/worker.Dockerfile"])(
    "has no line about storybook in %s",
    (file) => {
      const lines = read(project, file).split("\n");
      expect(lines).toContain("# gato:workspaces:start");
      expect(lines.filter(namesStorybook)).toEqual([]);
    },
  );

  it("names storybook in no file", () => {
    const files = filesOf(project);
    expect(files).toContain("src/components/ui/button.tsx");
    expect(
      files.filter((file) => namesStorybook(file + read(project, file))),
    ).toEqual([]);
  });
});

describe("a project updated to this repository from a version without storybook", () => {
  let project: string;
  let before: Record<string, string>;
  let result: { exitCode: 0 | 1 };

  beforeAll(async () => {
    const base = sourceBeforeStorybook();
    project = await createProject(base, ["jobs"]);
    git(project, "init", "-q");
    git(project, "add", "-A");
    git(project, "commit", "-q", "--no-verify", "-m", "initial");
    before = Object.fromEntries(
      COMPARED_FILES.map((file) => [file, read(project, file)]),
    );
    result = await update({
      projectDir: project,
      version: json<{ version: string }>(repoRoot, "gato/gato.json").version,
      baseKitDir: base,
      targetKitDir: repoRoot,
      dryRun: false,
      install: false,
      runner: async () => {},
      log: () => {},
    });
  }, TIMEOUT);

  it("ends without a conflict", () => {
    expect(result).toEqual({ exitCode: 0 });
  });

  it("gets no apps/storybook although the repository has it", () => {
    expect(fs.existsSync(path.join(repoRoot, "apps/storybook"))).toBe(true);
    expect(fs.existsSync(path.join(project, "apps/storybook"))).toBe(false);
  });

  it.each(COMPARED_FILES)("keeps %s as it was", (file) => {
    expect(storybookScripts(repoRoot)).toContain("storybook");
    expect(read(project, file)).toBe(before[file]);
  });

  it("changes only the state file", () => {
    expect(storybookScripts(repoRoot)).toContain("storybook");
    expect(git(project, "status", "--porcelain", "-uall")).toBe(
      " M .gato/state.json\n",
    );
  });
});
