// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const catalogRows = fs
  .readFileSync(path.join(repoRoot, "EXTENSION_POINTS.md"), "utf8")
  .split(/\r?\n/);

const ANONYMOUS_SENTENCE =
  "Contributions render for anonymous visitors: a component must not read the session to show user data here. |";

describe("EXTENSION_POINTS.md auth form slots", () => {
  it.each([
    "auth.sign-in.header",
    "auth.sign-in.footer",
    "auth.sign-up.header",
    "auth.sign-up.footer",
    "auth.forgot-password.header",
    "auth.forgot-password.footer",
    "auth.reset-password.header",
    "auth.reset-password.footer",
    "auth.methods",
  ])(
    "has an experimental auth row for %s with the anonymous visitor note",
    (id) => {
      const prefix = `| \`${id}\` | auth | experimental | `;
      const rows = catalogRows.filter((line) => line.startsWith(prefix));

      expect(rows).toHaveLength(1);
      expect(rows[0].endsWith(ANONYMOUS_SENTENCE)).toBe(true);
    },
  );
});
