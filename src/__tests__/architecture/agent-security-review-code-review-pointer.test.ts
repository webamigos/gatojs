// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const SKILL_PATH = ".agents/skills/gato-security-review/SKILL.md";
const RESULT_HEADING = "## 8. Result";
const CODERABBIT_HEADING = "## 9. Optional: a local CodeRabbit run";

const linesMentioning = (text: string, needle: string): string[] =>
  text.split(/\r?\n/).filter((line) => line.includes(needle));

const lastHeadingOf = (text: string): string =>
  text
    .split(/\r?\n/)
    .filter((line) => /^## /.test(line))
    .at(-1) ?? "";

const betweenHeadings = (text: string, from: string, to: string): string => {
  const start = text.indexOf(`\n${from}\n`);
  const end = text.indexOf(`\n${to}\n`);
  if (start === -1 || end === -1 || end < start) {
    return "";
  }
  return text.slice(start, end);
};

const startsAnyLine = (text: string, prefixes: string[]): string[] =>
  prefixes.filter((prefix) =>
    text.split(/\r?\n/).some((line) => line.startsWith(prefix)),
  );

const review = readRepoFile(".agents/skills/gato-code-review/SKILL.md");

describe("linesMentioning", () => {
  it("counts lines, not substrings", () => {
    expect(linesMentioning("x x\ny\nx", "x")).toEqual(["x x", "x"]);
  });
});

describe("lastHeadingOf", () => {
  it("returns the last level-two heading", () => {
    expect(lastHeadingOf("## a\ntext\n## b\n### c")).toBe("## b");
  });
});

describe("betweenHeadings", () => {
  it("returns the text between two headings", () => {
    expect(betweenHeadings("\n## a\nx\n## b\ny\n", "## a", "## b")).toBe(
      "\n## a\nx",
    );
  });

  it("returns an empty string when a heading is missing", () => {
    expect(betweenHeadings("\n## a\nx\n", "## a", "## b")).toBe("");
  });
});

describe("startsAnyLine", () => {
  it("finds prefixes at the start of a line only", () => {
    expect(
      startsAnyLine("a\n## When to run\nb ## x", ["## When to run", "## x"]),
    ).toEqual(["## When to run"]);
  });
});

describe("gato-code-review points to the security review", () => {
  it("mentions gato-security-review on exactly one line", () => {
    expect(linesMentioning(review, "gato-security-review")).toHaveLength(1);
  });

  it("puts the pointer between section 8 and section 9", () => {
    const result = betweenHeadings(review, RESULT_HEADING, CODERABBIT_HEADING);
    expect(result).toContain("gato-security-review");
  });

  it("does not mention the security review outside section 8", () => {
    const result = betweenHeadings(review, RESULT_HEADING, CODERABBIT_HEADING);
    expect(review.replace(result, "")).not.toContain("gato-security-review");
  });

  it("keeps section 9 as the last heading", () => {
    expect(lastHeadingOf(review)).toBe(CODERABBIT_HEADING);
  });

  it("does not duplicate the checklist of the security review", () => {
    expect(
      startsAnyLine(review, [
        "## When to run",
        "## Steps",
        "## Report",
        "1. Scope and baseline",
        "2. Organization data and tenant scope",
        "14. Containers and deploy",
      ]),
    ).toEqual([]);
  });

  it("cites the skill file and the file exists", () => {
    expect(review).toContain(SKILL_PATH);
    expect(fs.existsSync(path.join(repoRoot, SKILL_PATH))).toBe(true);
  });

  it("keeps the invariants in this skill by saying the other one covers the attack surface", () => {
    expect(review).toContain("attack surface");
  });
});
