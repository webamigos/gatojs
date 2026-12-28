// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const json = (relative: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8")) as Record<
    string,
    unknown
  >;

describe("the versions of the project config release", () => {
  it("has core at 0.109.2", () => {
    expect(json("gato/modules/core.json").version).toBe("0.109.2");
  });

  it("has gato-cli at 0.50.0", () => {
    expect(json("packages/gato-cli/package.json").version).toBe("0.50.0");
  });

  it("has create-gato-app at 0.6.31 pinning gato-cli 0.50.0", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(creator.version).toBe("0.6.31");
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      "0.50.0",
    );
  });

  it("declares gatoFormat 28 in gato/gato.json and in .gato/state.json", () => {
    expect(json("gato/gato.json").gatoFormat).toBe(28);
    expect(json(".gato/state.json").gatoFormat).toBe(28);
  });

  it("records core 0.109.2 in the repository's state", () => {
    const modules = json(".gato/state.json").modules as Record<
      string,
      { version: string }
    >;
    expect(modules.core.version).toBe("0.109.2");
  });

  it("lists the four config seed files in seedFiles", () => {
    expect(json("gato/gato.json").seedFiles).toEqual(
      expect.arrayContaining([
        "src/gato.config.ts",
        "src/gato.proxy.ts",
        "src/gato.next.ts",
        "src/gato.fonts.ts",
      ]),
    );
  });

  it("lists src/public-files.generated.ts in generatedFiles", () => {
    expect(json("gato/gato.json").generatedFiles).toContain(
      "src/public-files.generated.ts",
    );
  });
});
