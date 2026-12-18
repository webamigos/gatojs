import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readRoutePrefixes } from "../module-file.js";

function moduleSource(routePrefixesLine: string): string {
  return `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [],
${routePrefixesLine}
  commands: [],
});
`;
}

describe("readRoutePrefixes", () => {
  it("reads one prefix", () => {
    expect(
      readRoutePrefixes(moduleSource('  routePrefixes: ["/notes"],')),
    ).toEqual(["/notes"]);
  });

  it("reads several prefixes in order", () => {
    expect(
      readRoutePrefixes(
        moduleSource('  routePrefixes: ["/notes", "/memos", "/team/notes"],'),
      ),
    ).toEqual(["/notes", "/memos", "/team/notes"]);
  });

  it("reads an array written one item per line", () => {
    expect(
      readRoutePrefixes(
        moduleSource('  routePrefixes: [\n    "/notes",\n    "/memos",\n  ],'),
      ),
    ).toEqual(["/notes", "/memos"]);
  });

  it("reads an empty array as no prefixes", () => {
    expect(readRoutePrefixes(moduleSource("  routePrefixes: [],"))).toEqual([]);
  });

  it("returns null when routePrefixes is a constant", () => {
    expect(
      readRoutePrefixes(moduleSource("  routePrefixes: ROUTES,")),
    ).toBeNull();
  });

  it("returns null when an item is not a string literal", () => {
    expect(
      readRoutePrefixes(moduleSource('  routePrefixes: ["/notes", MEMOS],')),
    ).toBeNull();
  });

  it("returns null when the array is built with a spread", () => {
    expect(
      readRoutePrefixes(moduleSource('  routePrefixes: [...BASE, "/notes"],')),
    ).toBeNull();
  });

  it("returns null when an item is a template literal", () => {
    expect(
      readRoutePrefixes(moduleSource("  routePrefixes: [`/notes`],")),
    ).toBeNull();
  });

  test.prop([
    fc.array(
      fc
        .stringMatching(/^\/[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
        .filter((p) => p.length <= 30),
      { minLength: 1, maxLength: 3 },
    ),
  ])("returns exactly the string literals written in the array", (prefixes) => {
    const items = prefixes.map((prefix) => `"${prefix}"`).join(", ");
    expect(
      readRoutePrefixes(moduleSource(`  routePrefixes: [${items}],`)),
    ).toEqual(prefixes);
  });
});
