import { describe, expect, it } from "vitest";
import {
  migrateEslintIgnores,
  migratePrettierIgnore,
} from "../ignore-lines.js";

describe("migratePrettierIgnore", () => {
  it("turns an empty file into the single line with a newline", () => {
    expect(migratePrettierIgnore("")).toBe("src/devtools.generated.ts\n");
  });

  it("appends the line after the last one of an LF file with a trailing newline", () => {
    expect(migratePrettierIgnore("node_modules\n.next\n")).toBe(
      "node_modules\n.next\nsrc/devtools.generated.ts\n",
    );
  });

  it("appends the line to an LF file without a trailing newline and adds none", () => {
    expect(migratePrettierIgnore("node_modules\n.next")).toBe(
      "node_modules\n.next\nsrc/devtools.generated.ts",
    );
  });

  it("appends the line to a CRLF file with a trailing newline using CRLF", () => {
    expect(migratePrettierIgnore("node_modules\r\n.next\r\n")).toBe(
      "node_modules\r\n.next\r\nsrc/devtools.generated.ts\r\n",
    );
  });

  it("appends the line to a CRLF file without a trailing newline using CRLF and adds no final newline", () => {
    expect(migratePrettierIgnore("node_modules\r\n.next")).toBe(
      "node_modules\r\n.next\r\nsrc/devtools.generated.ts",
    );
  });

  it("keeps an LF file that already lists the line unchanged", () => {
    const content = "node_modules\nsrc/devtools.generated.ts\n.next\n";
    expect(migratePrettierIgnore(content)).toBe(content);
  });

  it("keeps a CRLF file that already lists the line unchanged", () => {
    const content = "node_modules\r\nsrc/devtools.generated.ts\r\n.next\r\n";
    expect(migratePrettierIgnore(content)).toBe(content);
  });

  it("keeps a file whose only line is the entry without a newline unchanged", () => {
    expect(migratePrettierIgnore("src/devtools.generated.ts")).toBe(
      "src/devtools.generated.ts",
    );
  });

  it("does not count a comment or a longer path as the entry", () => {
    expect(
      migratePrettierIgnore(
        "# src/devtools.generated.ts\nvendor/src/devtools.generated.ts\n",
      ),
    ).toBe(
      "# src/devtools.generated.ts\nvendor/src/devtools.generated.ts\nsrc/devtools.generated.ts\n",
    );
  });

  it("is idempotent", () => {
    const once = migratePrettierIgnore("node_modules\r\n.next");
    expect(migratePrettierIgnore(once)).toBe(once);
  });
});

const ESLINT_BEFORE = [
  'import { defineConfig, globalIgnores } from "eslint/config";',
  "",
  "const eslintConfig = defineConfig([",
  "  globalIgnores([",
  '    "src/modules.generated.ts",',
  '    "src/i18n/locales.generated.ts",',
  "  ]),",
  "]);",
  "",
  "export default eslintConfig;",
  "",
].join("\n");

describe("migrateEslintIgnores", () => {
  it("inserts the entry right after the opening line, indented two spaces deeper, leaving the other entries unchanged", () => {
    expect(migrateEslintIgnores(ESLINT_BEFORE)).toBe(
      [
        'import { defineConfig, globalIgnores } from "eslint/config";',
        "",
        "const eslintConfig = defineConfig([",
        "  globalIgnores([",
        '    "src/devtools.generated.ts",',
        '    "src/modules.generated.ts",',
        '    "src/i18n/locales.generated.ts",',
        "  ]),",
        "]);",
        "",
        "export default eslintConfig;",
        "",
      ].join("\n"),
    );
  });

  it("uses the indentation of the opening line", () => {
    expect(
      migrateEslintIgnores('      globalIgnores([\n        "a",\n      ]),\n'),
    ).toBe(
      '      globalIgnores([\n        "src/devtools.generated.ts",\n        "a",\n      ]),\n',
    );
  });

  it("handles an opening line without indentation", () => {
    expect(migrateEslintIgnores('globalIgnores([\n"a",\n]);\n')).toBe(
      'globalIgnores([\n  "src/devtools.generated.ts",\n"a",\n]);\n',
    );
  });

  it("keeps CRLF on the inserted line of a CRLF file", () => {
    expect(
      migrateEslintIgnores(
        'const c = defineConfig([\r\n  globalIgnores([\r\n    "a",\r\n  ]),\r\n]);\r\n',
      ),
    ).toBe(
      'const c = defineConfig([\r\n  globalIgnores([\r\n    "src/devtools.generated.ts",\r\n    "a",\r\n  ]),\r\n]);\r\n',
    );
  });

  it("inserts into the first globalIgnores block only", () => {
    expect(
      migrateEslintIgnores("globalIgnores([\n]);\nglobalIgnores([\n]);\n"),
    ).toBe(
      'globalIgnores([\n  "src/devtools.generated.ts",\n]);\nglobalIgnores([\n]);\n',
    );
  });

  it("keeps a file that already lists the entry unchanged", () => {
    const content =
      'globalIgnores([\n  "a",\n  "src/devtools.generated.ts",\n]);\n';
    expect(migrateEslintIgnores(content)).toBe(content);
  });

  it("keeps a file without globalIgnores([ unchanged", () => {
    const content = 'export default [{ ignores: ["a"] }];\n';
    expect(migrateEslintIgnores(content)).toBe(content);
  });

  it("is idempotent", () => {
    const once = migrateEslintIgnores(ESLINT_BEFORE);
    expect(migrateEslintIgnores(once)).toBe(once);
  });
});
