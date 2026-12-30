// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const REAL_PROJECT_CHECKS = [
  "src/__tests__/architecture/i18n-keys-exist-in-every-locale.test.ts",
  "src/__tests__/architecture/i18n-messages-match-in-every-locale.test.ts",
  "src/__tests__/architecture/email-message-keys-exist.test.ts",
  "src/__tests__/architecture/message-overrides-exist.test.ts",
  "src/shared/lib/commands/__tests__/error-code-coverage.project.test.ts",
  "src/shared/lib/modules/__tests__/registry-consistency.project.test.ts",
];

const LOCALE_MODULE_IMPORT =
  /from\s+["']@\/i18n\/(locales\.generated|config)["']|import\(\s*["']@\/i18n\/(locales\.generated|config)["']\s*\)/;

describe("architecture checks of the real project", () => {
  it.each(REAL_PROJECT_CHECKS)(
    "%s reads the locales from .gato/state.json through projectLocales",
    (relative) => {
      const source = fs.readFileSync(path.join(repoRoot, relative), "utf8");

      expect(source).toMatch(/\bprojectLocales\(repoRoot\)/);
      expect(source).not.toMatch(LOCALE_MODULE_IMPORT);
    },
  );
});
