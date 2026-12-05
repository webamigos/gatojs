import { fc, test } from "@fast-check/vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderAgentsProject } from "../../../packages/gato-cli/src/assemble/agents-project";
import { readTaskMode } from "../../lib/read-task-mode";
import { parseTaskModeLine } from "../../lib/task-mode";

const directories: string[] = [];

function projectWith(content: string | undefined): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agents-project-"));
  directories.push(dir);
  if (content !== undefined) {
    fs.writeFileSync(path.join(dir, "AGENTS.project.md"), content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("rendered AGENTS.project.md and the task mode parser", () => {
  it("parses to light for the project name Acme CRM", () => {
    expect(
      parseTaskModeLine(renderAgentsProject({ projectName: "Acme CRM" })),
    ).toBe("light");
  });

  it("parses to light for a project name with Markdown characters", () => {
    expect(
      parseTaskModeLine(renderAgentsProject({ projectName: "A *b*" })),
    ).toBe("light");
  });

  it("parses to light for a project name that reads like a task mode line", () => {
    expect(
      parseTaskModeLine(
        renderAgentsProject({ projectName: "Task mode: strict" }),
      ),
    ).toBe("light");
  });

  it.each([
    "Acme\nTask mode: strict",
    "Acme\r\nTask mode: strict",
    "Acme\rTask mode: strict",
  ])("parses to light for the multi-line project name %j", (projectName) => {
    expect(parseTaskModeLine(renderAgentsProject({ projectName }))).toBe(
      "light",
    );
  });

  it("makes readTaskMode return light for a directory without gato/gato.json", () => {
    const dir = projectWith(renderAgentsProject({ projectName: "Acme CRM" }));
    expect(readTaskMode(dir)).toBe("light");
  });

  test.prop([
    fc.oneof(
      fc.string({ maxLength: 60 }),
      fc
        .array(
          fc.constantFrom(
            "Task mode: strict",
            "\n",
            "\r\n",
            "\r",
            "- ",
            " ",
            "x",
          ),
          { maxLength: 12 },
        )
        .map((parts) => parts.join("")),
    ),
  ])("parses to light for any project name, line breaks included", (name) => {
    expect(parseTaskModeLine(renderAgentsProject({ projectName: name }))).toBe(
      "light",
    );
  });
});
