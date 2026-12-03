// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import type { Metafile } from "esbuild";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findUseClientFiles } from "../use-client-files";

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "use-client-files-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function metafileOf(files: Record<string, string>): Metafile {
  const inputs: Metafile["inputs"] = {};
  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), contents);
    inputs[name] = { bytes: contents.length, imports: [] };
  }
  return { inputs, outputs: {} };
}

describe("findUseClientFiles", () => {
  it("flags a double-quoted directive at the top of the file", () => {
    const metafile = metafileOf({
      "a.ts": '"use client";\nexport const a = 1;\n',
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set(["a.ts"]));
  });

  it("flags a single-quoted directive after line and block comments", () => {
    const metafile = metafileOf({
      "b.ts": "// header\n/* block\n comment */\n'use client'\nexport {};\n",
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set(["b.ts"]));
  });

  it("flags .mjs, .cts and .tsx files and skips .css and .json files", () => {
    const directive = '"use client";\n';
    const metafile = metafileOf({
      "m.mjs": directive,
      "c.cts": directive,
      "t.tsx": directive,
      "s.css": directive,
      "d.json": directive,
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(
      new Set(["m.mjs", "c.cts", "t.tsx"]),
    );
  });

  it("does not flag a directive that follows code", () => {
    const metafile = metafileOf({
      "code.ts": 'const x = 1;\n"use client";\n',
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set());
  });

  it("does not flag a directive in the middle of a file", () => {
    const metafile = metafileOf({
      "mid.ts": 'import a from "a";\n\n"use client";\nexport {};\n',
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set());
  });

  it("does not flag a file that only mentions use client inside a comment", () => {
    const metafile = metafileOf({
      "note.ts": '// "use client"\nexport const a = 1;\n',
    });

    expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set());
  });

  it("returns an empty set for an empty metafile", () => {
    expect(findUseClientFiles({ inputs: {}, outputs: {} }, root)).toStrictEqual(
      new Set(),
    );
  });

  test.prop([
    fc.array(
      fc.oneof(
        fc.stringMatching(/^[a-z ]{0,20}$/).map((text) => `// ${text}\n`),
        fc.stringMatching(/^[a-z ]{0,20}$/).map((text) => `/* ${text} */`),
        fc.constantFrom(" ", "\n", "\t"),
      ),
      { maxLength: 6 },
    ),
    fc.constantFrom('"use client"', "'use client'"),
  ])(
    "flags the directive after any run of leading comments",
    (leading, directive) => {
      const metafile = metafileOf({
        "p.ts": `${leading.join("")}${directive};\nexport {};\n`,
      });

      expect(findUseClientFiles(metafile, root)).toStrictEqual(
        new Set(["p.ts"]),
      );
    },
  );

  test.prop([fc.stringMatching(/^[a-z]{1,10}$/)])(
    "does not flag the directive after a statement",
    (identifier) => {
      const metafile = metafileOf({
        "q.ts": `const ${identifier} = 1;\n"use client";\n`,
      });

      expect(findUseClientFiles(metafile, root)).toStrictEqual(new Set());
    },
  );
});
