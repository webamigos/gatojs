import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { doctorAgents } from "../doctor.js";

const HEALTHY_SETTINGS = {
  hooks: {
    PreToolUse: [
      {
        matcher: "Edit|Write",
        hooks: [
          {
            type: "command",
            command:
              'node "$CLAUDE_PROJECT_DIR/.claude/hooks/block-comments.mjs"',
          },
          {
            type: "command",
            command:
              'node "$CLAUDE_PROJECT_DIR/.claude/hooks/protect-tests.mjs"',
          },
          {
            type: "command",
            command:
              'node "$CLAUDE_PROJECT_DIR/.claude/hooks/protect-gato-files.mjs"',
          },
        ],
      },
    ],
  },
};

async function writeProjectFile(
  dir: string,
  relative: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), content);
}

async function writeHealthyProject(dir: string): Promise<void> {
  await writeProjectFile(
    dir,
    ".claude/settings.json",
    JSON.stringify(HEALTHY_SETTINGS),
  );
  await writeProjectFile(dir, ".agents/skills/gato-task/SKILL.md", "skill\n");
  await mkdir(join(dir, ".claude/skills"), { recursive: true });
  await symlink(
    "../../.agents/skills/gato-task",
    join(dir, ".claude/skills/gato-task"),
  );
  await writeProjectFile(dir, "AGENTS.md", "a".repeat(24093));
}

describe("doctorAgents", () => {
  let log: ReturnType<typeof vi.fn<(line: string) => void>>;

  beforeEach(() => {
    log = vi.fn<(line: string) => void>();
  });

  afterEach(async () => {
    await removeTempDirs();
  });

  function logged(): string[] {
    return log.mock.calls.map(([line]) => line);
  }

  it("prints no problems and exits 0 for a healthy project", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toEqual([
      "Agent setup: no problems",
      "Task mode: run npm run task:mode",
    ]);
  });

  it("reports invalid JSON in settings, exits 1 and does not throw", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".claude/settings.json", "{ not json");

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 1 });
    expect(logged()).toContain(".claude/settings.json is not valid JSON");
    expect(logged().join("\n")).not.toContain("SyntaxError");
    expect(logged().join("\n")).not.toContain("    at ");
    expect(logged()).not.toContain("Agent setup: no problems");
  });

  it("reports a missing settings file and exits 1", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".claude/settings.local.json", "{}");
    await rm(join(dir, ".claude/settings.json"));

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 1 });
    expect(logged()).toContain(".claude/settings.json is missing");
  });

  it("warns about a stale .gato/phase file and exits 0", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".gato/phase", "implement");

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toContain(
      "phase file present: implement; remove it when no implementer is running",
    );
  });

  it("trims the trailing newline of the phase file", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".gato/phase", "implement\n");

    await doctorAgents({ projectDir: dir, log });

    expect(logged()).toContain(
      "phase file present: implement; remove it when no implementer is running",
    );
  });

  it("warns about a skill directory without a Claude link and exits 0", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".agents/skills/gato-spec/SKILL.md", "skill\n");

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toContain(
      "no Claude link for gato-spec; run npm run gato -- skills link",
    );
    expect(logged().join("\n")).not.toContain("no Claude link for gato-task");
  });

  it("measures AGENTS.md in bytes, not characters", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, "AGENTS.md", "é".repeat(15873));

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 1 });
    expect(logged()).toContain("AGENTS.md is 31746 bytes; the limit is 31744");
  });

  it("accepts an AGENTS.md of exactly 31744 bytes", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, "AGENTS.md", "a".repeat(31744));

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
  });

  it("prints every problem when settings and AGENTS.md are both bad", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".claude/settings.json", "{ not json");
    await writeProjectFile(dir, "AGENTS.md", "a".repeat(31745));

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 1 });
    expect(logged()).toContain(".claude/settings.json is not valid JSON");
    expect(logged()).toContain("AGENTS.md is 31745 bytes; the limit is 31744");
  });

  it("does not read a settings file that is a symlink out of the project", async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir("gato-outside-");
    await writeHealthyProject(dir);
    await writeProjectFile(
      outside,
      "settings.json",
      JSON.stringify(HEALTHY_SETTINGS),
    );
    await rm(join(dir, ".claude/settings.json"));
    await symlink(
      join(outside, "settings.json"),
      join(dir, ".claude/settings.json"),
    );

    await expect(doctorAgents({ projectDir: dir, log })).rejects.toThrow(
      "Path outside the project: .claude/settings.json",
    );
    expect(logged()).not.toContain("Agent setup: no problems");
  });
});

describe("doctorAgents: skills and links", () => {
  let log: ReturnType<typeof vi.fn<(line: string) => void>>;

  beforeEach(() => {
    log = vi.fn<(line: string) => void>();
  });

  afterEach(async () => {
    await removeTempDirs();
  });

  function logged(): string[] {
    return log.mock.calls.map(([line]) => line);
  }

  const NO_LINK_TASK =
    "no Claude link for gato-task; run npm run gato -- skills link";

  it("ignores a skills directory without SKILL.md", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await mkdir(join(dir, ".agents/skills/scratch"), { recursive: true });
    await writeProjectFile(dir, ".agents/skills/scratch/notes.txt", "x");

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged().join("\n")).not.toContain("scratch");
    expect(logged()).toEqual([
      "Agent setup: no problems",
      "Task mode: run npm run task:mode",
    ]);
  });

  it("reports a skills directory with SKILL.md and no link", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".agents/skills/gato-spec/SKILL.md", "skill\n");

    await doctorAgents({ projectDir: dir, log });

    expect(logged()).toContain(
      "no Claude link for gato-spec; run npm run gato -- skills link",
    );
  });

  it("does not accept an empty ordinary directory as a link", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await rm(join(dir, ".claude/skills/gato-task"));
    await mkdir(join(dir, ".claude/skills/gato-task"));

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toContain(NO_LINK_TASK);
  });

  it("does not accept a symlink that points at a different directory", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(dir, ".agents/skills/other/SKILL.md", "skill\n");
    await rm(join(dir, ".claude/skills/gato-task"));
    await symlink(
      "../../.agents/skills/other",
      join(dir, ".claude/skills/gato-task"),
    );

    await doctorAgents({ projectDir: dir, log });

    expect(logged()).toContain(NO_LINK_TASK);
  });

  it("does not accept a dangling symlink", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await rm(join(dir, ".claude/skills/gato-task"));
    await symlink(
      "../../.agents/skills/missing",
      join(dir, ".claude/skills/gato-task"),
    );

    await doctorAgents({ projectDir: dir, log });

    expect(logged()).toContain(NO_LINK_TASK);
  });

  it("accepts a symlink to the matching .agents/skills directory", async () => {
    const dir = await makeTempDir();
    await writeHealthyProject(dir);

    await doctorAgents({ projectDir: dir, log });

    expect(logged().join("\n")).not.toContain("no Claude link");
  });
});

describe("doctorAgents: disableAllHooks", () => {
  it("exits 1 with the literal line when settings disables all hooks", async () => {
    const log = vi.fn<(line: string) => void>();
    const dir = await makeTempDir();
    await writeHealthyProject(dir);
    await writeProjectFile(
      dir,
      ".claude/settings.json",
      JSON.stringify({ ...HEALTHY_SETTINGS, disableAllHooks: true }),
    );

    const result = await doctorAgents({ projectDir: dir, log });

    expect(result).toEqual({ exitCode: 1 });
    expect(log.mock.calls.map(([line]) => line)).toContain(
      ".claude/settings.json sets disableAllHooks to true; the project hooks do not run",
    );
    await removeTempDirs();
  });
});
