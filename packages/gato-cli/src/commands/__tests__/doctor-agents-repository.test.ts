import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { execGit, type GitRunner } from "../../process/git.js";
import { doctorAgents } from "../doctor.js";

const HOOKS = ["block-comments", "protect-tests", "protect-gato-files"];

const ROOT_SESSION_FRONTEND =
  "A session started in the repository root does not run the hooks of frontend/.claude/settings.json. Start the agent in frontend/, or add the block that npx gato subfolder prints to ../.claude/settings.json.";

function settingsRunning(folder: string, hooks: string[] = HOOKS): string {
  return JSON.stringify({
    hooks: {
      PreToolUse: [
        {
          matcher: "Edit|Write",
          hooks: hooks.map((hook) => ({
            type: "command",
            command: `node "$CLAUDE_PROJECT_DIR/${folder}.claude/hooks/${hook}.mjs"`,
          })),
        },
      ],
    },
  });
}

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function healthyProjectIn(
  repositoryPath: string,
  withGit = true,
): Promise<{ repo: string; project: string }> {
  const repo = await makeTempDir("gato-doctor-agents-repository-");
  const project = repositoryPath === "" ? repo : join(repo, repositoryPath);
  await put(project, ".claude/settings.json", settingsRunning(""));
  await put(project, ".agents/skills/gato-task/SKILL.md", "skill\n");
  await mkdir(join(project, ".claude/skills"), { recursive: true });
  await symlink(
    "../../.agents/skills/gato-task",
    join(project, ".claude/skills/gato-task"),
  );
  await put(project, "AGENTS.md", "a".repeat(24093));
  if (withGit) {
    expect((await execGit(["init", "-q"], repo)).exitCode).toBe(0);
  }
  return { repo, project };
}

async function report(
  projectDir: string,
  runGit: GitRunner = execGit,
): Promise<{ exitCode: 0 | 1; lines: string[] }> {
  const lines: string[] = [];
  const { exitCode } = await doctorAgents({
    projectDir,
    log: (line) => lines.push(line),
    runGit,
  });
  return { exitCode, lines };
}

afterEach(removeTempDirs);

describe("doctorAgents in frontend/ of a repository", () => {
  it("warns when the repository root has no .claude/settings.json and keeps exit 0", async () => {
    const { project } = await healthyProjectIn("frontend");
    const { exitCode, lines } = await report(project);
    expect(lines).toContain(ROOT_SESSION_FRONTEND);
    expect(exitCode).toBe(0);
  });

  it("warns when the root settings name only two of the hooks of frontend", async () => {
    const { repo, project } = await healthyProjectIn("frontend");
    await put(
      repo,
      ".claude/settings.json",
      settingsRunning("frontend/", ["block-comments", "protect-tests"]),
    );
    const { lines } = await report(project);
    expect(lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("warns when the root settings are not valid JSON", async () => {
    const { repo, project } = await healthyProjectIn("frontend");
    await put(repo, ".claude/settings.json", "{ not json");
    const { exitCode, lines } = await report(project);
    expect(lines).toContain(ROOT_SESSION_FRONTEND);
    expect(exitCode).toBe(0);
  });

  it("says nothing when the root settings run all three hooks of frontend", async () => {
    const { repo, project } = await healthyProjectIn("frontend");
    await put(repo, ".claude/settings.json", settingsRunning("frontend/"));
    const { exitCode, lines } = await report(project);
    expect(lines).toEqual([
      "Agent setup: no problems",
      "Task mode: run npm run task:mode",
    ]);
    expect(exitCode).toBe(0);
  });
});

describe("doctorAgents without a subfolder", () => {
  it("does not check the root settings at the root of a repository", async () => {
    const { project } = await healthyProjectIn("");
    const { lines } = await report(project);
    expect(lines).toEqual([
      "Agent setup: no problems",
      "Task mode: run npm run task:mode",
    ]);
  });

  it("does not check the root settings outside a git repository", async () => {
    const { project } = await healthyProjectIn("frontend", false);
    const { lines } = await report(project);
    expect(lines).toEqual([
      "Agent setup: no problems",
      "Task mode: run npm run task:mode",
    ]);
  });
});
