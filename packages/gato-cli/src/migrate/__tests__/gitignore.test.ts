import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { migrateGitignore } from "../gitignore.js";

const ALLOWLIST =
  "/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs";

describe("migrateGitignore (M5)", () => {
  it("replaces the .gato/ line with the five allowlist lines in place", () => {
    expect(migrateGitignore("node_modules\n.gato/\n.env")).toBe(
      "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n.env",
    );
  });

  it.each([[".gato/"], [".gato"], ["/.gato/"], ["/.gato"]])(
    "replaces the %s form",
    (line) => {
      expect(migrateGitignore(`node_modules\n${line}\n.env`)).toBe(
        `node_modules\n${ALLOWLIST}\n.env`,
      );
    },
  );

  it("keeps every neighbouring line and their order", () => {
    expect(
      migrateGitignore(
        "# deps\nnode_modules\n.next/\n\n.gato/\n# local\n.env\n.env.local\n/.claude/skills/\n",
      ),
    ).toBe(
      "# deps\nnode_modules\n.next/\n\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n# local\n.env\n.env.local\n/.claude/skills/\n",
    );
  });

  it("replaces the line when it is the first one", () => {
    expect(migrateGitignore(".gato\nnode_modules\n")).toBe(
      "/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\nnode_modules\n",
    );
  });

  it("replaces the line when it is the last one, without a trailing newline", () => {
    expect(migrateGitignore("node_modules\n/.gato")).toBe(
      "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs",
    );
  });

  it("returns a .gitignore without such a line unchanged", () => {
    expect(migrateGitignore("node_modules\n.env\n")).toBe(
      "node_modules\n.env\n",
    );
  });

  it.each([
    [".gato/phase"],
    ["src/.gato/"],
    ["# .gato/"],
    ["!.gato/"],
    [".gatox"],
    ["/.gato/*"],
  ])("leaves the line %s alone", (line) => {
    expect(migrateGitignore(`node_modules\n${line}\n`)).toBe(
      `node_modules\n${line}\n`,
    );
  });

  it("a second pass changes nothing", () => {
    const once = migrateGitignore("node_modules\n.gato/\n.env\n");
    expect(migrateGitignore(once)).toBe(once);
    expect(once).toBe(
      "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n.env\n",
    );
  });

  it("keeps CRLF line endings on the five lines", () => {
    expect(migrateGitignore("node_modules\r\n.gato/\r\n.env\r\n")).toBe(
      "node_modules\r\n/.gato/*\r\n!/.gato/state.json\r\n!/.gato/bin/\r\n/.gato/bin/*\r\n!/.gato/bin/gato.mjs\r\n.env\r\n",
    );
  });

  it("returns empty content unchanged", () => {
    expect(migrateGitignore("")).toBe("");
  });

  const lineArbitrary = fc.oneof(
    fc.constantFrom(
      ".gato/",
      ".gato",
      "/.gato/",
      "/.gato",
      ".gato/phase",
      "/.gato/*",
      "!/.gato/state.json",
      "node_modules",
      "",
    ),
    fc.string({ maxLength: 12 }).filter((line) => !/[\r\n]/.test(line)),
  );

  test.prop([
    fc.array(lineArbitrary, { maxLength: 10 }),
    fc.constantFrom("\n", "\r\n"),
  ])("a second pass changes nothing", (lines, eol) => {
    const once = migrateGitignore(lines.join(eol));
    expect(migrateGitignore(once)).toBe(once);
  });

  test.prop([
    fc.array(
      lineArbitrary.filter(
        (line) => ![".gato/", ".gato", "/.gato/", "/.gato"].includes(line),
      ),
      { maxLength: 10 },
    ),
  ])("returns content without one of the four lines unchanged", (lines) => {
    expect(migrateGitignore(lines.join("\n"))).toBe(lines.join("\n"));
  });
});
