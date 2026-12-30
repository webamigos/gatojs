import { appendFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GLOBAL_HOOKS_CONFIG,
  isolateGitConfig,
} from "../../__tests__/git-config.js";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { doctorFiles } from "../../commands/doctor.js";
import { writeRootWorkflows } from "../../generate/root-workflows.js";
import { execGit, type GitRunner } from "../../process/git.js";
import { repositoryLayoutReport } from "../repository-layout.js";

const MINIMAL_PROJECT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../generate/__tests__/fixtures/minimal",
);

const CI_SOURCE =
  "on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n";

const OUT_OF_DATE =
  "Root workflow ../.github/workflows/gato-ci.yml is out of date; run npx gato generate";
const HOOKS_SET_OUTSIDE =
  'Git hooks of frontend/ do not run: core.hooksPath is set to "/home/me/hooks" outside this repository.';
const NOT_OPTED_IN =
  "The project is in frontend/ of its git repository; GitHub runs no workflow from frontend/.github. Run npx gato subfolder.";
const AT_THE_ROOT =
  'repositoryPath is "frontend", but the project is at the root of its git repository. Run npx gato subfolder.';

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function setRepositoryPath(
  project: string,
  value: string,
): Promise<void> {
  const path = join(project, ".gato/state.json");
  const state = JSON.parse(await readFile(path, "utf8")) as object;
  await writeFile(path, JSON.stringify({ ...state, repositoryPath: value }));
}

async function projectIn(
  repositoryPath: string,
  options: { git?: boolean; recorded?: string | null } = {},
): Promise<{ repo: string; project: string }> {
  const repo = await makeTempDir("gato-repository-layout-");
  const project = repositoryPath === "" ? repo : join(repo, repositoryPath);
  await cp(MINIMAL_PROJECT, project, { recursive: true });
  await put(project, ".github/workflows/ci.yml", CI_SOURCE);
  if (options.git ?? true) {
    expect((await execGit(["init", "-q"], repo)).exitCode).toBe(0);
  }
  const recorded =
    options.recorded === undefined ? repositoryPath : options.recorded;
  if (recorded !== null) {
    await setRepositoryPath(project, recorded);
  }
  return { repo, project };
}

async function upToDate(
  project: string,
  repositoryPath: string,
): Promise<void> {
  await writeRootWorkflows({ projectDir: project, repositoryPath });
}

async function doctorFilesLines(
  projectDir: string,
  runGit: GitRunner = execGit,
): Promise<{ exitCode: 0 | 1; lines: string[] }> {
  const lines: string[] = [];
  const { exitCode } = await doctorFiles({
    projectDir,
    cli: "npx gato",
    log: (line) => lines.push(line),
    env: {},
    runGit,
  });
  return { exitCode, lines };
}

beforeEach(() => isolateGitConfig());

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

describe("repositoryLayoutReport: root workflows", () => {
  it("passes when the root copies match the project workflows", async () => {
    const { project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.exitCode).toBe(0);
    expect(report.lines.join("\n")).not.toContain("out of date");
  });

  it("fails on a hand-edited root copy", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await appendFile(
      join(repo, ".github/workflows/gato-ci.yml"),
      "# edited by hand\n",
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(OUT_OF_DATE);
    expect(report.exitCode).toBe(1);
  });

  it("fails when a project workflow changed after the last generate", async () => {
    const { project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await put(
      project,
      ".github/workflows/ci.yml",
      CI_SOURCE.replace("npm ci", "npm install"),
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(OUT_OF_DATE);
    expect(report.exitCode).toBe(1);
  });

  it("names the stale copy two levels up for apps/web", async () => {
    const { repo, project } = await projectIn("apps/web");
    await upToDate(project, "apps/web");
    await appendFile(
      join(repo, ".github/workflows/gato-ci.yml"),
      "# edited by hand\n",
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(
      "Root workflow ../../.github/workflows/gato-ci.yml is out of date; run npx gato generate",
    );
    expect(report.exitCode).toBe(1);
  });
});

describe("repositoryLayoutReport: a project in a subfolder without repositoryPath", () => {
  it("warns that GitHub runs none of its workflows and exits 0", async () => {
    const { project } = await projectIn("frontend", { recorded: null });
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(NOT_OPTED_IN);
    expect(report.exitCode).toBe(0);
  });

  it("names a deeper folder in the warning", async () => {
    const { project } = await projectIn("apps/web", { recorded: null });
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(
      "The project is in apps/web/ of its git repository; GitHub runs no workflow from apps/web/.github. Run npx gato subfolder.",
    );
    expect(report.exitCode).toBe(0);
  });

  it("says nothing for a project at the root of its repository", async () => {
    const { project } = await projectIn("", { recorded: null });
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines.join("\n")).not.toContain("subfolder");
    expect(report.exitCode).toBe(0);
  });
});

describe("repositoryLayoutReport: a repositoryPath that does not match", () => {
  it("fails for a project at the root of its repository", async () => {
    const { project } = await projectIn("", { recorded: "frontend" });
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(AT_THE_ROOT);
    expect(report.exitCode).toBe(1);
  });

  it("warns without failing when no git repository is around the project", async () => {
    const { project } = await projectIn("frontend", { git: false });
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(
      `repositoryPath is "frontend", but ${project} is not in a git repository; root workflows are not written.`,
    );
    expect(report.exitCode).toBe(0);
  });
});

describe("doctorFiles reports the repository layout", () => {
  it("exits 1 with the out-of-date line for a hand-edited root copy", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await appendFile(
      join(repo, ".github/workflows/gato-ci.yml"),
      "# edited by hand\n",
    );
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(OUT_OF_DATE);
    expect(exitCode).toBe(1);
  });

  it("exits 0 with the warning for a subfolder project without repositoryPath", async () => {
    const { project } = await projectIn("frontend", { recorded: null });
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(NOT_OPTED_IN);
    expect(exitCode).toBe(0);
  });

  it("exits 1 for repositoryPath frontend at the root of the repository", async () => {
    const { project } = await projectIn("", { recorded: "frontend" });
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(AT_THE_ROOT);
    expect(exitCode).toBe(1);
  });

  it("exits 0 with the no-git line when no git repository is around", async () => {
    const { project } = await projectIn("frontend", { git: false });
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(
      `repositoryPath is "frontend", but ${project} is not in a git repository; root workflows are not written.`,
    );
    expect(exitCode).toBe(0);
  });

  it("exits 0 with up-to-date root copies", async () => {
    const { project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines.join("\n")).not.toContain("out of date");
    expect(exitCode).toBe(0);
  });
});

const NOT_WRITTEN_BY_GATO =
  "Root workflow ../.github/workflows/gato-ci.yml is not written by GatoJS; npx gato generate leaves it alone";

describe("repositoryLayoutReport: a root copy checked out with CRLF line endings", () => {
  it("counts it as up to date", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const path = join(repo, ".github/workflows/gato-ci.yml");
    await writeFile(
      path,
      (await readFile(path, "utf8")).replace(/\n/g, "\r\n"),
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines.join("\n")).not.toContain("gato-ci.yml");
    expect(report.exitCode).toBe(0);
  });

  it("still fails on a CRLF copy with other content", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const path = join(repo, ".github/workflows/gato-ci.yml");
    await writeFile(
      path,
      `${(await readFile(path, "utf8")).replace(/\n/g, "\r\n")}# edited\r\n`,
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(OUT_OF_DATE);
    expect(report.exitCode).toBe(1);
  });
});

describe("repositoryLayoutReport: a root gato-ci.yml the project wrote itself", () => {
  it("says that generate leaves it alone and exits 0", async () => {
    const { repo, project } = await projectIn("frontend");
    await put(repo, ".github/workflows/gato-ci.yml", "name: our own ci\n");
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(NOT_WRITTEN_BY_GATO);
    expect(report.lines).not.toContain(OUT_OF_DATE);
    expect(report.exitCode).toBe(0);
  });

  it("gives doctorFiles the same line and exit 0", async () => {
    const { repo, project } = await projectIn("frontend");
    await put(repo, ".github/workflows/gato-ci.yml", "name: our own ci\n");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(NOT_WRITTEN_BY_GATO);
    expect(exitCode).toBe(0);
  });
});

describe("repositoryLayoutReport: gaps from the mutation run", () => {
  it("reports nothing at the root of a repository without repositoryPath", async () => {
    const { project } = await projectIn("", { recorded: null });
    expect(
      await repositoryLayoutReport({ projectDir: project, runGit: execGit }),
    ).toEqual({ lines: [], exitCode: 0 });
  });

  it("fails on an own root copy whose project workflow is gone", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await put(
      repo,
      ".github/workflows/gato-e2e.yml",
      "# generated by GatoJS from frontend/.github/workflows/e2e.yml: edit that file and run npx gato generate\nname: e2e\n",
    );
    const report = await repositoryLayoutReport({
      projectDir: project,
      runGit: execGit,
    });
    expect(report.lines).toContain(
      "Root workflow ../.github/workflows/gato-e2e.yml is out of date; run npx gato generate",
    );
    expect(report.exitCode).toBe(1);
  });

  it("rejects when the root copy is a directory", async () => {
    const { repo, project } = await projectIn("frontend");
    await mkdir(join(repo, ".github/workflows/gato-ci.yml"), {
      recursive: true,
    });
    await expect(
      repositoryLayoutReport({ projectDir: project, runGit: execGit }),
    ).rejects.toThrow(/EISDIR/);
  });
});

describe("doctorFiles: git hooks of a project in a subfolder", () => {
  async function hooksPath(repo: string, value: string): Promise<void> {
    expect(
      (await execGit(["config", "--local", "core.hooksPath", value], repo))
        .exitCode,
    ).toBe(0);
  }

  it("warns that the git hooks are not installed when core.hooksPath is unset", async () => {
    const { project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(
      "Git hooks are not installed in the repository: run npm run prepare in frontend/.",
    );
    expect(exitCode).toBe(0);
  });

  it("warns that another project's git hooks run", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await hooksPath(repo, "admin/.husky/_");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(
      'Git hooks of frontend/ do not run: core.hooksPath of the repository is "admin/.husky/_". One repository runs the git hooks of one project.',
    );
    expect(exitCode).toBe(0);
  });

  it("says nothing about git hooks when core.hooksPath is frontend/.husky/_", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await hooksPath(repo, "frontend/.husky/_");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines.join("\n")).not.toContain("Git hooks");
    expect(exitCode).toBe(0);
  });

  it("warns that core.hooksPath is set outside the repository and exits 0", async () => {
    await isolateGitConfig(GLOBAL_HOOKS_CONFIG);
    const { project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(HOOKS_SET_OUTSIDE);
    expect(lines.join("\n")).not.toContain("npm run prepare");
    expect(exitCode).toBe(0);
  });

  it("keeps exit 1 of a stale copy next to the warning about a path set outside", async () => {
    await isolateGitConfig(GLOBAL_HOOKS_CONFIG);
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await appendFile(
      join(repo, ".github/workflows/gato-ci.yml"),
      "# edited by hand\n",
    );
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(OUT_OF_DATE);
    expect(lines).toContain(HOOKS_SET_OUTSIDE);
    expect(exitCode).toBe(1);
  });

  it("says nothing about git hooks when frontend/.husky/_ wins over a global core.hooksPath", async () => {
    await isolateGitConfig(GLOBAL_HOOKS_CONFIG);
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await hooksPath(repo, "frontend/.husky/_");
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines.join("\n")).not.toContain("Git hooks");
    expect(exitCode).toBe(0);
  });

  it("keeps exit 1 of a stale copy next to the git hooks warning", async () => {
    const { repo, project } = await projectIn("frontend");
    await upToDate(project, "frontend");
    await appendFile(
      join(repo, ".github/workflows/gato-ci.yml"),
      "# edited by hand\n",
    );
    const { exitCode, lines } = await doctorFilesLines(project);
    expect(lines).toContain(
      "Git hooks are not installed in the repository: run npm run prepare in frontend/.",
    );
    expect(exitCode).toBe(1);
  });
});
