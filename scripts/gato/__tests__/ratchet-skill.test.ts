// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const skill = fs.readFileSync(
  path.join(repoRoot, ".agents/skills/gato-ratchet/SKILL.md"),
  "utf8",
);
const scripts = (
  JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  }
).scripts;

describe("skill gato-ratchet", () => {
  it("runs the ratchet by its file, without a package script", () => {
    expect(skill).toContain("npx tsx scripts/gato/ratchet.ts");
    expect(skill).not.toContain("ratchet:next");
    expect(fs.existsSync(path.join(repoRoot, "scripts/gato/ratchet.ts"))).toBe(
      true,
    );
  });

  it.each(["test:mutation:task", "test:mutation:gate"])(
    "names npm run %s, which exists in package.json",
    (name) => {
      expect(skill).toContain(`npm run ${name}`);
      expect(scripts[name]).toBeTypeOf("string");
    },
  );

  it.each(["Never add an allowed entry", "Never merge"])(
    "contains the rule %s",
    (sentence) => {
      expect(skill).toContain(sentence);
    },
  );
});
