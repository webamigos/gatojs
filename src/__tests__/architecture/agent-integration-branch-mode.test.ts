// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const appearsInOrder = (text: string, needles: string[]): boolean => {
  let cursor = 0;
  for (const needle of needles) {
    const index = text.indexOf(needle, cursor);
    if (index === -1) {
      return false;
    }
    cursor = index + needle.length;
  }
  return true;
};

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\r?\n/)
    .filter((sentence) => sentence.trim() !== "");

const sentencesWith = (text: string, needle: string): string[] =>
  sentencesOf(text).filter((sentence) => sentence.includes(needle));

const everyOccurrenceIsProhibited = (text: string, flag: string): boolean =>
  sentencesWith(text, flag).every((sentence) => /\bnever\b/i.test(sentence));

const sectionAfter = (text: string, heading: string): string => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,6} /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
};

const stepOf = (text: string, number: number): string => {
  const chunk =
    text
      .split(/^(?=\d+\. )/m)
      .find((candidate) => candidate.startsWith(`${number}. `)) ?? "";
  return chunk.split(/^(?=#{1,6} )/m)[0];
};

const headingIndex = (text: string, heading: string): number =>
  text.split(/\r?\n/).findIndex((line) => line.trim() === heading);

const headingIsBetween = (
  text: string,
  heading: string,
  before: string,
  after: string,
): boolean => {
  const middle = headingIndex(text, heading);
  return (
    middle !== -1 &&
    headingIndex(text, before) !== -1 &&
    headingIndex(text, before) < middle &&
    middle < headingIndex(text, after)
  );
};

const lineWith = (text: string, needle: string): string =>
  text.split(/\r?\n/).find((line) => line.includes(needle)) ?? "";

const hasPolishLetter = (text: string): boolean => /[ąćęłńóśźż]/i.test(text);

const planSkillPath = ".agents/skills/gato-plan/SKILL.md";
const templatePath = ".agents/skills/gato-plan/template.md";
const shipSkillPath = ".agents/skills/gato-ship/SKILL.md";

describe("headingIsBetween", () => {
  const text = "## Steps\na\n## Integration branch\nb\n## After the merge\nc";

  it("accepts a heading between two others", () => {
    expect(
      headingIsBetween(
        text,
        "## Integration branch",
        "## Steps",
        "## After the merge",
      ),
    ).toBe(true);
  });

  it("rejects a heading placed after the last one", () => {
    expect(
      headingIsBetween(
        "## Steps\na\n## After the merge\nc\n## Integration branch\nb",
        "## Integration branch",
        "## Steps",
        "## After the merge",
      ),
    ).toBe(false);
  });

  it("rejects a missing heading", () => {
    expect(
      headingIsBetween(
        "## Steps\n## After the merge",
        "## Integration branch",
        "## Steps",
        "## After the merge",
      ),
    ).toBe(false);
  });
});

describe("stepOf", () => {
  it("stops a step at the next heading", () => {
    expect(stepOf("1. one\n2. two\n\n## Next\n--base main", 2)).toBe(
      "2. two\n\n",
    );
  });

  it("returns an empty string for a missing step", () => {
    expect(stepOf("1. one", 2)).toBe("");
  });
});

describe("lineWith", () => {
  it("returns the first line containing the needle", () => {
    expect(
      lineWith("a\nIntegration branch: none\nb", "Integration branch"),
    ).toBe("Integration branch: none");
  });

  it("returns an empty string without a match", () => {
    expect(lineWith("a\nb", "Integration branch")).toBe("");
  });
});

describe("hasPolishLetter", () => {
  it("rejects plain English", () => {
    expect(hasPolishLetter("plain text")).toBe(false);
  });

  it("detects one ł", () => {
    expect(hasPolishLetter("plain tł")).toBe(true);
  });
});

describe("gato-plan template", () => {
  const template = readRepoFile(templatePath);
  const line = lineWith(template, "Integration branch");

  it("has the Integration branch line with none as the default and feat/<feature>", () => {
    expect(line).toContain("Integration branch: none");
    expect(line).toContain("feat/<feature>");
  });

  it("keeps Status and Mutations to kill off the Integration branch line", () => {
    expect(line).not.toBe("");
    expect(line).not.toContain("Status");
    expect(line).not.toContain("Mutations to kill");
  });

  it("still has a Depends on line", () => {
    expect(template).toContain("Depends on:");
  });

  it("offers none (integration branch) as a Versions alternative", () => {
    expect(lineWith(template, "Versions:")).toContain(
      "none (integration branch)",
    );
  });
});

describe("gato-plan skill", () => {
  const plan = readRepoFile(planSkillPath);

  it("says in step 3 that plans name an Integration branch", () => {
    expect(stepOf(plan, 3)).toContain("Integration branch:");
  });

  it("says in step 3 that tasks on an integration branch do not bump versions", () => {
    expect(stepOf(plan, 3)).toContain(
      "Tasks on an integration branch do not bump versions.",
    );
  });

  it("keeps Depends on: in step 3", () => {
    expect(stepOf(plan, 3)).toContain("Depends on:");
  });

  it("says in step 8 that versions are bumped once, in the final pull request", () => {
    expect(stepOf(plan, 8)).toContain("bumped once, in the final pull request");
  });

  it("keeps notes outside the repository as a pointer and never commits them", () => {
    expect(plan).toContain(
      "Exploration notes may live in a directory outside the repository; pass the path to agents as a pointer, and never commit the notes.",
    );
  });

  it("keeps the Output and Steps headings and steps 1 to 9", () => {
    expect(headingIndex(plan, "## Output")).toBeGreaterThan(-1);
    expect(headingIndex(plan, "## Steps")).toBeGreaterThan(-1);
    expect(stepOf(plan, 9)).toContain("Hand over");
    expect(stepOf(plan, 10)).toBe("");
  });
});

describe("gato-ship skill integration branch section", () => {
  const ship = readRepoFile(shipSkillPath);
  const section = sectionAfter(ship, "## Integration branch");

  it("sits between ## Steps and ## After the merge", () => {
    expect(
      headingIsBetween(
        ship,
        "## Integration branch",
        "## Steps",
        "## After the merge",
      ),
    ).toBe(true);
  });

  it("goes --base main, gato-code-review, Never merge", () => {
    expect(section).not.toBe("");
    expect(
      appearsInOrder(section, [
        "--base main",
        "gato-code-review",
        "Never merge",
      ]),
    ).toBe(true);
  });

  it("says never rebase and never force-push", () => {
    expect(section.toLowerCase()).toContain("never rebase");
    expect(section.toLowerCase()).toContain("never force-push");
  });

  it("mentions --force only inside prohibitions", () => {
    expect(everyOccurrenceIsProhibited(section, "--force")).toBe(true);
    expect(everyOccurrenceIsProhibited(ship, "--force")).toBe(true);
  });

  it("bumps versions once and says no version bump for task PRs", () => {
    expect(section).toContain("bump");
    expect(section).toContain("once");
    expect(section).toContain("no version bump");
  });

  it("opens the task pull request against <base> in step 8", () => {
    const step = stepOf(ship, 8);
    expect(step).toContain("--base <base>");
    expect(step).not.toContain("--base main");
  });

  it("names the integration branch in steps 1, 2 and 8", () => {
    expect(stepOf(ship, 1).toLowerCase()).toContain("integration branch");
    expect(stepOf(ship, 2).toLowerCase()).toContain("integration branch");
    expect(stepOf(ship, 8).toLowerCase()).toContain("integration branch");
  });

  it("keeps the order of the numbered steps and has no step 9", () => {
    expect(
      appearsInOrder(ship, [
        "gato-task",
        "task:guard",
        "npm run verify",
        "gato-code-review",
        "gh pr create",
      ]),
    ).toBe(true);
    expect(stepOf(ship, 8)).not.toBe("");
    expect(stepOf(ship, 9)).toBe("");
  });

  it("does not use the word parent", () => {
    expect(ship.toLowerCase()).not.toContain("parent");
  });

  it("opens by saying nothing applies without an Integration branch line or with none", () => {
    expect(section).toContain(
      "When the plan has no Integration branch line or says none, <base> is main and nothing in this section applies.",
    );
  });
});

describe("skill text hygiene", () => {
  it.each([planSkillPath, templatePath, shipSkillPath])(
    "%s has no Polish letter",
    (file) => {
      const text = readRepoFile(file);
      expect(text).not.toBe("");
      expect(hasPolishLetter(text.replace(/^description:.*$/m, ""))).toBe(
        false,
      );
    },
  );
});
