import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  declaredPermissions,
  existingPermissions,
  readRoutePrefixes,
} from "../module-file.js";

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

describe("the module a file exports", () => {
  it.each([
    [
      "a constant with a dollar sign",
      `const $notes = {
  routePrefixes: ["/notes"],
} satisfies ModuleDef;

export default $notes;
`,
    ],
    [
      "a module on one line",
      'export default defineModule({routePrefixes:["/notes"],commands:[]});\n',
    ],
    [
      "the only module of a file without a default export",
      `export const notes = defineModule({
  routePrefixes: ["/notes"],
});
`,
    ],
  ])("is read from %s", (_name, source) => {
    expect(readRoutePrefixes(source)).toEqual(["/notes"]);
  });

  it.each([
    ["a file without a module", "export const notes = 1;\n"],
    ["a call that gives the module", "export default createNotes();\n"],
    [
      "a file with two modules",
      `const a = defineModule({ routePrefixes: ["/a"], permissions: {} });
const b = defineModule({ routePrefixes: ["/b"], permissions: {} });

export default pick(a, b);
`,
    ],
  ])("is not guessed from %s", (_name, source) => {
    expect(readRoutePrefixes(source)).toBeNull();
    expect(declaredPermissions(source)).toBeNull();
    expect(existingPermissions(source, ["notes.manage"])).toEqual([]);
  });

  it("has no route prefixes to read when they are the constant R", () => {
    expect(
      readRoutePrefixes(
        "export default defineModule({\n  routePrefixes: R\n});\n",
      ),
    ).toBeNull();
  });

  it("declares the permissions written in it, without those of a spread", () => {
    expect(
      declaredPermissions(`export default defineModule({
  permissions: {
    ...shared,
    "notes.manage": MANAGE,
  },
});
`),
    ).toEqual(["notes.manage"]);
  });
});
