// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SCANNED_DIRECTORIES = ["src", "packages/env/src"];

const ALLOWED_NODE_ENV_SWITCHES = [
  "src/features/uploads/services/storage-env.ts",
  "src/shared/lib/commands/run-command.ts",
  "src/shared/lib/logger.ts",
  "packages/env/src/target-env.ts",
];

const SOURCE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/;

const PRODUCTION_COMPARISONS = [
  /NODE_ENV["'`]?\]?\s*[!=]==?\s*(["'`])production\1/g,
  /(["'`])production\1\s*[!=]==?\s*[\w$.?[\]"'`]*NODE_ENV\b/g,
];

function lineOf(source: string, offset: number): number {
  return source.slice(0, offset).split("\n").length;
}

function environmentSwitchViolations(root: string): string[] {
  const accept = (repoPath: string) =>
    SOURCE_FILE.test(repoPath) &&
    !TEST_FILE.test(repoPath) &&
    !ALLOWED_NODE_ENV_SWITCHES.includes(repoPath);
  return SCANNED_DIRECTORIES.flatMap((directory) =>
    listFiles(root, directory, accept),
  ).flatMap((file) => {
    const source = readRepoFile(root, file);
    const lines = PRODUCTION_COMPARISONS.flatMap((pattern) =>
      [...source.matchAll(pattern)].map((match) => lineOf(source, match.index)),
    );
    return [...new Set(lines)]
      .sort((a, b) => a - b)
      .map(
        (line) =>
          `${file}:${line}: compares NODE_ENV with "production": use env.TARGET_ENV`,
      );
  });
}

describe("environmentSwitchViolations on fixtures", () => {
  let root: string;

  function write(file: string, content: string) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "target-env-switch-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reports process.env.NODE_ENV === "production" in a file outside the allowlist', () => {
    write(
      "src/features/billing/flags.ts",
      'export const live = process.env.NODE_ENV === "production";\n',
    );

    expect(environmentSwitchViolations(root)).toEqual([
      'src/features/billing/flags.ts:1: compares NODE_ENV with "production": use env.TARGET_ENV',
    ]);
  });

  it("reports the line of the comparison", () => {
    write(
      "packages/env/src/mail.ts",
      [
        "export function rule(env: Record<string, unknown>) {",
        "  return (",
        '    env.NODE_ENV !== "production"',
        "  );",
        "}",
        "",
      ].join("\n"),
    );

    expect(environmentSwitchViolations(root)).toEqual([
      'packages/env/src/mail.ts:3: compares NODE_ENV with "production": use env.TARGET_ENV',
    ]);
  });

  it.each([
    ["!==", 'if (process.env.NODE_ENV !== "production") {}\n'],
    ["== with single quotes", "if (env.NODE_ENV == 'production') {}\n"],
    ["!= with a template literal", "if (value.NODE_ENV != `production`) {}\n"],
    ["a bracket access", 'if (process.env["NODE_ENV"] === "production") {}\n'],
    [
      "a reversed comparison",
      'if ("production" === process.env.NODE_ENV) {}\n',
    ],
    [
      "a comparison split over two lines",
      'const live =\n  value.NODE_ENV ===\n  "production";\n',
    ],
  ])("reports %s", (_, content) => {
    write("src/shared/lib/feature.ts", content);

    expect(environmentSwitchViolations(root)).toHaveLength(1);
    expect(environmentSwitchViolations(root)[0]).toMatch(
      /^src\/shared\/lib\/feature\.ts:\d+: compares NODE_ENV with "production": use env\.TARGET_ENV$/,
    );
  });

  it("reports every offending file under src and packages/env/src", () => {
    write(
      "src/features/a.tsx",
      'export const a = process.env.NODE_ENV === "production";\n',
    );
    write(
      "packages/env/src/core-env-schema.ts",
      'const b = (value: { NODE_ENV: string }) => value.NODE_ENV !== "production";\n',
    );

    expect(environmentSwitchViolations(root)).toEqual([
      'src/features/a.tsx:1: compares NODE_ENV with "production": use env.TARGET_ENV',
      'packages/env/src/core-env-schema.ts:1: compares NODE_ENV with "production": use env.TARGET_ENV',
    ]);
  });

  it.each([
    "src/features/uploads/services/storage-env.ts",
    "src/shared/lib/commands/run-command.ts",
    "src/shared/lib/logger.ts",
    "packages/env/src/target-env.ts",
  ])("passes the allowlisted %s", (file) => {
    write(file, 'export const live = process.env.NODE_ENV === "production";\n');

    expect(environmentSwitchViolations(root)).toEqual([]);
  });

  it.each([
    ["a test file", "src/features/x/__tests__/x.test.ts"],
    ["a spec file", "src/features/x/x.spec.ts"],
    ["a script", "scripts/build.ts"],
    ["the CLI package", "packages/gato-cli/src/commands/doctor.ts"],
    ["the e2e suite", "e2e/env.ts"],
  ])("does not scan %s", (_, file) => {
    write(file, 'export const live = process.env.NODE_ENV === "production";\n');

    expect(environmentSwitchViolations(root)).toEqual([]);
  });

  it.each([
    ["a schema field", "const schema = { NODE_ENV: z.string() };\n"],
    [
      "a NODE_ENV fallback",
      'const name = process.env.NODE_ENV ?? "development";\n',
    ],
    ["TARGET_ENV", 'const live = env.TARGET_ENV === "production";\n'],
    [
      "an object literal",
      'const source = { NODE_ENV: "production", TARGET_ENV: "e2e" };\n',
    ],
  ])("does not report %s", (_, content) => {
    write("src/shared/lib/feature.ts", content);

    expect(environmentSwitchViolations(root)).toEqual([]);
  });
});

describe("TARGET_ENV is the only environment switch", () => {
  it("scans the app and the env package", () => {
    const scanned = SCANNED_DIRECTORIES.flatMap((directory) =>
      listFiles(repoRoot, directory, (file) => SOURCE_FILE.test(file)),
    );

    expect(scanned).toContain("src/instrumentation.ts");
    expect(scanned).toContain("packages/env/src/mail.ts");
    expect(scanned).toContain("packages/env/src/core-env-schema.ts");
    expect(scanned).toContain("src/features/api-keys/env.ts");
  });

  it("every allowlisted file exists", () => {
    expect(
      ALLOWED_NODE_ENV_SWITCHES.filter(
        (file) => !fs.existsSync(path.join(repoRoot, file)),
      ),
    ).toEqual([]);
  });

  it("no file under src or packages/env/src outside the allowlist compares NODE_ENV with production", () => {
    expect(environmentSwitchViolations(repoRoot)).toEqual([]);
  });
});
