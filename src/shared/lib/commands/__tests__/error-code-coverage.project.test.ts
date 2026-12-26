// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { projectLocales } from "../../../../../scripts/lib/architecture/project-locales";

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
const { locales } = projectLocales(repoRoot);

const moduleCodeLists = import.meta.glob<Record<string, unknown>>(
  "/src/features/*/contracts/error-codes.ts",
  { eager: true },
);

function errorsOf(owner: string, locale: string): unknown {
  const messages = JSON.parse(
    readFileSync(
      path.join(repoRoot, "src/features", owner, "i18n", `${locale}.json`),
      "utf8",
    ),
  ) as { errors?: unknown };
  return messages.errors ?? {};
}

function codesOf(exported: Record<string, unknown>): string[] {
  return Object.entries(exported)
    .filter(([name]) => name.endsWith("_ERROR_CODES"))
    .flatMap(([, codes]) => codes as readonly string[]);
}

describe("module error code lists", () => {
  it.each(Object.entries(moduleCodeLists))(
    "%s has own-prefixed codes with a message in every language of the project",
    (file, exported) => {
      const owner = file.split("/")[3] ?? "";
      for (const code of codesOf(exported)) {
        expect(code).toMatch(
          new RegExp(`^${owner}\\.[a-z][a-z0-9]*(-[a-z0-9]+)*$`),
        );
        for (const locale of locales) {
          expect(errorsOf(owner, locale)).toHaveProperty([
            code.slice(owner.length + 1),
          ]);
        }
      }
    },
  );
});
