import { describe, expect, it } from "vitest";
import { findLegacyMentions } from "../leftovers.js";

describe("findLegacyMentions (M8)", () => {
  it("lists the files with a legacy mention, sorted", () => {
    expect(
      findLegacyMentions([
        { path: "docs/setup.md", content: "Run `npm run wa -- generate`.\n" },
        {
          path: ".claude/settings.json",
          content: '{ "command": "node .wa/bin/wa.mjs skills link" }\n',
        },
        { path: "README.md", content: "plain text\n" },
        { path: ".env.example", content: "A=1\n# wa:modules:start\n" },
      ]),
    ).toEqual([".claude/settings.json", ".env.example", "docs/setup.md"]);
  });

  it.each([
    ["a .wa/ path", "see .wa/kit.json"],
    ["npm run wa", "npm run wa -- doctor --files"],
    ["a region start token", "// wa:relations:start"],
    ["a region end token", "  # wa:ci-integration:end"],
    ["a workspaces token", "// wa:workspaces:start"],
    ["a services token", "# wa:services:end"],
  ])("lists a file with %s", (_label, content) => {
    expect(findLegacyMentions([{ path: "a.txt", content }])).toEqual(["a.txt"]);
  });

  it.each([
    ["swap", "swap the order"],
    ["gato:modules", "# gato:modules:start"],
    ["the new paths", "node .gato/bin/gato.mjs and npm run gato -- generate"],
    ["an empty file", ""],
  ])("does not list a file mentioning %s", (_label, content) => {
    expect(findLegacyMentions([{ path: "a.txt", content }])).toEqual([]);
  });

  it("lists a file with several mentions once", () => {
    expect(
      findLegacyMentions([
        {
          path: "AGENTS.md",
          content: "npm run wa -- generate\n.wa/kit.json\n# wa:modules:end\n",
        },
      ]),
    ).toEqual(["AGENTS.md"]);
  });

  it("returns no paths for no files", () => {
    expect(findLegacyMentions([])).toEqual([]);
  });
});
