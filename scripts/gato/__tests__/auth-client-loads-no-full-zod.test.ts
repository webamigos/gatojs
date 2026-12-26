import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  browserImports,
  describeImport,
  isFullZod,
} from "../../../src/features/legal/__tests__/browser-imports.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const LIGHT_ENV_ENTRY = "@gatojs/env/social-providers";

describe.each(["src/shared/lib/auth/client.ts", "src/gato.config.ts"])(
  "the browser code of %s",
  (entry) => {
    it("does not load the full zod", () => {
      expect(
        browserImports(repoRoot, entry)
          .packages.filter(isFullZod)
          .map(describeImport),
      ).toEqual([]);
    });

    it("loads no part of @gatojs/env other than the social providers", () => {
      expect(
        browserImports(repoRoot, entry)
          .packages.filter(
            ({ specifier }) =>
              specifier.startsWith("@gatojs/") && specifier !== LIGHT_ENV_ENTRY,
          )
          .map(describeImport),
      ).toEqual([]);
    });

    it("still checks the auth settings of the project config", () => {
      expect(browserImports(repoRoot, entry).files).toContain(
        "src/shared/lib/modules/gato-config-auth.ts",
      );
    });
  },
);

it("the auth client still reaches the sign-up fields of the modules", () => {
  expect(
    browserImports(repoRoot, "src/shared/lib/auth/client.ts").files,
  ).toEqual(
    expect.arrayContaining([
      "src/modules.client.generated.ts",
      "src/features/legal/signup.ts",
      "src/shared/lib/modules/signup-fields.ts",
    ]),
  );
});

it("the file that defines sign-up fields loads no package", () => {
  expect(
    browserImports(
      repoRoot,
      "src/shared/lib/modules/signup-fields.ts",
    ).packages.map(describeImport),
  ).toEqual([]);
});

it("the social providers entry of @gatojs/env loads no package", () => {
  const { exports } = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "packages/env/package.json"), "utf8"),
  ) as { exports: Record<string, string | undefined> };
  const target = exports["./social-providers"];

  expect(target).toMatch(/^\.\/src\/[a-z-]+\.ts$/);
  expect(
    browserImports(
      repoRoot,
      path.posix.join("packages/env", String(target)),
    ).packages.map(describeImport),
  ).toEqual([]);
});
