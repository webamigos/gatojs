// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const stepOf = (text: string, number: number): string =>
  text.split(/^(?=\d+\. )/m).find((chunk) => chunk.startsWith(`${number}. `)) ??
  "";

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\r?\n/)
    .filter((sentence) => sentence.trim() !== "");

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

const ship = readRepoFile(".agents/skills/gato-ship/SKILL.md");

describe("stepOf", () => {
  it("returns one numbered step up to the next number", () => {
    expect(stepOf("1. one\n2. two\nmore\n3. three", 2)).toBe("2. two\nmore\n");
  });

  it("does not treat 17. as step 7", () => {
    expect(stepOf("17. seventeen", 7)).toBe("");
  });
});

describe("appearsInOrder", () => {
  it("accepts needles in order and rejects reversed ones", () => {
    expect(appearsInOrder("a b c", ["a", "c"])).toBe(true);
    expect(appearsInOrder("a b c", ["c", "a"])).toBe(false);
  });
});

describe("gato-ship step 6 runs the security review", () => {
  const step6 = stepOf(ship, 6);

  it("mentions gato-security-review after gato-code-review", () => {
    expect(
      appearsInOrder(step6, ["gato-code-review", "gato-security-review"]),
    ).toBe(true);
  });

  it("points to the skill file", () => {
    expect(step6).toContain(".agents/skills/gato-security-review/SKILL.md");
  });

  it("says in words that organization data triggers the review", () => {
    expect(step6).toContain("organization data");
  });

  it("reuses a result that already ran in this ship run", () => {
    expect(step6).toContain("npm audit");
  });

  it("never says block or merge in a sentence naming the security review", () => {
    const sentences = sentencesOf(ship).filter((sentence) =>
      sentence.includes("gato-security-review"),
    );
    expect(sentences.length).toBeGreaterThan(0);
    for (const sentence of sentences) {
      expect(sentence).not.toMatch(/\b(block|merge)/i);
    }
  });
});

describe("gato-ship keeps its other steps", () => {
  it("keeps step 7 as the CodeRabbit run", () => {
    expect(stepOf(ship, 7)).toContain("coderabbit review --committed --base");
  });

  it("mentions the security result in the PR body step", () => {
    expect(stepOf(ship, 8)).toContain("security review");
  });

  it("does not copy the trigger list", () => {
    expect(ship).not.toContain("src/shared/lib/auth/**");
  });

  it("does not copy other trigger literals", () => {
    expect(ship).not.toContain("src/shared/lib/tenant-scope/**");
    expect(ship).not.toContain("$queryRaw");
  });

  it("has consecutive steps 1 to 8 with no extra numbered step", () => {
    const numbers = [...ship.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
