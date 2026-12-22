// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const hasGato = fs.existsSync(path.join(repoRoot, "gato/gato.json"));

const readText = (relative: string) =>
  fs.readFileSync(path.join(repoRoot, relative), "utf8");

describe("src/gato.config.ts seed", () => {
  it("exists in the repository", () => {
    expect(fs.existsSync(path.join(repoRoot, "src/gato.config.ts"))).toBe(true);
  });

  it.runIf(hasGato)(
    "sets only the strict tenant guard by default",
    async () => {
      const seed = (await import("@/gato.config")) as { default: unknown };

      expect(seed.default).toEqual({
        security: { requestTenantGuard: "error" },
      });
    },
  );

  it.runIf(hasGato)("gato/modules/core.json owns src/gato.config.ts", () => {
    const core = JSON.parse(readText("gato/modules/core.json")) as {
      files: string[];
    };

    expect(core.files).toContain("src/gato.config.ts");
  });

  it.each([
    "src/modules.generated.ts",
    "src/modules.client.generated.ts",
    "src/modules.data.generated.ts",
    "src/server-registry.generated.ts",
  ])("%s imports the project config as its first code line", (file) => {
    const firstCodeLine = readText(file)
      .split("\n")
      .find((line) => !line.startsWith("//"));

    expect(firstCodeLine).toBe('import gatoConfig from "@/gato.config";');
  });
});
