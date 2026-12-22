// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import accountModule from "../module";

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as {
  commands?: Record<string, { stability: string; description: string }>;
};

describe("account.update-name declaration", () => {
  it("is the only command the account module declares", () => {
    const { commands }: ModuleDef = accountModule;

    expect(commands).toEqual(["account.update-name"]);
  });

  it("is listed as a stable extension point that tells hook authors about the self context", () => {
    expect(manifest.commands).toEqual({
      "account.update-name": {
        stability: "stable",
        description:
          "Change your own name; self command, hooks get a SelfContext",
      },
    });
  });
});
