// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

describe("task modes are described in the shipped instruction files", () => {
  it("AGENTS.md names the strict opt-in line and the mode command", () => {
    const agents = readRepoFile("AGENTS.md");
    expect(agents).toContain("Task mode: strict");
    expect(agents).toContain("npm run task:mode");
  });

  it("CLAUDE.md scopes the mutation review to strict mode", () => {
    expect(readRepoFile("CLAUDE.md")).toContain("strict mode");
  });

  it("the gato-task skill starts from the mode command and has a Light and a Strict path", () => {
    const skill = readRepoFile(".agents/skills/gato-task/SKILL.md");
    expect(skill).toContain("npm run task:mode");
    expect(skill).toContain("Light");
    expect(skill).toContain("Strict");
  });

  it("the test-reviewer agent reads the mode through the mode command", () => {
    expect(readRepoFile(".claude/agents/test-reviewer.md")).toContain(
      "npm run task:mode",
    );
  });

  it.each([
    "AGENTS.md",
    "CLAUDE.md",
    ".agents/skills/gato-task/SKILL.md",
    ".claude/agents/test-reviewer.md",
    ".claude/agents/test-writer.md",
  ])(
    "%s does not tell agents to hand-run Stryker with a custom mutate list",
    (file) => {
      expect(readRepoFile(file)).not.toContain("stryker run --force --mutate");
    },
  );
});
