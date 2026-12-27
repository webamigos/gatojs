import { describe, expect, it } from "vitest";
import { updateSummary } from "../summary.js";

const BREAKING = [
  "Breaking changes since 0.1.0:",
  "  0.2.0 core: A changed.",
  "    To do: Do B.",
];
const NOTES = ["Release notes: https://github.com/webamigos/gatojs/releases"];

describe("updateSummary without texts to translate", () => {
  it("puts the breaking changes first, then the release notes, then the steps in their order", () => {
    expect(
      updateSummary({
        filled: [],
        breaking: BREAKING,
        releaseNotes: NOTES,
        steps: ["first step", "second step"],
      }),
    ).toEqual([
      "Breaking changes since 0.1.0:",
      "  0.2.0 core: A changed.",
      "    To do: Do B.",
      "Release notes: https://github.com/webamigos/gatojs/releases",
      "Next steps:",
      "first step",
      "second step",
    ]);
  });

  it("has no heading for steps when there are none, and ends with the release notes", () => {
    expect(
      updateSummary({
        filled: [],
        breaking: BREAKING,
        releaseNotes: NOTES,
        steps: [],
      }),
    ).toEqual([
      "Breaking changes since 0.1.0:",
      "  0.2.0 core: A changed.",
      "    To do: Do B.",
      "Release notes: https://github.com/webamigos/gatojs/releases",
    ]);
  });

  it("is empty when there is nothing to say", () => {
    expect(
      updateSummary({ filled: [], breaking: [], releaseNotes: [], steps: [] }),
    ).toEqual([]);
  });
});
