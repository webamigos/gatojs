// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const RESULT = "## 8. Result";
const CODERABBIT = "## 9. Optional: a local CodeRabbit run";
const SMELLS = [
  "Mysterious Name",
  "Duplicated Code",
  "Feature Envy",
  "Data Clumps",
  "Primitive Obsession",
  "Repeated Switches",
  "Shotgun Surgery",
  "Divergent Change",
  "Speculative Generality",
  "Message Chains",
  "Middle Man",
  "Refused Bequest",
];

const lastHeadingOf = (text: string): string =>
  text
    .split(/\r?\n/)
    .filter((line) => /^## /.test(line))
    .at(-1) ?? "";

const linesMentioning = (text: string, needle: string): string[] =>
  text.split(/\r?\n/).filter((line) => line.includes(needle));

const betweenHeadings = (text: string, from: string, to: string): string => {
  const start = text.indexOf(`\n${from}\n`);
  const end = text.indexOf(`\n${to}\n`);
  if (start === -1 || end === -1 || end < start) {
    return "";
  }
  return text.slice(start, end);
};

const numberedHeadings = (text: string): string[] =>
  text.split(/\r?\n/).filter((line) => /^## \d+\. /.test(line));

const missingNeedles = (text: string, needles: string[]): string[] =>
  needles.filter((needle) => !text.includes(needle));

const inOrder = (text: string, needles: string[]): boolean => {
  let from = 0;
  for (const needle of needles) {
    const at = text.indexOf(needle, from);
    if (at === -1) {
      return false;
    }
    from = at + needle.length;
  }
  return true;
};

const subBlock = (text: string, heading: string): string => {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) {
    return "";
  }
  const rest = text.slice(start + 1);
  const next = rest.slice(heading.length).search(/\n#{1,3} /);
  return next === -1 ? rest : rest.slice(0, heading.length + next);
};

const hasLine = (text: string, line: string): boolean =>
  text.split(/\r?\n/).includes(line);

const frontmatterStripped = (text: string): string =>
  text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");

const section = (n: number): string => {
  const heading = numberedHeadings(review).find((h) =>
    h.startsWith(`## ${n}. `),
  );
  const next = numberedHeadings(review).find((h) =>
    h.startsWith(`## ${n + 1}. `),
  );
  if (!heading || !next) {
    return "";
  }
  return betweenHeadings(review, heading, next);
};

const review = readRepoFile(".agents/skills/gato-code-review/SKILL.md");

describe("helpers", () => {
  it("numberedHeadings lists only numbered level-two headings", () => {
    expect(numberedHeadings("## 1. a\n### 2. b\n## Spec\n## 2. c")).toEqual([
      "## 1. a",
      "## 2. c",
    ]);
  });

  it("missingNeedles names what is absent", () => {
    expect(missingNeedles("a b", ["a", "c"])).toEqual(["c"]);
  });

  it("inOrder fails on a swapped pair and on a missing item", () => {
    expect(inOrder("a b c", ["a", "c"])).toBe(true);
    expect(inOrder("c a", ["a", "c"])).toBe(false);
    expect(inOrder("a", ["a", "c"])).toBe(false);
  });

  it("subBlock stops at the next heading", () => {
    expect(subBlock("\n### X\none\n### Y\ntwo\n", "### X")).toBe("### X\none");
    expect(subBlock("\n### Y\n", "### X")).toBe("");
  });

  it("hasLine matches whole lines only", () => {
    expect(hasLine("## Spec axis\n## Spec", "## Spec")).toBe(true);
    expect(hasLine("## Spec axis", "## Spec")).toBe(false);
  });

  it("frontmatterStripped drops the frontmatter", () => {
    expect(frontmatterStripped("---\nname: x\n---\nbody ł")).toBe("body ł");
  });

  it("section returns an empty string for a missing heading", () => {
    expect(typeof section(99)).toBe("string");
    expect(section(99)).toBe("");
  });
});

describe("gato-code-review fixes the diff base", () => {
  const gate = section(1);

  it("diffs against origin/<base> with three dots", () => {
    expect(gate).toContain("git diff origin/");
    expect(gate).toContain("...HEAD");
  });

  it("no longer diffs against local main", () => {
    expect(gate).not.toContain("main...HEAD");
  });

  it("fails early on a bad ref and on an empty diff", () => {
    expect(
      missingNeedles(gate, [
        "git rev-parse --verify",
        "does not resolve",
        "git error",
      ]),
    ).toEqual([]);
    expect(missingNeedles(gate, ["no changes against origin/"])).toEqual([]);
  });
});

describe("gato-code-review runs two axes in parallel", () => {
  it("names parallel sub-agents with fresh context", () => {
    expect(
      missingNeedles(review, ["parallel", "sub-agent", "fresh context"]),
    ).toEqual([]);
  });

  it("names the two axes", () => {
    expect(
      missingNeedles(review, ["### Two axes", "Standards", "Spec"]),
    ).toEqual([]);
  });
});

describe("gato-code-review report shape", () => {
  const result = betweenHeadings(review, RESULT, CODERABBIT);

  it("has the Standards heading before the Spec heading in section 8", () => {
    expect(hasLine(result, "## Standards")).toBe(true);
    expect(hasLine(result, "## Spec")).toBe(true);
    expect(result.indexOf("\n## Standards\n")).toBeLessThan(
      result.indexOf("\n## Spec\n"),
    );
  });

  it("reports the axes side by side, never merged or re-ranked", () => {
    const lower = result.toLowerCase();
    expect(
      missingNeedles(lower, ["side by side", "never merge", "re-rank"]),
    ).toEqual([]);
  });

  it("gives each axis its own Not checked list", () => {
    expect(result).toContain("Not checked");
  });

  it("stays read-only and suggests fixes in words", () => {
    expect(/never edit|suggest/i.test(result)).toBe(true);
    expect(/auto-fix|apply the fix/i.test(review)).toBe(false);
  });
});

describe("gato-code-review smell baseline", () => {
  const code = section(6);

  it("lists the twelve smells in the owner's order", () => {
    expect(missingNeedles(code, SMELLS)).toEqual([]);
    expect(inOrder(code, SMELLS)).toBe(true);
  });

  it("puts the baseline under its own heading", () => {
    expect(code).toContain("### Standards axis, smell baseline");
  });

  it("calls smells judgement calls overridden by a documented repo rule", () => {
    expect(
      missingNeedles(code, [
        "judgement call",
        "documented repo rule",
        "overrides",
      ]),
    ).toEqual([]);
  });

  it("skips what tooling enforces", () => {
    expect(code).toContain("npm run verify");
  });
});

describe("gato-code-review spec axis", () => {
  const spec = subBlock(
    betweenHeadings(review, RESULT, CODERABBIT),
    "### Spec axis",
  );

  it("exists inside section 8 before the security pointer", () => {
    expect(spec).not.toBe("");
    expect(review.indexOf("### Spec axis")).toBeLessThan(
      review.indexOf("gato-security-review"),
    );
  });

  it("names the three verdicts and the quote rule", () => {
    expect(
      missingNeedles(spec, [
        "missing or partial",
        "out of scope",
        "implemented wrongly",
        "quote",
      ]),
    ).toEqual([]);
  });

  it("reports only no spec found when there is no spec", () => {
    expect(spec).toContain("no spec found");
  });
});

describe("gato-code-review keeps the standards invariants", () => {
  it.each([
    [2, "getOrgContext()"],
    [3, "assertServiceModeConfirmed"],
    [4, "npm run gato -- generate"],
    [5, "test-writer"],
    [7, "locales"],
  ])("section %i still cites %s", (n, needle) => {
    expect(section(n)).toContain(needle);
  });
});

describe("gato-code-review structure", () => {
  it("has exactly the nine numbered headings in order", () => {
    expect(numberedHeadings(review)).toEqual([
      "## 1. The gate",
      "## 2. Data and organizations",
      "## 3. Service mode",
      "## 4. Generated files and module boundaries",
      "## 5. Tests",
      "## 6. Code",
      "## 7. i18n",
      "## 8. Result",
      "## 9. Optional: a local CodeRabbit run",
    ]);
  });

  it("keeps section 9 last and one security pointer in section 8", () => {
    expect(lastHeadingOf(review)).toBe(CODERABBIT);
    const lines = linesMentioning(review, "gato-security-review");
    expect(lines).toHaveLength(1);
    expect(betweenHeadings(review, RESULT, CODERABBIT)).toContain(lines[0]);
  });

  it("has no Polish letters outside the frontmatter", () => {
    expect(frontmatterStripped(review)).not.toMatch(/[ąćęłńóśźż]/);
  });
});
