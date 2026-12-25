import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

async function shown(name: string | null | undefined): Promise<string | null> {
  const { displayClientName } =
    await import("@/features/mcp/services/client-display-name");
  return displayClientName(name);
}

const CONTROL_OR_DIRECTION = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

describe("the name of an app as a person sees it", () => {
  it.each([
    ["Claude", "Claude"],
    ["Claude Code", "Claude Code"],
    ["  Claude  ", "Claude"],
    ["Asystent żółty", "Asystent żółty"],
    ["アシスタント", "アシスタント"],
    ["<b>x</b>", "<b>x</b>"],
    ["\u202eedualC", "edualC"],
    ["Cla\u2066u\u2069de", "Claude"],
    ["Cla\u200bude\u200f\u061c", "Claude"],
    ["Cla\u0000u\u0007d\u007fe\u009f", "Claude"],
    ["\ufeffClaude\u2028\u2029", "Claude"],
    ["\u202e Claude", "Claude"],
  ])("%j is shown as %j", async (name, expected) => {
    expect(await shown(name)).toBe(expected);
  });

  it.each([
    [undefined],
    [null],
    [""],
    ["   "],
    ["\u202e"],
    ["\u200b \u2066\u2069"],
    ["\n\t\r"],
  ])("%j is no name", async (name) => {
    expect(await shown(name)).toBeNull();
  });

  const hidden = fc.constantFrom(
    "\u0000",
    "\n",
    "\u0085",
    "\u061c",
    "\u200b",
    "\u200e",
    "\u202a",
    "\u202e",
    "\u2066",
    "\u2069",
    "\ufeff",
  );

  test.prop([
    fc.array(fc.oneof(hidden, fc.string({ unit: "grapheme" })), {
      maxLength: 20,
    }),
  ])("never holds a hidden character or a space at an end", async (parts) => {
    const name = await shown(parts.join(""));

    expect(name).not.toBe("");
    expect(name ?? "").not.toMatch(CONTROL_OR_DIRECTION);
    expect(name ?? "").not.toMatch(/^\s|\s$/);
  });

  test.prop([
    fc.stringMatching(/^[A-Za-z0-9<>"'&][A-Za-z0-9 <>"'&]{0,30}[A-Za-z0-9]$/),
    hidden,
  ])(
    "keeps every visible character around a hidden one",
    async (name, character) => {
      expect(await shown(`${character}${name}${character}`)).toBe(name);
    },
  );
});
