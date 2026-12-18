// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const catalogRows = fs
  .readFileSync(path.join(repoRoot, "EXTENSION_POINTS.md"), "utf8")
  .split(/\r?\n/);

const REPLACEMENT_RULE =
  "A replacement must call authClient, send signupFields in the documented shape and never post a native form to /api/auth/sign-in/social (the CSP form-action rule blocks the provider redirect). |";

describe("EXTENSION_POINTS.md auth form handles", () => {
  it.each([
    "auth.sign-in-form",
    "auth.sign-up-form",
    "auth.forgot-password-form",
    "auth.reset-password-form",
  ])("has one experimental auth row for %s with the replacement rule", (id) => {
    const prefix = `| \`${id}\` | auth | experimental | Replace or wrap the `;
    const rows = catalogRows.filter((line) => line.startsWith(prefix));

    expect(rows).toHaveLength(1);
    expect(rows[0].endsWith(REPLACEMENT_RULE)).toBe(true);
  });
});
