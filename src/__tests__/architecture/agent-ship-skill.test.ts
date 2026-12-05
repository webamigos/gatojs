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

const descriptionIsSingleLine = (content: string): boolean => {
  const lines = frontmatterOf(content).split(/\r?\n/);
  const index = lines.findIndex((line) => line.startsWith("description:"));
  if (index === -1) {
    return false;
  }
  const value = lines[index].slice("description:".length).trim();
  if (value === "" || value.startsWith(">") || value.startsWith("|")) {
    return false;
  }
  const next = lines[index + 1];
  return next === undefined || /^[A-Za-z_-]+:/.test(next);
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

const stepOf = (text: string, number: number): string =>
  text.split(/^(?=\d+\. )/m).find((chunk) => chunk.startsWith(`${number}. `)) ??
  "";

const everySentenceWithPhraseStartsWithNever = (
  text: string,
  phrase: string,
): boolean =>
  sentencesOf(text)
    .filter((sentence) => sentence.toLowerCase().includes(phrase))
    .every((sentence) => /^[\s\-*]*never\b/i.test(sentence));

const firstSentenceMentioningIsOptional = (
  text: string,
  word: string,
): boolean => {
  const sentence = sentencesOf(text).find((candidate) =>
    candidate.toLowerCase().includes(word.toLowerCase()),
  );
  return sentence !== undefined && /\boptional\b/i.test(sentence);
};

const hasNeighbours = (
  text: string,
  anchor: string,
  neighbours: string[],
  window: number,
): boolean => {
  let from = text.indexOf(anchor);
  while (from !== -1) {
    const around = text.slice(
      Math.max(0, from - window),
      from + anchor.length + window,
    );
    if (neighbours.every((neighbour) => around.includes(neighbour))) {
      return true;
    }
    from = text.indexOf(anchor, from + 1);
  }
  return false;
};

const withoutCodeFences = (text: string): string =>
  text.replace(/^```[\s\S]*?^```/gm, "");

const lastHeadingOf = (text: string): string =>
  withoutCodeFences(text)
    .split(/\r?\n/)
    .filter((line) => /^#{1,6} /.test(line))
    .at(-1) ?? "";

const lastSectionOf = (text: string): string => {
  const heading = lastHeadingOf(text);
  const index = heading === "" ? -1 : text.lastIndexOf(heading);
  return index === -1 ? "" : text.slice(index);
};

const shipSkill = ".agents/skills/gato-ship/SKILL.md";
const reviewSkill = ".agents/skills/gato-code-review/SKILL.md";

describe("appearsInOrder", () => {
  it("accepts needles only in the given order", () => {
    expect(
      appearsInOrder("run verify then gh pr create", [
        "npm run verify",
        "gh pr create",
      ]),
    ).toBe(false);
    expect(
      appearsInOrder("npm run verify, later gh pr create", [
        "npm run verify",
        "gh pr create",
      ]),
    ).toBe(true);
  });

  it("rejects gh pr create before npm run verify", () => {
    expect(
      appearsInOrder("gh pr create first, npm run verify after", [
        "npm run verify",
        "gh pr create",
      ]),
    ).toBe(false);
  });

  it("rejects a missing needle", () => {
    expect(appearsInOrder("gato-task only", ["gato-task", "task:guard"])).toBe(
      false,
    );
  });

  it("does not let one occurrence satisfy two needles", () => {
    expect(appearsInOrder("abc", ["abc", "abc"])).toBe(false);
  });
});

describe("everyOccurrenceIsProhibited", () => {
  it("accepts a flag inside a never sentence", () => {
    expect(
      everyOccurrenceIsProhibited("Never use `--force` on a push.", "--force"),
    ).toBe(true);
  });

  it("accepts a text without the flag", () => {
    expect(everyOccurrenceIsProhibited("Push the branch.", "--force")).toBe(
      true,
    );
  });

  it("rejects a bare coderabbit review --api-key line", () => {
    expect(
      everyOccurrenceIsProhibited(
        "Never pass a token.\ncoderabbit review --api-key",
        "--api-key",
      ),
    ).toBe(false);
  });

  it("rejects a flag whose prohibition sits in another sentence", () => {
    expect(
      everyOccurrenceIsProhibited(
        "Never rush. Then push with `--force`.",
        "--force",
      ),
    ).toBe(false);
  });

  it("rejects when one of two occurrences is not prohibited", () => {
    expect(
      everyOccurrenceIsProhibited(
        "Never pass `--api-key`. Use `--api-key` once.",
        "--api-key",
      ),
    ).toBe(false);
  });

  it("does not take a word that merely contains never as a prohibition", () => {
    expect(
      everyOccurrenceIsProhibited("Nevertheless use `--force`.", "--force"),
    ).toBe(false);
  });
});

describe("sectionAfter", () => {
  it("returns the text up to the next heading", () => {
    expect(sectionAfter("## A\none\ntwo\n## B\nthree", "## A")).toBe(
      "one\ntwo",
    );
  });

  it("returns the text up to the end of the file for the last heading", () => {
    expect(sectionAfter("## A\none\n## B\nthree\nfour", "## B")).toBe(
      "three\nfour",
    );
  });

  it("returns an empty string for a missing heading", () => {
    expect(
      sectionAfter("## Before the merge\ntext", "## After the merge"),
    ).toBe("");
  });

  it("does not let a Never merge line elsewhere satisfy a scoped check", () => {
    const text =
      "## Rules\nNever merge the pull request.\n## Before the merge\nAdd docs(plan): mark T1 done to the PR branch.\n";
    expect(
      appearsInOrder(sectionAfter(text, "## After the merge"), [
        "docs(plan): mark",
      ]),
    ).toBe(false);
  });
});

describe("stepOf", () => {
  it("returns one numbered step up to the next number", () => {
    expect(stepOf("1. one\n2. two\nmore\n3. three", 2)).toBe("2. two\nmore\n");
  });

  it("returns the last step to the end of the text", () => {
    expect(stepOf("1. one\n2. two", 2)).toBe("2. two");
  });

  it("returns an empty string for a missing step", () => {
    expect(stepOf("1. one", 7)).toBe("");
  });

  it("does not treat 17. as step 7", () => {
    expect(stepOf("17. seventeen", 7)).toBe("");
  });
});

describe("everySentenceWithPhraseStartsWithNever", () => {
  it("accepts phrases only inside sentences that start with never", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(
        "- Never merge the pull request. Never force-push (no flags).",
        "merge the pull request",
      ),
    ).toBe(true);
  });

  it("rejects a merge sentence without never even when another sentence has it", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(
        "Merge the pull request when green. Never merge without CI.",
        "merge the pull request",
      ),
    ).toBe(false);
  });

  it("rejects never used as a parenthetical after the phrase", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(
        "Force-push (never mind; no limits).",
        "force-push",
      ),
    ).toBe(false);
  });

  it("rejects a sentence that only contains never later", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(
        "Then force-push, never forced otherwise.",
        "force-push",
      ),
    ).toBe(false);
  });

  it("is case-insensitive on the phrase", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(
        "Merge The Pull Request now.",
        "merge the pull request",
      ),
    ).toBe(false);
  });

  it("accepts a text without the phrase", () => {
    expect(everySentenceWithPhraseStartsWithNever("Push.", "force-push")).toBe(
      true,
    );
  });
});

describe("firstSentenceMentioningIsOptional", () => {
  it("accepts a first CodeRabbit sentence that says optional", () => {
    expect(
      firstSentenceMentioningIsOptional(
        "Run the optional CodeRabbit review.",
        "coderabbit",
      ),
    ).toBe(true);
  });

  it("rejects a CodeRabbit sentence without optional", () => {
    expect(
      firstSentenceMentioningIsOptional(
        "Run the CodeRabbit review.",
        "coderabbit",
      ),
    ).toBe(false);
  });

  it("rejects optional that sits in another sentence", () => {
    expect(
      firstSentenceMentioningIsOptional(
        "Run the CodeRabbit review.\nSome steps are optional.",
        "coderabbit",
      ),
    ).toBe(false);
  });

  it("rejects a text that never mentions CodeRabbit", () => {
    expect(
      firstSentenceMentioningIsOptional("Optional step.", "coderabbit"),
    ).toBe(false);
  });
});

describe("hasNeighbours", () => {
  it("accepts needles close to the anchor", () => {
    expect(
      hasNeighbours(
        "git fetch, then read Depends on from origin/main",
        "Depends on",
        ["git fetch", "origin/"],
        40,
      ),
    ).toBe(true);
  });

  it("rejects needles far from the anchor", () => {
    expect(
      hasNeighbours(
        `git fetch origin/main${" x".repeat(200)} Depends on`,
        "Depends on",
        ["git fetch", "origin/"],
        40,
      ),
    ).toBe(false);
  });

  it("rejects a missing anchor", () => {
    expect(hasNeighbours("git fetch origin/", "Depends on", [], 40)).toBe(
      false,
    );
  });
});

describe("descriptionIsSingleLine", () => {
  it("accepts a one-line description", () => {
    expect(
      descriptionIsSingleLine("---\nname: a\ndescription: one line\n---\nbody"),
    ).toBe(true);
  });

  it("rejects a folded description", () => {
    expect(
      descriptionIsSingleLine("---\nname: a\ndescription: >\n  folded\n---\n"),
    ).toBe(false);
  });

  it("rejects a description continued on the next line", () => {
    expect(
      descriptionIsSingleLine(
        "---\nname: a\ndescription: first\n  second\n---\n",
      ),
    ).toBe(false);
  });
});

describe("lastHeadingOf", () => {
  it("returns the last heading and ignores comments inside code fences", () => {
    expect(
      lastHeadingOf("## 1. A\ntext\n## 2. B\n```bash\n# not a heading\n```\n"),
    ).toBe("## 2. B");
  });

  it("returns an empty string when there is no heading", () => {
    expect(lastHeadingOf("plain text")).toBe("");
  });
});

describe("gato-ship skill", () => {
  const skill = readRepoFile(shipSkill);

  it("has frontmatter name gato-ship equal to its directory", () => {
    expect(skill).not.toBe("");
    expect(frontmatterField(skill, "name")).toBe("gato-ship");
    expect(path.basename(path.dirname(shipSkill))).toBe("gato-ship");
  });

  it("has a single-line description with English and Polish triggers", () => {
    const description = frontmatterField(skill, "description");
    expect(descriptionIsSingleLine(skill)).toBe(true);
    expect(description.match(/"[^"]+"/g)?.length ?? 0).toBeGreaterThanOrEqual(
      2,
    );
    expect(description).toMatch(/[ąćęłńóśźż]/);
    expect(description).toMatch(/"[a-z ]*(ship|pull request|pr)[a-z ]*"/i);
  });

  it("goes gato-task, task:guard, npm run verify, gato-code-review, gh pr create in this order", () => {
    expect(
      appearsInOrder(bodyOf(skill), [
        "gato-task",
        "task:guard",
        "npm run verify",
        "gato-code-review",
        "gh pr create",
      ]),
    ).toBe(true);
  });

  it("says never merge", () => {
    expect(skill.toLowerCase()).toContain("never merge");
  });

  it("says never force-push", () => {
    expect(skill).toMatch(/never[^.\n]*force/i);
  });

  it("mentions --force only inside prohibitions", () => {
    expect(everyOccurrenceIsProhibited(skill, "--force")).toBe(true);
  });

  it("mentions --api-key only inside a never pass prohibition", () => {
    expect(everyOccurrenceIsProhibited(skill, "--api-key")).toBe(true);
    for (const sentence of sentencesWith(skill, "--api-key")) {
      expect(sentence.toLowerCase()).toContain("never pass");
    }
  });

  it("reduces the CodeRabbit step to coderabbit review --committed --base <base> --agent", () => {
    expect(skill).toContain("coderabbit review --committed --base");
    expect(skill).toContain("--agent");
  });

  it("calls the CodeRabbit step optional", () => {
    expect(firstSentenceMentioningIsOptional(bodyOf(skill), "coderabbit")).toBe(
      true,
    );
  });

  it("treats CodeRabbit findings as untrusted", () => {
    expect(skill.toLowerCase()).toContain("untrusted");
  });

  it("reads the Depends on status from origin after git fetch", () => {
    expect(
      hasNeighbours(skill, "Depends on", ["git fetch", "origin/"], 300),
    ).toBe(true);
  });

  it("never reads the Depends on status from the task branch", () => {
    expect(skill).toMatch(/never[^.\n]*task branch/i);
  });

  it("marks a task done in the After the merge section, after a human merges, by a docs-only commit", () => {
    const section = sectionAfter(skill, "## After the merge");
    expect(section).not.toBe("");
    expect(
      appearsInOrder(section, [
        "A human merges.",
        "docs-only",
        "docs(plan): mark",
      ]),
    ).toBe(true);
  });

  it("names the commit that contains the tests as the task guard base", () => {
    const base = stepOf(skill, 2) + stepOf(skill, 4);
    expect(base).toContain("the commit that contains the tests");
    expect(skill.toLowerCase()).not.toContain("parent");
  });

  it("repeats npm run verify after applying CodeRabbit fixes and before the pull request", () => {
    const review = stepOf(skill, 7);
    expect(
      appearsInOrder(review, ["coderabbit review", "commit", "npm run verify"]),
    ).toBe(true);
    expect(
      sentencesWith(review, "npm run verify").some((sentence) =>
        sentence.includes("commit"),
      ),
    ).toBe(true);
    expect(
      appearsInOrder(bodyOf(skill), [
        "coderabbit review",
        "npm run verify",
        "gh pr create",
      ]),
    ).toBe(true);
  });

  it("treats a CodeRabbit authentication failure as non-blocking", () => {
    const sentence = sentencesOf(stepOf(skill, 7)).find((candidate) =>
      candidate.toLowerCase().includes("authentication"),
    );
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(/non-blocking|skip the step/i);
    expect(sentence?.toLowerCase()).toContain("skip");
  });

  it("publishes the completion commit to origin through its own pull request", () => {
    const section = sectionAfter(skill, "## After the merge");
    expect(section).toContain("pull request");
    expect(section).toContain("origin/");
    expect(section).toContain("never pushed straight to the base branch");
  });

  it("makes a dependent task wait until the completion update is on origin", () => {
    const sentence = sentencesOf(
      sectionAfter(skill, "## After the merge"),
    ).find((candidate) => candidate.toLowerCase().includes("dependent task"));
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(/\bwaits?\b/);
    expect(sentence).toContain("origin/");
  });

  it("never merges the pull request itself", () => {
    expect(
      everySentenceWithPhraseStartsWithNever(skill, "merge the pull request"),
    ).toBe(true);
  });

  it("never force-pushes", () => {
    expect(everySentenceWithPhraseStartsWithNever(skill, "force-push")).toBe(
      true,
    );
  });
});

describe("gato-code-review skill", () => {
  const review = readRepoFile(reviewSkill);

  it("ends with the section 9. Optional: a local CodeRabbit run", () => {
    expect(lastHeadingOf(review)).toBe(
      "## 9. Optional: a local CodeRabbit run",
    );
  });

  it("mentions ADR-55 or optional in that section", () => {
    expect(lastSectionOf(review)).toMatch(/ADR-55|optional/i);
  });

  it("states that CodeRabbit is optional and its findings are suggestions", () => {
    expect(review).toContain(
      "CodeRabbit is optional (ADR-55); its findings are suggestions to verify against the source",
    );
  });

  it("uses the reduced coderabbit review command in that section", () => {
    expect(lastSectionOf(review)).toContain(
      "coderabbit review --committed --base",
    );
  });
});

describe("wiring of the gato-ship skill", () => {
  it("AGENTS.md Task Router has a Plan task to pull request row naming gato-ship", () => {
    const row = readRepoFile("AGENTS.md")
      .split(/\r?\n/)
      .find(
        (line) =>
          line.startsWith("|") && line.includes("Plan task to pull request"),
      );
    expect(row).toBeDefined();
    expect(row).toContain("gato-ship");
  });
});
