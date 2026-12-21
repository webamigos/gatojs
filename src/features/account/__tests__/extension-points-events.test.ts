// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as {
  events?: Record<string, { stability: string; description: string }>;
};

describe("account extension points", () => {
  it.each(["account.profile-updated", "account.password-changed"])(
    "lists %s as a stable event described as user-scoped",
    (name) => {
      expect(manifest.events?.[name]?.stability).toBe("stable");
      expect(manifest.events?.[name]?.description).toContain(
        "user-scoped: organizationId is null",
      );
    },
  );
});
