// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const bodyOf = (content: string): string =>
  content.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

const hasPhrase = (text: string, phrase: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(phrase)}(?![A-Za-z0-9])`).test(
    text,
  );

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\r?\n/)
    .filter((sentence) => sentence.trim() !== "");

const hasPolishLetters = (text: string): boolean =>
  /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text);

const withoutLeadMarker = (line: string): string =>
  line.trimStart().replace(/^[-*]\s+/, "");

const sectionAfter = (text: string, heading: string): string => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,2} /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
};

const partOf = (
  text: string,
  leadIn: string,
  nextLeadIn: string | null,
): string => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    withoutLeadMarker(line).startsWith(leadIn),
  );
  if (start === -1) {
    return "";
  }
  const rest = lines.slice(start + 1);
  const end =
    nextLeadIn === null
      ? rest.findIndex((line) => /^#{1,6} /.test(line))
      : rest.findIndex((line) =>
          withoutLeadMarker(line).startsWith(nextLeadIn),
        );
  if (nextLeadIn !== null && end === -1) {
    return "";
  }
  const own = withoutLeadMarker(lines[start]).slice(leadIn.length);
  const body = end === -1 ? rest : rest.slice(0, end);
  return [own, ...body].join("\n").trim();
};

const stepOf = (text: string, number: number): string =>
  text.split(/^(?=\d+\. )/m).find((chunk) => chunk.startsWith(`${number}. `)) ??
  "";

const specSkill = ".agents/skills/gato-spec/SKILL.md";
const specTemplate = ".agents/skills/gato-spec/template.md";

const leadIns = [
  "**When to ask.**",
  "**When not to ask.**",
  "**How to ask.**",
  "**When nobody can answer.**",
  "**Record the answers.**",
];

const askingSection = (): string =>
  sectionAfter(bodyOf(readRepoFile(specSkill)), "## Asking the user");

const partNamed = (leadIn: string): string => {
  const index = leadIns.indexOf(leadIn);
  return partOf(askingSection(), leadIn, leadIns[index + 1] ?? null);
};

describe("partOf", () => {
  const text = "**A.** one two\nmore\n\n**B.** three\n\n**C.** four\n";

  it("returns the text between the lead-in and the next lead-in", () => {
    expect(partOf(text, "**A.**", "**B.**")).toBe("one two\nmore");
  });

  it("returns the text after the last lead-in up to the next heading", () => {
    expect(partOf(`${text}\n## Next\nother\n`, "**C.**", null)).toBe("four");
  });

  it("returns the text after the last lead-in up to the end when no heading follows", () => {
    expect(partOf(text, "**C.**", null)).toBe("four");
  });

  it("returns an empty string when the lead-in was removed", () => {
    expect(partOf("**B.** three\n**C.** four\n", "**A.**", "**B.**")).toBe("");
  });

  it("returns an empty string when the next lead-in was removed", () => {
    expect(partOf("**A.** one\n**C.** four\n", "**A.**", "**B.**")).toBe("");
  });

  it("does not match a lead-in in the middle of a line", () => {
    expect(partOf("see **A.** here\n**B.** two\n", "**A.**", "**B.**")).toBe(
      "",
    );
  });

  it("matches a lead-in written as a list item", () => {
    expect(partOf("- **A.** one\n- **B.** two\n", "**A.**", "**B.**")).toBe(
      "one",
    );
  });

  it("does not return text that belongs to another part", () => {
    expect(partOf(text, "**A.**", "**B.**")).not.toContain("three");
  });
});

describe("appearsInOrder", () => {
  it("accepts needles in the given order", () => {
    expect(
      appearsInOrder("**A.** x **B.** y **C.** z", [
        "**A.**",
        "**B.**",
        "**C.**",
      ]),
    ).toBe(true);
  });

  it("rejects swapped needles", () => {
    expect(
      appearsInOrder("**B.** y **A.** x **C.** z", [
        "**A.**",
        "**B.**",
        "**C.**",
      ]),
    ).toBe(false);
  });

  it("rejects a removed needle", () => {
    expect(
      appearsInOrder("**A.** x **C.** z", ["**A.**", "**B.**", "**C.**"]),
    ).toBe(false);
  });
});

describe("hasPhrase", () => {
  it("finds a phrase as a whole word", () => {
    expect(hasPhrase("ask about data and cost", "data")).toBe(true);
  });

  it("does not let a longer word satisfy a shorter phrase", () => {
    expect(hasPhrase("ask about database", "data")).toBe(false);
  });

  it("finds a phrase that ends with a parenthesis", () => {
    expect(hasPhrase("first (Recommended) option", "(Recommended)")).toBe(true);
  });

  it("is case sensitive", () => {
    expect(hasPhrase("open questions", "Open questions")).toBe(false);
  });
});

describe("hasPolishLetters", () => {
  it("detects a Polish diacritic", () => {
    expect(hasPolishLetters("zapytaj użytkownika")).toBe(true);
  });

  it("accepts plain English", () => {
    expect(hasPolishLetters("ask the user")).toBe(false);
  });
});

describe("gato-spec skill: Asking the user section", () => {
  it("has exactly one Asking the user heading", () => {
    const headings = readRepoFile(specSkill)
      .split(/\r?\n/)
      .filter((line) => line.trim() === "## Asking the user");
    expect(headings).toHaveLength(1);
  });

  it("places Asking the user after Steps", () => {
    expect(
      appearsInOrder(bodyOf(readRepoFile(specSkill)), [
        "\n## Steps\n",
        "\n## Asking the user\n",
      ]),
    ).toBe(true);
  });

  it("has the five lead-ins in this order", () => {
    expect(askingSection()).not.toBe("");
    expect(appearsInOrder(askingSection(), leadIns)).toBe(true);
  });

  it.each(leadIns)("has a non-empty part for %s", (leadIn) => {
    expect(partNamed(leadIn)).not.toBe("");
  });

  it("contains no Polish prose", () => {
    expect(askingSection()).not.toBe("");
    expect(hasPolishLetters(askingSection())).toBe(false);
  });
});

describe("gato-spec skill: phrases in their own part", () => {
  const expectations: [string, string[]][] = [
    [
      "**When to ask.**",
      [
        "scope is unclear",
        "security",
        "data",
        "public API",
        "backward compatibility",
        "cost",
        "what users see",
        "equal alternatives",
      ],
    ],
    ["**When not to ask.**", ["read in the repository", "recommendation"]],
    [
      "**How to ask.**",
      [
        "at most 4 questions",
        "2 to 4 options",
        "(Recommended)",
        "one sentence",
        "question tool",
        "AskUserQuestion",
        "numbered list",
        "wait for the answer",
      ],
    ],
    [
      "**When nobody can answer.**",
      ["do not guess", "do not block", "Open questions", "report"],
    ],
    [
      "**Record the answers.**",
      [
        "Decided by:",
        "Decided by: <who>, <YYYY-MM-DD>",
        "Decisions",
        "Open questions",
        "accepted",
      ],
    ],
  ];

  describe.each(expectations)("%s", (leadIn, phrases) => {
    it.each(phrases)("names %s", (phrase) => {
      expect(hasPhrase(partNamed(leadIn), phrase)).toBe(true);
    });
  });

  it("recommends the first option and marks it in one sentence", () => {
    const sentence = sentencesOf(partNamed("**How to ask.**")).find(
      (candidate) => candidate.includes("(Recommended)"),
    );
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(/recommended option first/);
    expect(hasPhrase(sentence ?? "", "last")).toBe(false);
  });

  it("says repository facts are checked and not asked", () => {
    expect(partNamed("**When not to ask.**")).toMatch(/\bchecked\b/);
    expect(partNamed("**When not to ask.**")).toMatch(/\bnot asked\b/);
  });
});

describe("gato-spec skill: the status rule", () => {
  it("says the status becomes accepted only when the user answered or accepted the recommendations", () => {
    const sentence = sentencesOf(partNamed("**Record the answers.**")).find(
      (candidate) => candidate.includes("accepted"),
    );
    expect(sentence).toMatch(
      /status becomes accepted only when the user answered or accepted the recommendations/,
    );
    expect(hasPhrase(sentence ?? "", "only when")).toBe(true);
    expect(hasPhrase(sentence ?? "", "answered")).toBe(true);
  });
});

describe("gato-spec skill: steps point to the section", () => {
  const stepsSection = (): string =>
    sectionAfter(bodyOf(readRepoFile(specSkill)), "## Steps");

  it("step 1 points to Asking the user", () => {
    expect(hasPhrase(stepOf(stepsSection(), 1), "Asking the user")).toBe(true);
  });

  it("step 1 no longer carries the old guessing rule on its own", () => {
    expect(stepOf(stepsSection(), 1)).not.toContain(
      "ask only what you cannot find in the repository",
    );
  });

  it("step 5 is Ask and points to Asking the user", () => {
    const step = stepOf(stepsSection(), 5);
    expect(step.startsWith("5. **Ask.**")).toBe(true);
    expect(hasPhrase(step, "Asking the user")).toBe(true);
  });

  it("step 7 does not start the plan before the questions are answered or the recommendations accepted", () => {
    const step = stepOf(stepsSection(), 7);
    expect(step).toContain("Do not start the plan until");
    expect(step).toContain("answered them or accepted the recommendations");
  });
});

describe("gato-spec template: decisions and questions", () => {
  const decisions = (): string =>
    sectionAfter(readRepoFile(specTemplate), "## Decisions");
  const openQuestions = (): string =>
    sectionAfter(readRepoFile(specTemplate), "## Open questions");

  it("puts the Decided by line right under the Recommendation line", () => {
    const lines = decisions()
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "");
    const recommendation = lines.findIndex((line) =>
      line.startsWith("Recommendation:"),
    );
    expect(recommendation).toBeGreaterThanOrEqual(0);
    expect(lines[recommendation + 1]).toBe(
      "Decided by: <who>, <YYYY-MM-DD> (leave empty until the user decides)",
    );
  });

  it("marks each open question with [open]", () => {
    expect(openQuestions()).toMatch(/^(\d+\.\s*)?\[open\]/m);
  });

  it("says an answered question is moved to Decisions", () => {
    expect(sentencesOf(openQuestions())).toContain(
      "An answered question is moved to Decisions.",
    );
  });
});
