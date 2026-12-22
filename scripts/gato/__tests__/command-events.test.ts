// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  createProject,
  removeTempDirs,
} from "../../../packages/gato-cli/src/__tests__/helpers";
import { generate } from "../../../packages/gato-cli/src/generate/index";
import { runNew } from "../../../packages/gato-cli/src/scaffold/index";
import { SCAFFOLD_KINDS } from "../../../packages/gato-cli/src/scaffold/kinds/index";
import { findCommandEventProblems } from "@/test/command-events";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string): string =>
  readFileSync(path.join(repoRoot, relative), "utf8");

afterAll(async () => {
  await removeTempDirs();
});

describe("the code review skill", () => {
  it("asks in section 6 what an event payload carries, because the command events test cannot", () => {
    const section = read(".agents/skills/gato-code-review/SKILL.md")
      .split("\n## ")
      .find((part) => part.startsWith("6. Code\n"));

    expect(section?.replaceAll("`", "").split("\n")).toContain(
      "- An event payload carries what a subscriber needs without reading the database again: the id of what changed and, for an update, the fields that changed with their previous and new values (as organizations.timezone-changed { previous, timezone }). No organizationId (the envelope carries it), no secret, no free text a user typed unless the event exists to carry it. The command events test checks only that an event is declared and emitted, not what it carries.",
    );
  });
});

describe("the command events test in projects", () => {
  it("is shipped with core, together with its helper", () => {
    const { files } = JSON.parse(read("gato/modules/core.json")) as {
      files: string[];
    };

    expect(files).toContain("src/__tests__/command-events-guard.test.ts");
    expect(files).toContain("src/test/**");
  });

  it("has no project exceptions file in the GatoJS repository", () => {
    expect(existsSync(path.join(repoRoot, "command-events.project.json"))).toBe(
      false,
    );
  });
});

type Sources = { path: string; source: string }[];

function featureSources(projectDir: string): Sources {
  const root = path.join(projectDir, "src/features");
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"))
    .map((file) => ({
      path: `src/features/${file.split(path.sep).join("/")}`,
      source: readFileSync(path.join(root, file), "utf8"),
    }));
}

function problemsOf(files: Sources): string[] {
  return findCommandEventProblems({
    files: files.filter((file) => file.path.startsWith("src/features/inv")),
    exceptions: new Map(),
    exceptionsLabel: "command-events.project.json",
    mode: "project",
    installedFeatures: new Set(["invoices"]),
  });
}

describe("a project scaffolded with gato new and gato generate", () => {
  it("passes the command events test, and fails it when a command stops emitting", async () => {
    const projectDir = await createProject("invoices-app", []);
    for (const argv of [
      ["feature", "invoices"],
      ["model", "invoices", "Invoice"],
      ["model", "invoices", "LineItem"],
      ["command", "invoices", "create-invoice", "--model", "Invoice"],
      [
        "command",
        "invoices",
        "update-line-item",
        "--kind",
        "update",
        "--model",
        "LineItem",
      ],
      [
        "command",
        "invoices",
        "delete-invoice",
        "--kind",
        "delete",
        "--model",
        "Invoice",
      ],
      ["command", "invoices", "archive-invoices", "--kind", "custom"],
      [
        "command",
        "invoices",
        "remind-client",
        "--kind",
        "custom",
        "--event",
        "invoices.reminder-sent",
      ],
    ]) {
      const outcome = await runNew({
        argv,
        projectDir,
        distribution: "bundle",
        kinds: SCAFFOLD_KINDS,
        runGenerate: (dir) => generate(dir).then(() => undefined),
      });
      expect(outcome.stderr).toBe("");
      expect(outcome.exitCode).toBe(0);
    }

    const files = featureSources(projectDir);
    expect(
      files.filter((file) => file.source.includes("defineCommand({")),
    ).toHaveLength(5);
    expect(problemsOf(files)).toEqual([]);

    const silent = files.map((file) => ({
      path: file.path,
      source: file.source.replace(
        '    emit("invoices.deleted", { invoiceId: id });\n',
        "",
      ),
    }));
    expect(problemsOf(silent)).toEqual([
      'command invoices.delete-invoice declares events invoices.deleted but run never emits one. Call emit("invoices.deleted", payload) after the write in src/features/invoices/services/commands/delete-invoice-command.ts; a declared event that is never emitted reaches no subscriber.',
    ]);

    expect(
      readFileSync(
        path.join(projectDir, "src/server-registry.generated.ts"),
        "utf8",
      ),
    ).toContain('from "@/features/invoices/events";');
    expect((await generate(projectDir)).changed).toEqual([]);
  }, 60_000);
});
