import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { renderAgentsProject } from "../agents-project.js";

const TASK_MODE_LINE = /^(?:[-*] )?task mode:/i;

function taskModeLines(text: string): string[] {
  return text.split("\n").filter((line) => TASK_MODE_LINE.test(line.trim()));
}

function render(projectName = "Acme CRM"): string {
  return renderAgentsProject({ projectName });
}

describe("renderAgentsProject", () => {
  it("renders the exact full text for Acme CRM", () => {
    expect(render("Acme CRM")).toBe(
      [
        "# AGENTS.project.md",
        "",
        "Project: Acme CRM",
        "",
        "Project rules written here win over generic advice in `AGENTS.md`, never over the hard rules in `CLAUDE.md`.",
        "",
        "Task mode: light",
        "",
        "Setting Task mode: strict on its own line turns on mutation testing for every task.",
        "",
        "Start a new feature with the `gato-spec` skill (`.agents/skills/gato-spec/SKILL.md`).",
        "",
        "## Project rules",
        "",
        "## Glossary",
        "",
        "## Commands",
        "",
      ].join("\n"),
    );
  });

  it("contains the line Task mode: light exactly once", () => {
    const lines = render().split("\n");
    expect(lines.filter((line) => line === "Task mode: light")).toHaveLength(1);
    expect(taskModeLines(render())).toEqual(["Task mode: light"]);
  });

  it("never renders the strict mode as a task mode line", () => {
    expect(taskModeLines(render())).not.toContain("Task mode: strict");
    expect(taskModeLines(render()).join("\n")).not.toMatch(/strict/i);
  });

  it("contains the project name", () => {
    expect(render("Acme CRM")).toContain("Acme CRM");
  });

  it("starts with the heading # AGENTS.project.md", () => {
    expect(render().split("\n")[0]).toBe("# AGENTS.project.md");
  });

  it("has the sections Project rules, Glossary and Commands", () => {
    const lines = render().split("\n");
    expect(lines).toContain("## Project rules");
    expect(lines).toContain("## Glossary");
    expect(lines).toContain("## Commands");
  });

  it("lists the sections in the order Project rules, Glossary, Commands", () => {
    const text = render();
    expect(text.indexOf("## Project rules")).toBeLessThan(
      text.indexOf("## Glossary"),
    );
    expect(text.indexOf("## Glossary")).toBeLessThan(
      text.indexOf("## Commands"),
    );
  });

  it("explains in prose that Task mode: strict turns on mutation testing per task", () => {
    const sentence = render()
      .split("\n")
      .find((line) => line.includes("Task mode: strict"));
    expect(sentence).toBeDefined();
    expect(sentence?.trim().toLowerCase().startsWith("task mode:")).toBe(false);
    expect(sentence).toMatch(/mutation/i);
  });

  it("mentions the gato-spec skill", () => {
    expect(render()).toContain("gato-spec");
  });

  it("ends with a newline and contains no carriage returns", () => {
    expect(render().endsWith("\n")).toBe(true);
    expect(render()).not.toContain("\r");
  });

  it("keeps Markdown characters of the project name verbatim and a single Task mode line", () => {
    const text = render("A *b*");
    expect(text).toContain("A *b*");
    expect(taskModeLines(text)).toEqual(["Task mode: light"]);
  });

  it("keeps a project name that mentions task mode from adding a second Task mode line", () => {
    const text = render("Task mode: strict");
    expect(taskModeLines(text)).toEqual(["Task mode: light"]);
  });

  test.prop([
    fc.string({ maxLength: 60 }).filter((name) => !/[\r\n]/.test(name)),
  ])("renders exactly one Task mode line for any single-line name", (name) => {
    const text = renderAgentsProject({ projectName: name });
    expect(taskModeLines(text)).toEqual(["Task mode: light"]);
  });
});
