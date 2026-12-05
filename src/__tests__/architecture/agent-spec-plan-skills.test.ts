// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const frontmatterOf = (content: string): string =>
  content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";

const bodyOf = (content: string): string =>
  content.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");

const frontmatterField = (content: string, field: string): string =>
  frontmatterOf(content)
    .match(new RegExp(`^${field}:[ \\t]*(.*)$`, "m"))?.[1]
    ?.trim() ?? "";

const headingsInOrder = (text: string, headings: string[]): string | null => {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  let cursor = 0;
  for (const heading of headings) {
    const index = lines.indexOf(heading, cursor);
    if (index === -1) {
      return heading;
    }
    cursor = index + 1;
  }
  return null;
};

const firstStepOf = (content: string): string =>
  bodyOf(content)
    .split(/^(?=\d+\. )/m)
    .find((chunk) => chunk.startsWith("1. ")) ?? "";

const specSkill = ".agents/skills/gato-spec/SKILL.md";
const specTemplate = ".agents/skills/gato-spec/template.md";
const planSkill = ".agents/skills/gato-plan/SKILL.md";
const planTemplate = ".agents/skills/gato-plan/template.md";

describe("headingsInOrder", () => {
  it("returns null when every heading is present in the given order", () => {
    expect(
      headingsInOrder("# T\n\n## Goals\ntext\n## Non-goals\n", [
        "## Goals",
        "## Non-goals",
      ]),
    ).toBeNull();
  });

  it("returns the removed heading", () => {
    expect(
      headingsInOrder("## Non-goals\n## Decisions\n", [
        "## Goals",
        "## Non-goals",
        "## Decisions",
      ]),
    ).toBe("## Goals");
  });

  it("returns the heading that appears before the heading it should follow", () => {
    expect(
      headingsInOrder("## Decisions\n## Goals\n", ["## Goals", "## Decisions"]),
    ).toBe("## Decisions");
  });

  it("does not accept a longer heading that merely starts with the expected one", () => {
    expect(headingsInOrder("## Goals and more\n", ["## Goals"])).toBe(
      "## Goals",
    );
  });

  it("does not accept the expected text inside a body line", () => {
    expect(headingsInOrder("see ## Goals here\n", ["## Goals"])).toBe(
      "## Goals",
    );
  });
});

describe("gato-spec skill", () => {
  it("has a SKILL.md and a template.md", () => {
    expect(fs.existsSync(path.join(repoRoot, specSkill))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, specTemplate))).toBe(true);
  });

  it("has frontmatter name gato-spec", () => {
    expect(frontmatterField(readRepoFile(specSkill), "name")).toBe("gato-spec");
  });

  it("has a description with the English and Polish triggers", () => {
    const description = frontmatterField(
      readRepoFile(specSkill),
      "description",
    );
    expect(description).toContain(`"write a spec"`);
    expect(description).toContain(`"napisz spec"`);
  });

  it("writes the spec to docs/specs/YYYY-MM-DD-<slug>.md", () => {
    expect(readRepoFile(specSkill)).toContain(
      "docs/specs/YYYY-MM-DD-<slug>.md",
    );
  });

  it("does not point documents into .gato/", () => {
    const text = readRepoFile(specSkill) + readRepoFile(specTemplate);
    expect(text).not.toMatch(/\.gato\/(?!phase\b)/);
  });

  it("template has Goals, Non-goals, Current state, Decisions, Open questions in this order", () => {
    const template = readRepoFile(specTemplate);
    expect(template).not.toBe("");
    expect(
      headingsInOrder(template, [
        "## Goals",
        "## Non-goals",
        "## Current state",
        "## Decisions",
        "## Open questions",
      ]),
    ).toBeNull();
  });

  it("template Current state table has the statuses verified, assumed and wrong", () => {
    const template = readRepoFile(specTemplate);
    expect(template).toContain("verified");
    expect(template).toContain("assumed");
    expect(template).toContain("wrong");
  });

  it("template asks for alternatives and a recommendation", () => {
    const template = readRepoFile(specTemplate).toLowerCase();
    expect(template).toContain("alternatives");
    expect(template).toContain("recommendation");
  });
});

describe("gato-plan skill", () => {
  it("has a SKILL.md and a template.md", () => {
    expect(fs.existsSync(path.join(repoRoot, planSkill))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, planTemplate))).toBe(true);
  });

  it("has frontmatter name gato-plan", () => {
    expect(frontmatterField(readRepoFile(planSkill), "name")).toBe("gato-plan");
  });

  it("has a description with the English and Polish triggers", () => {
    const description = frontmatterField(
      readRepoFile(planSkill),
      "description",
    );
    expect(description).toContain(`"plan this feature"`);
    expect(description).toContain(`"zaplanuj funkcję"`);
  });

  it("writes the plan to docs/plans/YYYY-MM-DD-<slug>.md and never to .gato/plans", () => {
    const skill = readRepoFile(planSkill);
    expect(skill).toContain("docs/plans/YYYY-MM-DD-<slug>.md");
    expect(skill).not.toContain(".gato/plans");
  });

  it("does not point documents into .gato/", () => {
    const text = readRepoFile(planSkill) + readRepoFile(planTemplate);
    expect(text).not.toMatch(/\.gato\/(?!phase\b)/);
  });

  it("template has the Seams, Behaviors, Mutations to kill, Versions and Gates parts", () => {
    const template = readRepoFile(planTemplate);
    expect(template).toContain("Seams");
    expect(template).toContain("### Behaviors");
    expect(template).toContain("### Mutations to kill");
    expect(template).toContain("Versions");
    expect(template).toContain("Gates");
  });

  it("template has a Depends on: line", () => {
    expect(readRepoFile(planTemplate)).toContain("Depends on:");
  });

  it("template has a Status line with todo, in progress and done", () => {
    const statusLine = readRepoFile(planTemplate)
      .split(/\r?\n/)
      .find((line) => line.includes("Status"));
    expect(statusLine).toBeDefined();
    expect(statusLine).toContain("todo");
    expect(statusLine).toContain("in progress");
    expect(statusLine).toContain("done");
  });

  it("template marks Mutations to kill as optional in light mode on the Mutations to kill line", () => {
    const mutationsLine = readRepoFile(planTemplate)
      .split(/\r?\n/)
      .find((line) => line.includes("Mutations to kill"));
    expect(mutationsLine).toBeDefined();
    expect(mutationsLine).toContain("Optional in light mode");
  });
});

describe("wiring of the spec and plan skills", () => {
  it("gato-task step 1 points to the gato-plan skill", () => {
    expect(
      firstStepOf(readRepoFile(".agents/skills/gato-task/SKILL.md")),
    ).toContain(
      "Write the plan with the `gato-plan` skill (`.agents/skills/gato-plan/SKILL.md`) when none exists.",
    );
  });

  it("AGENTS.md Task Router has a Spec or plan for a feature row naming both skills", () => {
    const row = readRepoFile("AGENTS.md")
      .split(/\r?\n/)
      .find(
        (line) =>
          line.startsWith("|") && line.includes("Spec or plan for a feature"),
      );
    expect(row).toBeDefined();
    expect(row).toContain("gato-spec");
    expect(row).toContain("gato-plan");
  });
});
