// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const catalogRows = fs
  .readFileSync(path.join(repoRoot, "EXTENSION_POINTS.md"), "utf8")
  .split(/\r?\n/);

const FULL_RULE =
  "A replacement calls authClient, sends signupFields as documented, never posts natively to /api/auth/sign-in/social. |";

const SIGN_IN_RULE =
  "Use authClient only (signIn.magicLink({ email, callbackURL })), no native social POST; stop if data.twoFactorRedirect is true. |";

const PASSWORD_RULE = "A replacement calls authClient. |";

describe("EXTENSION_POINTS.md auth form handles", () => {
  it.each([
    ["auth.sign-in-form", "sign-in", SIGN_IN_RULE],
    ["auth.sign-up-form", "sign-up", FULL_RULE],
    ["auth.forgot-password-form", "forgot-password", PASSWORD_RULE],
    ["auth.reset-password-form", "reset-password", PASSWORD_RULE],
  ])(
    "has one experimental auth row for %s with its replacement rule",
    (id, name, rule) => {
      const prefix = `| \`${id}\` | auth | experimental | Replace or wrap the `;
      const rows = catalogRows.filter((line) => line.startsWith(prefix));

      expect(rows).toHaveLength(1);
      expect(rows[0]).toBe(`${prefix}${name} form. ${rule}`);
    },
  );
});
