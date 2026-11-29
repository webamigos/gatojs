// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function importSpecifiers(relative: string): string[] {
  const source = fs.readFileSync(path.join(repoRoot, relative), "utf8");
  return [...source.matchAll(/\bfrom\s+"([^"]+)"/g)].map((match) => match[1]);
}

describe("core files read the server registry, not modules.generated", () => {
  it.each([
    "src/shared/lib/events/emit-event.ts",
    "src/shared/lib/audit.ts",
    "src/shared/lib/commands/run-command.ts",
    "src/env.ts",
    "src/shared/lib/modules/setup.ts",
    "src/shared/lib/auth/index.ts",
  ])(
    "%s imports @/server-registry.generated and not @/modules.generated",
    (file) => {
      const specifiers = importSpecifiers(file);
      expect(specifiers).toContain("@/server-registry.generated");
      expect(specifiers).not.toContain("@/modules.generated");
      expect(specifiers).not.toContain("@/modules.client.generated");
    },
  );

  it("src/shared/lib/events/define-events.ts takes its type from the server registry", () => {
    const specifiers = importSpecifiers(
      "src/shared/lib/events/define-events.ts",
    );
    expect(specifiers).toContain("@/server-registry.generated");
    expect(specifiers).not.toContain("@/modules.generated");
  });

  it("src/shared/lib/auth/permissions.ts imports @/modules.data.generated and not the client registry", () => {
    const specifiers = importSpecifiers("src/shared/lib/auth/permissions.ts");
    expect(specifiers).toContain("@/modules.data.generated");
    expect(specifiers).not.toContain("@/modules.client.generated");
    expect(specifiers).not.toContain("@/modules.generated");
    expect(specifiers).not.toContain("@/server-registry.generated");
  });
});
