// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const NEW_MODULE_SKILL = ".agents/skills/gato-new-module/SKILL.md";
const CODE_REVIEW_SKILL = ".agents/skills/gato-code-review/SKILL.md";
const AGENTS_FILE = "AGENTS.md";

const OLD_UNCONDITIONAL_SENTENCE =
  "`test-reviewer` with mutation testing, the gates";
const LIGHT_MODE_SENTENCE =
  "In light mode there is no `mutation-gate.json` in the project; a project's own list is `mutation-gate.project.json`";

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const sectionStartingWith = (text: string, heading: string): string => {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s+\d+\.\s/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
};

const linesMissingStrictMarker = (text: string): string[] =>
  text
    .split("\n")
    .filter(
      (line) =>
        (line.includes("mutation-gate.json") || line.includes("Stryker")) &&
        !line.includes("Strict mode") &&
        !line.includes("mutation-gate.project.json"),
    );

const TASK_MODE_OPENING_LINE = "Run `npm run task:mode` first.";

const opensWithTaskModeLine = (text: string): boolean => {
  const lines = text.split("\n");
  const modeLine = lines.findIndex((line) => line === TASK_MODE_OPENING_LINE);
  const firstStep = lines.findIndex((line) => /^1\.\s/.test(line));
  return modeLine !== -1 && firstStep !== -1 && modeLine < firstStep;
};

const clauseKeepsStrictScope = (text: string, anchor: string): boolean => {
  const start = text.indexOf(anchor);
  if (start === -1) {
    return false;
  }
  const clauseEnd = text.indexOf(")", start);
  const clause = text.slice(start, clauseEnd === -1 ? undefined : clauseEnd);
  return clause.includes("in strict mode");
};

const docsPathsIn = (text: string): string[] =>
  [...text.matchAll(/`(docs\/[^`]*)`/g)].map((match) => match[1] ?? "");

describe("linesMissingStrictMarker", () => {
  it("returns nothing when every gate or Stryker line says Strict mode", () => {
    const text = [
      "- Strict mode (`npm run task:mode`): new `allowed` entries in `mutation-gate.json` come from a human.",
      "- Strict mode (`npm run task:mode`): the Stryker threshold does not go down.",
      "- Mock only I/O.",
    ].join("\n");
    expect(linesMissingStrictMarker(text)).toEqual([]);
  });

  it("accepts a line that names mutation-gate.project.json", () => {
    expect(
      linesMissingStrictMarker(
        "- A project's own list is `mutation-gate.project.json`, next to mutation-gate.json.",
      ),
    ).toEqual([]);
  });

  it("reports a Stryker line without the Strict mode marker", () => {
    expect(
      linesMissingStrictMarker(
        "- The Stryker threshold in `stryker.config.json` does not go down.",
      ),
    ).toEqual([
      "- The Stryker threshold in `stryker.config.json` does not go down.",
    ]);
  });

  it("reports a mutation-gate.json line without the Strict mode marker", () => {
    expect(
      linesMissingStrictMarker(
        "- New `allowed` entries in `mutation-gate.json` are added by a human.",
      ),
    ).toEqual([
      "- New `allowed` entries in `mutation-gate.json` are added by a human.",
    ]);
  });
});

describe("opensWithTaskModeLine", () => {
  it("accepts the mode line placed before the first numbered step", () => {
    const text =
      "## 2. Steps\n\nRun `npm run task:mode` first.\n\n1. **Directory**\n2. **Entry**";
    expect(opensWithTaskModeLine(text)).toBe(true);
  });

  it("rejects text without the mode line even when a step mentions the command", () => {
    const text =
      "## 2. Steps\n\n1. **Directory**\n7. **Tests:** run `npm run task:mode` first, then go";
    expect(opensWithTaskModeLine(text)).toBe(false);
  });

  it("rejects the mode line placed after the first numbered step", () => {
    const text =
      "1. **Directory**\nRun `npm run task:mode` first.\n2. **Entry**";
    expect(opensWithTaskModeLine(text)).toBe(false);
  });

  it("rejects text with no numbered step", () => {
    expect(opensWithTaskModeLine("Run `npm run task:mode` first.")).toBe(false);
  });
});

describe("clauseKeepsStrictScope", () => {
  const scoped =
    '(and "Mutations to kill" in strict mode), tests, `test-reviewer` (with mutation testing in strict mode), the gates';

  it("accepts a clause that ends with the strict mode qualifier", () => {
    expect(clauseKeepsStrictScope(scoped, '"Mutations to kill"')).toBe(true);
    expect(clauseKeepsStrictScope(scoped, "with mutation testing")).toBe(true);
  });

  it("rejects a clause whose qualifier was removed while the other one stays", () => {
    const text =
      '(and "Mutations to kill"), tests, `test-reviewer` (with mutation testing in strict mode), the gates';
    expect(clauseKeepsStrictScope(text, '"Mutations to kill"')).toBe(false);
    expect(clauseKeepsStrictScope(text, "with mutation testing")).toBe(true);
  });

  it("rejects the other clause when only its own qualifier is removed", () => {
    const text =
      '(and "Mutations to kill" in strict mode), tests, `test-reviewer` (with mutation testing), the gates';
    expect(clauseKeepsStrictScope(text, '"Mutations to kill"')).toBe(true);
    expect(clauseKeepsStrictScope(text, "with mutation testing")).toBe(false);
  });

  it("rejects text that does not contain the clause", () => {
    expect(
      clauseKeepsStrictScope("nothing here", "with mutation testing"),
    ).toBe(false);
  });
});

describe("docsPathsIn", () => {
  it("returns nothing for text with only docs URLs and other backticked paths", () => {
    const text =
      "See https://docs.gatojs.com/guides/ai-agents and `src/shared/lib/auth/org-context.ts`.";
    expect(docsPathsIn(text)).toEqual([]);
  });

  it("returns a backticked path that starts with docs/", () => {
    const text =
      "(rationale: `docs/notes/2026-10-27-adversarial-testing-research.md`, Polish).";
    expect(docsPathsIn(text)).toEqual([
      "docs/notes/2026-10-27-adversarial-testing-research.md",
    ]);
  });

  it("ignores a path that merely contains docs/ in the middle", () => {
    expect(docsPathsIn("`packages/docs/readme.md`")).toEqual([]);
  });
});

describe("sectionStartingWith", () => {
  it("slices from the heading up to the next numbered heading", () => {
    const text =
      "## 4. A\nline a\n## 5. Tests\nline b\nline c\n## 6. Code\nline d";
    expect(sectionStartingWith(text, "## 5. Tests")).toBe(
      "## 5. Tests\nline b\nline c",
    );
  });

  it("returns an empty string when the heading is missing", () => {
    expect(sectionStartingWith("## 4. A\nline", "## 5. Tests")).toBe("");
  });
});

describe("shipped agent files name the task mode", () => {
  it(`${NEW_MODULE_SKILL} opens with the task mode line before the first step`, () => {
    expect(
      opensWithTaskModeLine(readRepoFile(NEW_MODULE_SKILL)),
      NEW_MODULE_SKILL,
    ).toBe(true);
  });

  it(`${NEW_MODULE_SKILL} scopes planning "Mutations to kill" to strict mode`, () => {
    expect(
      clauseKeepsStrictScope(
        readRepoFile(NEW_MODULE_SKILL),
        '"Mutations to kill"',
      ),
      NEW_MODULE_SKILL,
    ).toBe(true);
  });

  it(`${NEW_MODULE_SKILL} scopes mutation testing in the test-reviewer step to strict mode`, () => {
    expect(
      clauseKeepsStrictScope(
        readRepoFile(NEW_MODULE_SKILL),
        "with mutation testing",
      ),
      NEW_MODULE_SKILL,
    ).toBe(true);
  });

  it(`${NEW_MODULE_SKILL} does not describe mutation testing unconditionally`, () => {
    expect(readRepoFile(NEW_MODULE_SKILL), NEW_MODULE_SKILL).not.toContain(
      OLD_UNCONDITIONAL_SENTENCE,
    );
  });

  it(`${CODE_REVIEW_SKILL} section 5 scopes every gate and Stryker line to strict mode`, () => {
    const section = sectionStartingWith(
      readRepoFile(CODE_REVIEW_SKILL),
      "## 5. Tests",
    );
    expect(section, CODE_REVIEW_SKILL).not.toBe("");
    expect(linesMissingStrictMarker(section)).toEqual([]);
  });

  it(`${CODE_REVIEW_SKILL} section 5 says light mode has no mutation-gate.json`, () => {
    const section = sectionStartingWith(
      readRepoFile(CODE_REVIEW_SKILL),
      "## 5. Tests",
    );
    expect(section, CODE_REVIEW_SKILL).toContain(LIGHT_MODE_SENTENCE);
  });

  it(`${AGENTS_FILE} cites no backticked docs/ path`, () => {
    expect(docsPathsIn(readRepoFile(AGENTS_FILE))).toEqual([]);
  });

  it(`${AGENTS_FILE} links the published AI agents guide`, () => {
    expect(readRepoFile(AGENTS_FILE), AGENTS_FILE).toContain(
      "https://docs.gatojs.com/guides/ai-agents",
    );
  });
});
