// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const sectionOf = (content: string, headingPattern: RegExp, level: string) => {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => headingPattern.test(line));
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith(`${level} `));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
};

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const adrFile =
  "docs/adrs/105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md";

describe("the Steps section of the gato-new-module skill", () => {
  const skill = read(".agents/skills/gato-new-module/SKILL.md");
  const steps = sectionOf(skill, /^## (\d+\. )?Steps\s*$/, "##");

  it("has a Steps section with a body", () => {
    expect(steps.trim().length).toBeGreaterThan(0);
  });

  it.each([
    "npx gato new feature <x>",
    "npx gato new model",
    "npx gato new query",
    "npx gato new command",
    "npx gato new page",
    "npx gato new mcp-tool",
    "npx gato new workflow",
    "--dry-run",
    "--json",
    "What each command writes",
  ])("names %s", (needle) => {
    expect(steps).toContain(needle);
  });

  it("leads with the commands before the hand-written steps", () => {
    const firstCommand = steps.indexOf("npx gato new feature");
    expect(firstCommand).toBeGreaterThan(-1);
    expect(firstCommand).toBeLessThan(steps.indexOf("gato-task"));
    expect(firstCommand).toBeLessThan(steps.indexOf("isolation test"));
  });

  it("puts What each command writes after the commands and before the rules", () => {
    const writes = steps.indexOf("What each command writes");
    expect(writes).toBeGreaterThan(steps.indexOf("npx gato new page"));
    expect(writes).toBeLessThan(steps.indexOf("gato-task"));
  });

  it("keeps the test rules", () => {
    expect(steps).toContain("npm run task:mode");
    expect(steps).toContain("gato-task");
    expect(steps).toContain("isolation test");
    expect(steps).toContain("test-writer");
  });
});

describe("the section of the gato-extend skill on MCP tools", () => {
  it("starts with the command that writes a tool", () => {
    const section = sectionOf(
      read(".agents/skills/gato-extend/SKILL.md"),
      /^## Declare a tool for AI assistants \(MCP\)$/,
      "##",
    );
    const command = section.indexOf("npx gato new mcp-tool <x> <name>");

    expect(command).toBeGreaterThan(-1);
    expect(command).toBeLessThan(section.indexOf("```ts"));
  });
});

describe("the section of the gato-new-module skill on a record with a status", () => {
  it("starts with the command that writes a workflow", () => {
    const section = sectionOf(
      read(".agents/skills/gato-new-module/SKILL.md"),
      /^## A record with a status$/,
      "##",
    );
    const command = section.indexOf("npx gato new workflow <x> <name>");

    expect(command).toBeGreaterThan(-1);
    expect(command).toBeLessThan(section.indexOf("```ts"));
  });
});

describe("AGENTS.md", () => {
  const agents = read("AGENTS.md");
  const row =
    agents
      .split(/\r?\n/)
      .find((l) => l.startsWith("| New feature or module |")) ?? "";

  it("starts the New feature or module router row with the new feature command", () => {
    expect(row).toMatch(
      /^\| New feature or module \| `npx gato new feature <x>`/,
    );
  });

  it("still points the row at the skill and the guides", () => {
    expect(row).toContain("skill `gato-new-module`");
    expect(row).toContain("https://docs.gatojs.com/guides/build-a-feature");
  });

  it("lists the workflow kind in the row", () => {
    expect(row).toContain("workflow");
  });

  it("lists gato new in the Commands block", () => {
    expect(squash(agents)).toContain(
      "npx gato new <kind> <args> # scaffold a feature, model, query, command or page (--dry-run, --json)",
    );
  });

  it("keeps the doctor line in the Commands block", () => {
    expect(agents).toContain("npx gato doctor --agents");
  });
});

describe("the gato-cli README", () => {
  const readme = read("packages/gato-cli/README.md");
  const inProject = sectionOf(
    readme,
    /^### Commands inside a project\s*$/,
    "##",
  );

  it.each([
    "gato new feature",
    "gato new model",
    "gato new query",
    "gato new command",
    "gato new page",
    "gato new mcp-tool",
    "gato new workflow",
    "--dry-run",
    "--json",
  ])("documents %s under Commands inside a project", (needle) => {
    expect(inProject).toContain(needle);
  });
});

describe("ADR 105", () => {
  const adr = read(adrFile);

  it("exists with the decision as its title", () => {
    expect(adr.split(/\r?\n/)[0]).toBe(
      "# ADR-105: gato new scaffolds project building blocks from templates in the CLI bundle",
    );
  });

  it("is accepted and has every template section", () => {
    expect(adr).toContain("**Status:** Accepted");
    for (const heading of [
      "## Context",
      "## Decision",
      "## Rejected alternatives",
      "## Consequences",
      "## Enforcement",
      "## Sources",
    ]) {
      expect(adr).toContain(heading);
    }
  });

  it("states that generators write no tests and never overwrite files", () => {
    expect(adr).toMatch(/no tests/i);
    expect(adr).toMatch(/never overwrite/i);
  });

  it("names the workflow kind and its one exception to the ban on tests", () => {
    const decision = sectionOf(adr, /^## Decision$/, "##");

    expect(decision).toContain("`workflow`");
    expect(decision).toMatch(/exception/i);
    expect(decision).toContain("__tests__/<name>-workflow.test.ts");
  });

  it("is indexed in docs/adrs/README.md", () => {
    const index = squash(read("docs/adrs/README.md"));
    expect(index).toContain(
      "| [105](105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md) | gato new scaffolds project building blocks from templates in the CLI bundle; generators write no tests and never overwrite files | Accepted |",
    );
  });
});
