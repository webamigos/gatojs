// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string) =>
  fs.readFileSync(path.join(repoRoot, relative), "utf8");

const asOneLine = (text: string) => text.replace(/\s+/g, " ").toLowerCase();

const agents = read("AGENTS.md");
const review = read(".agents/skills/gato-code-review/SKILL.md");

describe("AGENTS.md", () => {
  it("is at most 30,600 bytes", () => {
    expect(Buffer.byteLength(agents, "utf8")).toBeLessThanOrEqual(30_600);
  });

  it("says once to run npm install before npx gato", () => {
    expect(
      agents.split(
        "Run `npm install` first: without it `npx gato` downloads a stranger's package.",
      ),
    ).toHaveLength(2);
  });

  it("names no command in the npm run gato form", () => {
    expect(agents).not.toContain("npm run gato");
  });

  it("cites no ADR number, because projects do not get docs/adrs", () => {
    expect(agents).not.toMatch(/ADR-\d/);
  });

  it("keeps the advice to confirm service mode right after getting the context", () => {
    expect(asOneLine(agents)).toContain("right after getting the context");
  });

  it("points to the skill that holds the limits of the entrypoints test", () => {
    expect(agents).toContain("server-entrypoints-guard.test.ts");
    expect(agents).toContain("gato-code-review");
  });
});

describe("gato-code-review names every limit of server-entrypoints-guard.test.ts", () => {
  it("names the test", () => {
    expect(review).toContain("server-entrypoints-guard.test.ts");
  });

  it.each([
    "order is checked only against prisma",
    "has no exception map",
    "inline server actions",
    "only local top-level functions",
    "in a dead branch",
    "shadowing a parameter name",
    "aliases other than a module-level",
    "whose result is ignored counts as a guard",
  ])("contains the limit: %s", (phrase) => {
    expect(asOneLine(review)).toContain(phrase);
  });
});
